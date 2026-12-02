import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {fixture,temp} from './helpers/payment-v2.mjs';
import {createRequire} from 'node:module';
import {buildSync} from 'esbuild';
buildSync({entryPoints:[new URL('../src/quota.ts',import.meta.url).pathname],bundle:true,platform:'node',format:'cjs',outfile:temp+'/visible-quota.cjs'});
const {reserveGeneration,finishGeneration,releaseExpiredDeliveryReservations}=createRequire(import.meta.url)(temp+'/visible-quota.cjs');
const raw=JSON.stringify({recommendation:'reply',defaultStyle:'natural',language:'en',reason:'Relevant.',quoteCandidate:null,replies:{natural:'One.',light_humor:'Two.',thoughtful:'Three.'}});
const usage={model:'mock',inputTokens:1,outputTokens:1,costMicroUsd:1};
function setup(){
 const f=fixture(),token='a'.repeat(64);
 f.sql.exec(readFileSync(new URL('../sql-proposals/0033_ai_visible_delivery.sql',import.meta.url),'utf8'));
 f.env.AI_VISIBLE_DELIVERY_SCHEMA_READY='1';
 f.env.ENVIRONMENT='staging';
 f.sql.prepare("INSERT INTO sessions(id,token_hash,user_id,kind,created_at,expires_at) VALUES('visible-session',?,'test-user','extension',1,?)").run(createHash('sha256').update(token).digest('hex'),Date.now()+600000);
 const headers={Cookie:'',Origin:f.env.EXTENSION_ORIGIN,Authorization:'Bearer '+token};
 return {...f,generate:async(id,priorTerminalOutcomes)=>f.call('/v1/ai/generate',{headers,body:{requestId:id,deliveryProtocol:'visible-v1',post:{text:'A small update',url:'https://x.com/example/status/123'},priorTerminalOutcomes}}),request:async(id,endpoint,body={requestId:id})=>f.call('/v1/ai/requests/'+id+'/'+endpoint,{headers,body}),reserve:async(id,protocol='visible-v1')=>reserveGeneration(f.env,{user_id:'test-user'},id,'hash',100,null,{deliveryProtocol:protocol})};
}
test('generated or closed UI: no debit until visible receipt; recover and debit once',async()=>{
 const f=setup();try{
 const id=randomUUID();await f.reserve(id);await finishGeneration(f.env,'test-user',id,raw,usage);
 assert.equal((await f.request(id,'delivered')).status,409);
 const closed={requestId:id,eventType:'not_displayed',reason:'panel_hidden',surface:'none'};
 for(let i=0;i<2;i++)assert.equal((await f.request(id,'display-outcome',closed)).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,200);
 const shown={requestId:id,eventType:'displayed',reason:'recovered_visible',surface:'sidepanel'};
 for(let i=0;i<2;i++)assert.equal((await f.request(id,'display-outcome',shown)).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,199);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM ai_display_events').get().n,2);
 }finally{f.sql.close()}
});
test('expiry releases unshown result; invalid event cannot debit',async()=>{
 const f=setup();try{const id=randomUUID();await f.reserve(id);await finishGeneration(f.env,'test-user',id,raw,usage);
 assert.equal((await f.request(id,'display-outcome',{requestId:id,eventType:'displayed',reason:'reply_closed',surface:'none'})).status,400);
 f.sql.prepare('UPDATE ai_requests SET response_expires_at=? WHERE request_id=?').run(Date.now()-1,id);
 await releaseExpiredDeliveryReservations(f.env,Date.now(),'test-user');
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,200);
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,0);
 }finally{f.sql.close()}
});
test('legacy receipt remains compatible pending client rollout',async()=>{
 const f=setup();try{const id=randomUUID();await f.reserve(id,'legacy');await finishGeneration(f.env,'test-user',id,raw,usage);
 assert.equal((await f.request(id,'delivered')).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,199);
 }finally{f.sql.close()}
});

test('terminal unshown A releases the last free credit; B can generate without recovery',async()=>{
 const f=setup();try{
 f.sql.exec("UPDATE credit_accounts SET free_balance=1 WHERE user_id='test-user'; UPDATE credit_batches SET grant_credits=1,remaining_credits=1 WHERE user_id='test-user'");
 const a=randomUUID(),b=randomUUID();await f.reserve(a);await finishGeneration(f.env,'test-user',a,raw,usage);
 const body={requestId:a,eventType:'not_displayed',reason:'reply_closed',surface:'none'};
 const closed=await f.request(a,'display-outcome',body);assert.equal(closed.status,200,JSON.stringify(closed.body));assert.equal(closed.body.released,true);
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,0);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,1);
 await f.reserve(b);await finishGeneration(f.env,'test-user',b,raw,usage);
 assert.equal((await f.request(b,'display-outcome',{requestId:b,eventType:'displayed',reason:'visible_candidate',surface:'inline'})).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,0);
 assert.equal((await f.request(a,'display-outcome',{requestId:a,eventType:'displayed',reason:'recovered_visible',surface:'sidepanel'})).status,409);
 }finally{f.sql.close()}
});

