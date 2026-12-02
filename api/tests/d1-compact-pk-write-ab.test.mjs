import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSyntheticWorkerd} from '../scripts/cf-free-workerd-cpu.mjs';

// Offline only: construct alternate empty tables from the actual migrated
// schema. Never a migration script. Preserve all existing explicit indexes.
const API='https://isolated-api.example.test', EXT='chrome-extension://'+'a'.repeat(32);
const RID='00000000-0000-4000-8000-000000000382';
const RATE="INSERT INTO rate_limits(bucket,period_start,used) VALUES(?,?,1) ON CONFLICT(bucket,period_start) DO UPDATE SET used=used+1 WHERE used < ? RETURNING used";
const CLEAR="DELETE FROM rate_limits WHERE period_start<?";
const TABLES=['rate_limits','ai_usage_costs','subscription_usage_events'];
const num=(m,k)=>{assert.ok(Number.isSafeInteger(m[k]),'D1 metadata missing '+k);return m[k];};
async function rebuildEmpty(db,name){
 assert.ok(TABLES.includes(name));
 const schema=(await db.prepare("SELECT type,name,sql FROM sqlite_master WHERE tbl_name=? AND sql IS NOT NULL ORDER BY type DESC,name").bind(name).all()).results;
 const table=schema.find(x=>x.type==='table');
 assert.ok(table?.sql&&!/WITHOUT ROWID/i.test(table.sql));
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM '+name).first()).n,0);
 // Refuse to touch any referenced table even in the synthetic fixture.
 const names=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()).results;
 for(const {name:n} of names){
   const escaped='"'+n.replaceAll('"','""')+'"';
   const refs=(await db.prepare('PRAGMA foreign_key_list('+escaped+')').all()).results;
   assert.ok(!refs.some(x=>x.table===name),'Unexpected inbound FK to '+name);
 }
 assert.ok(schema.every(x=>['table','index'].includes(x.type)));
 await db.prepare('DROP TABLE '+name).run();
 await db.prepare(table.sql.replace(/;\s*$/,'')+' WITHOUT ROWID').run();
 for(const x of schema.filter(x=>x.type==='index'))await db.prepare(x.sql).run();
}
async function rate(mode){
 const f=await setupSyntheticWorkerd({source:'free'});
 try{
  const db=f.db, run=(s,...a)=>db.prepare(s).bind(...a).run(), all=(s,...a)=>db.prepare(s).bind(...a).all();
  if(mode==='compact')await rebuildEmpty(db,'rate_limits');
  const use=(key,t,max)=>all(RATE,key,t,max);
  const old=Date.UTC(2026,11,1),future=old+86400000;
  const first=await use('test:fixed',old,4);
  const update=await use('test:fixed',old,4);
  const results=await Promise.all(Array.from({length:12},()=>use('test:fixed',old,4)));
  assert.equal(results.filter(x=>x.results.length===1).length,2);
  assert.equal((await use('test:fixed',old,4)).results.length,0);
  const next=await use('test:fixed',future,4);assert.equal(next.results[0].used,1);
  const concurrency=await Promise.all(Array.from({length:40},()=>use('test:parallel',old,12)));
  assert.equal(concurrency.filter(x=>x.results.length===1).length,12);
  await assert.rejects(run("INSERT INTO rate_limits(bucket,period_start,used) VALUES('test:bad',0,-1)"));
  await assert.rejects(run("INSERT INTO rate_limits(bucket,period_start,used) VALUES(NULL,0,1)"));
  await assert.rejects(run("INSERT INTO rate_limits(bucket,period_start,used) VALUES('test:fixed',?,1)",old));
  const pre=(await all("SELECT * FROM rate_limits ORDER BY bucket,period_start")).results;
  const del=await run(CLEAR,future);assert.equal(del.meta.changes,2);
  const repeat=await run(CLEAR,future);assert.equal(repeat.meta.changes,0);
  const post=(await all("SELECT * FROM rate_limits ORDER BY bucket,period_start")).results;
  assert.equal(f.getExternalCalls(),0);
  const metrics=x=>({writes:num(x.meta,'rows_written'),reads:num(x.meta,'rows_read')});
  return {pre,post,first:metrics(first),update:metrics(update),parallel:{writes:concurrency.reduce((n,x)=>n+num(x.meta,'rows_written'),0)},deniedWrites:results.filter(x=>!x.results.length).reduce((n,x)=>n+num(x.meta,'rows_written'),0),next:metrics(next),cleanup:metrics(del),repeat:metrics(repeat)};
 }finally{await f.mf.dispose();}
}
test('composite primary key rate limit: exact admission, boundary, concurrency, cleanup',{timeout:120000},async()=>{
 const full=await rate('full'),compact=await rate('compact');
 assert.deepEqual(full.pre,compact.pre);assert.deepEqual(full.post,compact.post);
 const {pre:a,post:b,...x}=full,{pre:c,post:d,...y}=compact;
 console.log('XRH_COMPACT_RATE_AB '+JSON.stringify({scope:'LOCAL_SYNTHETIC_ONLY',full:x,compact:y,decision:'EXPERIMENT_ONLY'}));
});
async function generate(source,mode){
 const f=await setupSyntheticWorkerd({source,assertionMode:'select',measureBatches:true});
 try{
  const db=f.db, all=(s,...a)=>db.prepare(s).bind(...a).all();
  if(mode==='compact'){
    await rebuildEmpty(db,'ai_usage_costs');
    await rebuildEmpty(db,'subscription_usage_events');
  }
  const call=async(path,body)=>{
   const r=await f.mf.dispatchFetch(API+path,{method:'POST',headers:{Origin:EXT,Authorization:'Bearer '+'e'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify(body)});
   const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));
   const m=JSON.parse(r.headers.get('X-CF-Free-Local-Batch'));assert.equal(m.missingMetadata,0);
   return {j,m};
  };
  const gen=await call('/v1/ai/generate',{requestId:RID,post:{text:'Synthetic local test post, never sent upstream.'}});assert.equal(typeof gen.j.raw,'string');
  const ack=await call('/v1/ai/requests/'+RID+'/delivered',{requestId:RID});assert.equal(ack.j.ok,true);assert.equal(ack.j.alreadyConfirmed,false);
  const repeat=await call('/v1/ai/requests/'+RID+'/delivered',{requestId:RID});assert.equal(repeat.j.alreadyConfirmed,true);
  const snapshot={};
  for(const [name,sql] of Object.entries({
    account:'SELECT free_balance,paid_balance,free_generation_reserved,paid_generation_reserved,paid_reserved_for_refunds FROM credit_accounts ORDER BY user_id',
    lot:'SELECT remaining_credits,consumed_credits,generation_reserved_credits,refund_reserved_credits FROM credit_batches ORDER BY id',
    request:'SELECT request_id,status,consumed,credit_source FROM ai_requests ORDER BY request_id',
    credit:'SELECT request_id,state,credits FROM ai_credit_allocations ORDER BY request_id',
    subscription:'SELECT request_id,state FROM subscription_ai_allocations ORDER BY request_id',
    day:'SELECT period_id,day_index,used,reserved FROM subscription_daily_usage ORDER BY period_id,day_index',
    events:'SELECT request_id,event_type FROM subscription_usage_events ORDER BY request_id,event_type',
    ledger:'SELECT kind,free_delta,paid_delta,reference_id FROM credit_ledger ORDER BY kind,reference_id',
    costs:'SELECT request_id,model,input_tokens,output_tokens,estimated_cost_micro_usd,usage_quality FROM ai_usage_costs ORDER BY request_id'
  }))snapshot[name]=(await all(sql)).results;
  assert.equal(snapshot.request.find(x=>x.request_id===RID)?.consumed,1);
  assert.equal(snapshot.account[0].free_generation_reserved,0);assert.equal(snapshot.account[0].paid_generation_reserved,0);
  if(source==='subscription'){assert.equal(snapshot.day[0].used,1);assert.equal(snapshot.day[0].reserved,0);assert.equal(snapshot.events.length,2);}
  assert.equal(snapshot.costs.length,1);
  // Duplicate primary/unique keys must still be rejected, with no new row.
  await assert.rejects(db.prepare("INSERT INTO ai_usage_costs SELECT * FROM ai_usage_costs").run());
  if(source==='subscription')await assert.rejects(db.prepare("INSERT INTO subscription_usage_events SELECT * FROM subscription_usage_events").run());
  assert.equal(f.getExternalCalls(),0);
  return {snapshot,writes:num(gen.m,'rowsWritten')+num(ack.m,'rowsWritten'),reads:num(gen.m,'rowsRead')+num(ack.m,'rowsRead'),replayWrites:num(repeat.m,'rowsWritten'),standaloneCalls:gen.m.standaloneCalls+ack.m.standaloneCalls};
 }finally{await f.mf.dispose();}
}
for(const source of ['free','paid','subscription'])test('compact append tables business parity '+source,{timeout:120000},async()=>{
 const full=await generate(source,'full'),compact=await generate(source,'compact');
 assert.deepEqual(full.snapshot,compact.snapshot);
 const {snapshot:a,...x}=full,{snapshot:b,...y}=compact;
 console.log('XRH_COMPACT_APPEND_AB '+JSON.stringify({scope:'LOCAL_SYNTHETIC_ONLY',source,full:x,compact:y,savedBatchWrites:full.writes-compact.writes,decision:'EXPERIMENT_ONLY'}));
});
