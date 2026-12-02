import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSyntheticWorkerd} from '../scripts/cf-free-workerd-cpu.mjs';

// Diagnostic only. Preserve all unique/FK constraints and accounting rows.
// Hold zero-write assertions ON in both arms; measure incremental index savings.
const API='https://isolated-api.example.test', EXT='chrome-extension://'+'a'.repeat(32);
const RID='00000000-0000-4000-8000-000000000381';
const USER='benchmark-main-user', N=3000, now=Date.UTC(2026,11,2,3);
const INDEXES=[
 'DROP INDEX ai_credit_allocations_batch_state_idx',
 'CREATE INDEX ai_credit_allocations_batch_state_idx ON ai_credit_allocations(credit_batch_id,created_at)',
 'DROP INDEX subscription_allocations_pending_idx',
 'CREATE INDEX subscription_allocations_pending_idx ON subscription_ai_allocations(period_id,day_index,created_at)'
];
const num=(m,k)=>{assert.ok(Number.isSafeInteger(m[k]),'D1 metadata missing '+k);return m[k];};
async function measure(source,mode){
 const f=await setupSyntheticWorkerd({source,assertionMode:'select',measureBatches:true});
 try{
  const db=f.db, run=(s,...a)=>db.prepare(s).bind(...a).run(), all=(s,...a)=>db.prepare(s).bind(...a).all();
  if(mode==='stable')for(const sql of INDEXES)await run(sql);
  const call=async(path,body)=>{
   const r=await f.mf.dispatchFetch(API+path,{method:'POST',headers:{Origin:EXT,Authorization:'Bearer '+'e'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify(body)});
   const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));
   const m=JSON.parse(r.headers.get('X-CF-Free-Local-Batch'));assert.equal(m.missingMetadata,0);
   return {j,m};
  };
  const gen=await call('/v1/ai/generate',{requestId:RID,post:{text:'Synthetic local test post, never sent upstream.'}});
  assert.equal(typeof gen.j.raw,'string');
  const ack=await call('/v1/ai/requests/'+RID+'/delivered',{requestId:RID});
  assert.equal(ack.j.ok,true);assert.equal(ack.j.alreadyConfirmed,false);
  const repeat=await call('/v1/ai/requests/'+RID+'/delivered',{requestId:RID});
  assert.equal(repeat.j.alreadyConfirmed,true);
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
    costs:'SELECT request_id,estimated_cost_micro_usd,usage_quality FROM ai_usage_costs ORDER BY request_id'
  }))snapshot[name]=(await all(sql)).results;
  assert.equal(snapshot.request.find(x=>x.request_id===RID)?.consumed,1);
  assert.equal(snapshot.account[0].free_generation_reserved,0);assert.equal(snapshot.account[0].paid_generation_reserved,0);
  if(source==='subscription'){assert.equal(snapshot.day[0].used,1);assert.equal(snapshot.day[0].reserved,0);}
  // Separate read-regression stress fixture after the business snapshot. The
  // synthetic retained rows are not asserted to be a reconciled ledger.
  await run("WITH RECURSIVE seq(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM seq WHERE i+1<?) INSERT INTO ai_requests(user_id,request_id,quota_date,reservation_nonce,status,consumed,request_hash,created_at,generation_phase) SELECT ?,'index-history-'||i,'2026-12-01','index-nonce-'||i,CASE WHEN i<2990 THEN 'succeeded' ELSE 'reserved' END,CASE WHEN i<2990 THEN 1 ELSE 0 END,'synthetic',?+i,'awaiting_delivery' FROM seq",N,USER,now-N);
  let sql,args;
  if(source==='subscription'){
    const a=snapshot.day[0];
    await run("INSERT INTO subscription_ai_allocations(id,user_id,request_id,period_id,day_index,state,created_at) SELECT 'alloc-'||request_id,user_id,request_id,?, ?,CASE WHEN consumed=1 THEN 'consumed' ELSE 'reserved' END,created_at FROM ai_requests WHERE request_id LIKE 'index-history-%'",a.period_id,a.day_index);
    // Representative state-selectivity probe, not a claim that this exact
    // statement is currently used in Production.
    sql="SELECT request_id FROM subscription_ai_allocations WHERE period_id=? AND day_index=? AND state='reserved' ORDER BY created_at LIMIT 20";
    args=[a.period_id,a.day_index];
  }else{
    await run("INSERT INTO ai_credit_allocations(id,user_id,request_id,credit_batch_id,credits,state,created_at,released_at) SELECT 'alloc-'||request_id,user_id,request_id,'synthetic-credit-batch',1,CASE WHEN consumed=1 THEN 'consumed' ELSE 'released' END,created_at,CASE WHEN consumed=0 THEN ? ELSE NULL END FROM ai_requests WHERE request_id LIKE 'index-history-%'",now);
    // Exact count subquery shape used in legacy release reconciliation.
    sql="SELECT COUNT(*) AS n FROM ai_credit_allocations x WHERE x.credit_batch_id=? AND x.state='released' AND x.released_at=?";
    args=['synthetic-credit-batch',now];
  }
  const probe=await all(sql,...args),plan=await all('EXPLAIN QUERY PLAN '+sql,...args);
  const writes=num(gen.m,'rowsWritten')+num(ack.m,'rowsWritten');
  const reads=num(gen.m,'rowsRead')+num(ack.m,'rowsRead');
  assert.equal(f.getExternalCalls(),0);
  return {writes,reads,replayWrites:num(repeat.m,'rowsWritten'),snapshot,probe:{rowsRead:num(probe.meta,'rows_read'),result:probe.results,plan:plan.results.map(x=>x.detail)},standaloneCalls:gen.m.standaloneCalls+ack.m.standaloneCalls};
 }finally{await f.mf.dispose();}
}
for(const source of ['free','paid','subscription']){
 test('allocation index tradeoff '+source,{timeout:120000},async()=>{
  const full=await measure(source,'full'),stable=await measure(source,'stable');
  assert.deepEqual(stable.snapshot,full.snapshot);
  assert.deepEqual(stable.probe.result,full.probe.result);
  // Do not silently promote a read/write tradeoff. This is experiment only.
  const {snapshot:unusedA,...a}=full,{snapshot:unusedB,...b}=stable;
  console.log('XRH_ALLOCATION_INDEX_AB '+JSON.stringify({scope:'LOCAL_SYNTHETIC_ONLY',source,history:N,full:a,stable:b,savedBatchWrites:full.writes-stable.writes,extraProbeReads:stable.probe.rowsRead-full.probe.rowsRead,decision:'EXPERIMENT_ONLY'}));
 });
}