test('terminal receipt arriving before reservation fences only A and preserves last credit for B',async()=>{
 const f=setup();try{
 f.sql.exec("UPDATE credit_accounts SET free_balance=1 WHERE user_id='test-user'; UPDATE credit_batches SET grant_credits=1,remaining_credits=1 WHERE user_id='test-user'");
 const a=randomUUID(),b=randomUUID();
 const closed={requestId:a,eventType:'not_displayed',reason:'user_cancelled',surface:'none'};
 for(let i=0;i<2;i++){
  const result=await f.request(a,'display-outcome',closed);
  assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.released,true);
 }
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM ai_display_events WHERE request_id=?').get(a).n,1);
 await assert.rejects(f.reserve(a),e=>e.code==='GENERATION_FAILED');
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,0);
 await f.reserve(b);await finishGeneration(f.env,'test-user',b,raw,usage);
 assert.equal((await f.request(b,'display-outcome',{requestId:b,eventType:'displayed',reason:'visible_candidate',surface:'inline'})).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
 }finally{f.sql.close()}
});
test('cancelling a running A releases quota without waiting for provider; late output cannot debit B',async()=>{
 const f=setup();try{
 f.sql.exec("UPDATE credit_accounts SET free_balance=1 WHERE user_id='test-user'; UPDATE credit_batches SET grant_credits=1,remaining_credits=1 WHERE user_id='test-user'");
 const a=randomUUID(),b=randomUUID();await f.reserve(a);
 const result=await f.request(a,'display-outcome',{requestId:a,eventType:'not_displayed',reason:'user_cancelled',surface:'none'});
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.released,true);
 await f.reserve(b);await finishGeneration(f.env,'test-user',a,raw,usage);
 assert.equal(f.sql.prepare('SELECT status FROM ai_requests WHERE request_id=?').get(a).status,'upstream_failed');
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,1);
 await finishGeneration(f.env,'test-user',b,raw,usage);
 assert.equal((await f.request(b,'display-outcome',{requestId:b,eventType:'displayed',reason:'visible_candidate',surface:'inline'})).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
 }finally{f.sql.close()}
});

test('B carries A terminal handoff before reservation without a separate recovery HTTP response',async()=>{
 const f=setup();try{
 f.sql.exec("UPDATE credit_accounts SET free_balance=1 WHERE user_id='test-user'; UPDATE credit_batches SET grant_credits=1,remaining_credits=1 WHERE user_id='test-user'");
 const a=randomUUID(),b=randomUUID();
 await f.reserve(a);await finishGeneration(f.env,'test-user',a,raw,usage);
 const result=await f.generate(b,[{requestId:a,reason:'reply_closed'}]);
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.deepEqual(result.body.releasedRequestIds,[a]);
 assert.equal(f.sql.prepare('SELECT status FROM ai_requests WHERE request_id=?').get(a).status,'upstream_failed');
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,1);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,1);
 assert.equal((await f.request(b,'display-outcome',{requestId:b,eventType:'displayed',reason:'visible_candidate',surface:'inline'})).status,200);
 assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,0);
 }finally{f.sql.close()}
});
test('handoff cannot release a displayed or legacy request; B uses its own independent credit',async()=>{
 const f=setup();try{
 const displayed=randomUUID(),legacy=randomUUID(),b=randomUUID();
 await f.reserve(displayed);await finishGeneration(f.env,'test-user',displayed,raw,usage);
 assert.equal((await f.request(displayed,'display-outcome',{requestId:displayed,eventType:'displayed',reason:'visible_candidate',surface:'inline'})).status,200);
 await f.reserve(legacy,'legacy');await finishGeneration(f.env,'test-user',legacy,raw,usage);
 const result=await f.generate(b,[{requestId:displayed,reason:'reply_closed'},{requestId:legacy,reason:'reply_closed'},{requestId:b,reason:'user_cancelled'}]);
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.releasedRequestIds,undefined);
 assert.equal(f.sql.prepare('SELECT status FROM ai_requests WHERE request_id=?').get(displayed).status,'succeeded');
 assert.equal(f.sql.prepare('SELECT status FROM ai_requests WHERE request_id=?').get(legacy).status,'reserved');
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,2);
 }finally{f.sql.close()}
});

test('last purchased credit: terminal A handoff releases only the paid reservation and B debits exactly once',async()=>{
 const f=setup();try{
 f.sql.exec("UPDATE credit_batches SET remaining_credits=0,consumed_credits=grant_credits WHERE bucket='free'; UPDATE credit_accounts SET free_balance=0,paid_balance=1; INSERT INTO credit_batches(id,user_id,bucket,source_kind,grant_credits,remaining_credits,granted_at,history_confidence,status) VALUES('paid-batch','test-user','paid','legacy_paid',1,1,1,'tracked','active')");
 const a=randomUUID(),b=randomUUID();
 await f.reserve(a);await finishGeneration(f.env,'test-user',a,raw,usage);
 const result=await f.generate(b,[{requestId:a,reason:'reply_closed'}]);
 assert.equal(result.status,200,JSON.stringify(result.body));assert.deepEqual(result.body.releasedRequestIds,[a]);
 assert.equal(f.sql.prepare('SELECT paid_balance FROM credit_accounts').get().paid_balance,1);
 assert.equal(f.sql.prepare('SELECT paid_generation_reserved FROM credit_accounts').get().paid_generation_reserved,1);
 assert.equal(f.sql.prepare('SELECT state FROM ai_credit_allocations WHERE request_id=?').get(a).state,'released');
 const receipt={requestId:b,eventType:'displayed',reason:'visible_candidate',surface:'inline'};
 for(let i=0;i<2;i++)assert.equal((await f.request(b,'display-outcome',receipt)).status,200);
 assert.equal(f.sql.prepare('SELECT paid_balance FROM credit_accounts').get().paid_balance,0);
 assert.equal(f.sql.prepare('SELECT paid_generation_reserved FROM credit_accounts').get().paid_generation_reserved,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit' AND paid_delta=-1").get().n,1);
 }finally{f.sql.close()}
});

test('durable display evidence with failed debit and expiry remains auditable without charging or blocking B',async()=>{
 const f=setup();try{
 f.sql.exec("UPDATE credit_accounts SET free_balance=1 WHERE user_id='test-user'; UPDATE credit_batches SET grant_credits=1,remaining_credits=1 WHERE user_id='test-user'");
 const a=randomUUID(),b=randomUUID(),shown=id=>({requestId:id,eventType:'displayed',reason:'visible_candidate',surface:'inline'});
 await f.reserve(a);await finishGeneration(f.env,'test-user',a,raw,usage);
 const batch=f.DB.batch.bind(f.DB);
 f.DB.batch=async statements=>{
  if(statements.some(s=>/UPDATE ai_requests SET status='succeeded',consumed=1/.test(s.query)))throw Error('synthetic debit transaction unavailable');
  return batch(statements);
 };
 const failed=await f.request(a,'display-outcome',shown(a));
 assert.equal(failed.status,409);assert.equal(failed.body.code,'DELIVERY_CONFIRMATION_CONFLICT');
 f.DB.batch=batch;
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM ai_display_events WHERE request_id=? AND event_type='displayed'").get(a).n,1);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,0);
 f.env.ADMIN_PORTAL_ENABLED='1';
 f.sql.exec("UPDATE users SET role='admin' WHERE id='test-user'; INSERT INTO site_administrator(id,user_id,bound_at) VALUES(1,'test-user',1)");
 const audit=()=>f.call('/v1/admin/entitlement-activity?include_display=1',{method:'GET'});
 let activity=await audit();assert.equal(activity.status,200);
 assert.match(activity.body.items.find(e=>e.reference_id===a&&e.event_type==='display_displayed').reason,/not_debited_at_report · settlement_pending/);
 // No indefinite hold. Preserve the receipt, allow bounded expiry, and
 // do not attempt a retrospective charge after its reservation was released.
 f.sql.prepare('UPDATE ai_requests SET response_expires_at=? WHERE request_id=?').run(Date.now()-1,a);
 await releaseExpiredDeliveryReservations(f.env,Date.now(),'test-user');
 assert.equal(f.sql.prepare('SELECT free_generation_reserved FROM credit_accounts').get().free_generation_reserved,0);
 assert.equal((await f.request(a,'display-outcome',shown(a))).status,409);
 const next=await f.generate(b);assert.equal(next.status,200,JSON.stringify(next.body));
 assert.equal((await f.request(b,'display-outcome',shown(b))).status,200);
 activity=await audit();assert.equal(activity.status,200);
 const old=activity.body.items.find(e=>e.reference_id===a&&e.event_type==='display_displayed');
 const fresh=activity.body.items.find(e=>e.reference_id===b&&e.event_type==='display_displayed');
 assert.match(old.reason,/not_debited_at_report · ended_without_debit/);
 assert.match(fresh.reason,/not_debited_at_report · settled_now/);
 assert.equal(old.free_delta,0);assert.equal(fresh.free_delta,0);
 assert.ok(activity.body.items.some(e=>e.reference_id==='test-user:'+a&&e.event_type==='generation_release'&&e.free_delta===0));
 assert.ok(activity.body.items.some(e=>e.reference_id==='test-user:'+b&&e.event_type==='generation_debit'&&e.free_delta===-1));
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
 }finally{f.sql.close()}
});
