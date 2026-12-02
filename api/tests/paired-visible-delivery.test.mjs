// TEST ONLY: actual pinned Chrome client and actual Worker HTTP handlers.
// No network, remote D1, real provider, account or payment. The only SQL
// below runs in a fresh in-memory SQLite database owned by this fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {fixture} from './helpers/payment-v2.mjs';

const CLIENT_SHA='73073752fd2689e0be18628071dbf06cd481f205';
const SERVER_SHA='1f2d6f54643237676b865d1649f6ec4b2683fae9';
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const makeInput=n=>({requestId:randomUUID(),sourceText:'Synthetic public post '+n,sourceUrl:'https://x.com/example/status/'+n});
const receipt=(id,eventType='displayed')=>({requestId:id,eventType,reason:eventType==='displayed'?'visible_candidate':'reply_closed',surface:eventType==='displayed'?'inline':'none'});
async function setup(t,credits=1,{schemaReady=true}={}){
 const dir=mkdtempSync(path.join(tmpdir(),'xrh-paired-local-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const archive=execFileSync('git',['archive',CLIENT_SHA],{maxBuffer:64*1024*1024});
 execFileSync('tar',['-x','-C',dir],{input:archive});
 const imp=p=>import(pathToFileURL(path.join(dir,p)).href);
 const [{AccountClient},{AccountStateService},{HostedAIClient},{DeliveryCoordinator},{AIProviderRouter}]=await Promise.all(['services/account-client.js','services/account-state-service.js','services/hosted-ai-client.js','services/delivery-coordinator.js','services/ai-provider-router.js'].map(imp));
 const f=fixture();
 t.after(()=>f.sql.close());
 if(schemaReady){
  f.sql.exec(readFileSync(new URL('../sql-proposals/0033_ai_visible_delivery.sql',import.meta.url),'utf8'));
  f.env.AI_VISIBLE_DELIVERY_SCHEMA_READY='1';
 }
 f.sql.prepare("UPDATE credit_accounts SET free_balance=? WHERE user_id='test-user'").run(credits);
 f.sql.prepare("UPDATE credit_batches SET grant_credits=?,remaining_credits=? WHERE user_id='test-user'").run(credits,credits);
 f.sql.exec("UPDATE sessions SET kind='extension'");
 const data={replyCopilotAccountToken:'b'.repeat(64)},calls=[];
 const storage={get:async keys=>Object.fromEntries((typeof keys==='string'?[keys]:keys??Object.keys(data)).map(k=>[k,structuredClone(data[k])])),set:async patch=>Object.assign(data,structuredClone(patch))};
 const config={channel:'staging',hostedApiUrl:f.env.API_ORIGIN,requestTimeoutMs:5000};
 let intercept=null;
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);assert.equal(u.origin,f.env.API_ORIGIN,'no external transport permitted');
  const body=init.body?JSON.parse(init.body):undefined;
  calls.push({path:u.pathname,body});
  const invoke=async()=>{
   const res=await f.call(u.pathname+u.search,{method:init.method,body,headers:{...init.headers,Origin:f.env.EXTENSION_ORIGIN,Cookie:''}});
   return Response.json(res.body,{status:res.status});
  };
  return intercept?intercept({path:u.pathname,body,invoke}):invoke();
 };
 const client=new AccountClient({config,storage,fetchImpl});
 const states=new AccountStateService({config,client});
 const coordinator=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getSessionToken:()=>client.token(),getAccountId:expectedToken=>states.getOwnerId(expectedToken),createClient:()=>new HostedAIClient({config,accountClient:client,visibleDelivery:true})});
 const router=new AIProviderRouter({config,accountStates:states,hostedFactory:()=>coordinator});
 const row=id=>f.sql.prepare('SELECT status,consumed FROM ai_requests WHERE request_id=?').get(id);
 const balance=()=>({...f.sql.prepare('SELECT free_balance,free_generation_reserved FROM credit_accounts').get()});
 const debitCount=()=>f.sql.prepare("SELECT COUNT(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n;
 return {f,states,router,coordinator,calls,row,balance,debitCount,legacyClient:new HostedAIClient({config,accountClient:client,visibleDelivery:false}),setIntercept:fn=>intercept=fn, switchToken:token=>{data.replyCopilotAccountToken=token;states.invalidate();}};
}
test('pinned Chrome + Worker: last credit, lost A terminal HTTP, B handoff and idempotent visible debit',async t=>{
 const x=await setup(t),a=makeInput(101),b=makeInput(102);
 assert.equal(typeof await x.router.generateReplies(a),'string');
 assert.ok(x.calls.some(c=>c.path==='/v1/extension/bootstrap'),'exercise packaged Staging account path');
 assert.deepEqual(x.balance(),{free_balance:1,free_generation_reserved:1});
 assert.equal(x.debitCount(),0);
 assert.equal((await x.states.getState({force:true})).status,'credits_exhausted');
 const held=defer(),entered=defer();
 x.setIntercept(async({path,body,invoke})=>{
  if(path.endsWith('/display-outcome')&&body.requestId===a.requestId){
   entered.resolve();await held.promise;throw Error('synthetic lost cancellation transport');
  }
  return invoke();
 });
 const failed=x.coordinator.reportDisplayOutcome(receipt(a.requestId,'not_displayed')).catch(e=>e);
 await entered.promise;
 try{
  assert.equal(typeof await x.router.generateReplies(b),'string','B must not wait on A HTTP');
  const wire=x.calls.find(c=>c.path==='/v1/ai/generate'&&c.body.requestId===b.requestId);
  assert.deepEqual(wire.body.priorTerminalOutcomes,[{requestId:a.requestId,reason:'reply_closed'}]);
  assert.equal(x.row(a.requestId).status,'upstream_failed');
  assert.deepEqual(x.balance(),{free_balance:1,free_generation_reserved:1});
  assert.equal(x.debitCount(),0);
  for(let i=0;i<2;i++)assert.equal((await x.coordinator.reportDisplayOutcome(receipt(b.requestId))).ok,true);
  assert.equal(x.row(b.requestId).consumed,1);
  assert.equal(x.row(a.requestId).consumed,0);
  assert.equal(x.debitCount(),1);
  assert.deepEqual(x.balance(),{free_balance:0,free_generation_reserved:0});
 }finally{held.resolve();await failed;}
});
test('pinned Chrome + Worker: terminal A before delayed generation cannot take last credit from B',async t=>{
 const x=await setup(t),a=makeInput(201),b=makeInput(202);
 const held=defer(),entered=defer();
 x.setIntercept(async({path,body,invoke})=>{
  if(path==='/v1/ai/generate'&&body.requestId===a.requestId){entered.resolve();await held.promise;}
  return invoke();
 });
 const old=x.router.generateReplies(a).catch(e=>e);
 await entered.promise;
 try{
  assert.equal((await x.coordinator.reportDisplayOutcome(receipt(a.requestId,'not_displayed'))).released,true);
  assert.equal(typeof await x.router.generateReplies(b),'string');
  assert.equal((await x.coordinator.reportDisplayOutcome(receipt(b.requestId))).ok,true);
 }finally{held.resolve();await old;}
 assert.equal(x.row(a.requestId).status,'upstream_failed');
 assert.equal(x.row(a.requestId).consumed,0);
 assert.equal(x.debitCount(),1);
 assert.deepEqual(x.balance(),{free_balance:0,free_generation_reserved:0});
});
test('pinned Chrome + Worker: A displayed but receipt pending, B with own credit completes independently',async t=>{
 const x=await setup(t,2),a=makeInput(301),b=makeInput(302);
 await x.router.generateReplies(a);
 const held=defer(),entered=defer();
 x.setIntercept(async({path,body,invoke})=>{
  if(path.endsWith('/display-outcome')&&body.requestId===a.requestId){entered.resolve();await held.promise;}
  return invoke();
 });
 const pending=x.coordinator.reportDisplayOutcome(receipt(a.requestId));
 await entered.promise;
 try{
  await x.router.generateReplies(b);
  const wire=x.calls.find(c=>c.path==='/v1/ai/generate'&&c.body.requestId===b.requestId);
  assert.equal(wire.body.priorTerminalOutcomes,undefined,'never release observed display');
  assert.equal((await x.coordinator.reportDisplayOutcome(receipt(b.requestId))).ok,true);
  assert.equal(x.debitCount(),1);
 }finally{held.resolve();await pending;}
 assert.equal(x.debitCount(),2);
 assert.deepEqual(x.balance(),{free_balance:0,free_generation_reserved:0});
 console.log('Paired protocol source pins',SERVER_SHA,CLIENT_SHA);
});

test('pinned Chrome + Worker: lost successful displayed response can be retried without a second debit',async t=>{
 const x=await setup(t,2),a=makeInput(401),b=makeInput(402);
 await x.router.generateReplies(a);
 let lost=false;
 x.setIntercept(async({path,body,invoke})=>{
  const response=await invoke();
  if(path.endsWith('/display-outcome')&&body.requestId===a.requestId&&!lost){lost=true;assert.equal(response.status,200);throw Error('synthetic response lost after commit');}
  return response;
 });
 await assert.rejects(x.coordinator.reportDisplayOutcome(receipt(a.requestId)),e=>e.code==='NETWORK_ERROR');
 assert.equal(x.debitCount(),1);
 await x.router.generateReplies(b);
 assert.equal((await x.coordinator.reportDisplayOutcome(receipt(b.requestId))).ok,true);
 assert.equal((await x.coordinator.reportDisplayOutcome(receipt(a.requestId))).ok,true);
 assert.equal(x.debitCount(),2);
 assert.deepEqual(x.balance(),{free_balance:0,free_generation_reserved:0});
});
test('pinned Chrome + Worker: new account recovery is independent of late old account response',async t=>{
 const x=await setup(t),a=makeInput(501),b=makeInput(502);
 await x.router.generateReplies(a);
 const held=defer(),entered=defer(),token='c'.repeat(64);
 x.f.sql.exec("INSERT INTO users(id,email,email_verified_at,created_at,username,password_hash) VALUES('other-user','other@example.test',1,1,'other-user','test-hash'); INSERT INTO credit_accounts(user_id,free_balance,paid_balance,created_at,updated_at) VALUES('other-user',1,0,1,1); INSERT INTO credit_batches(id,user_id,bucket,source_kind,grant_credits,remaining_credits,granted_at,history_confidence,status) VALUES('other-free','other-user','free','signup',1,1,1,'tracked','active')");
 x.f.sql.prepare("INSERT INTO sessions(id,token_hash,user_id,kind,created_at,expires_at) VALUES('other-session',?,'other-user','extension',1,?)").run(createHash('sha256').update(token).digest('hex'),Date.now()+600000);
 x.setIntercept(async({path,invoke})=>{
  const response=await invoke();
  if(path.endsWith('/'+a.requestId)){entered.resolve();await held.promise;}
  return response;
 });
 const stale=x.coordinator.recoverPending({requestId:a.requestId}).catch(e=>e);
 await entered.promise;
 try{
  x.switchToken(token);
  assert.equal(typeof await x.router.generateReplies(b),'string');
  const fresh=await x.coordinator.recoverPending({requestId:b.requestId});
  assert.equal(fresh.requestId,b.requestId);
  assert.equal((await x.coordinator.reportDisplayOutcome(receipt(b.requestId))).ok,true);
  assert.equal(x.row(a.requestId).consumed,0);
  assert.equal(x.row(b.requestId).consumed,1);
  assert.deepEqual((await x.coordinator.listPending()).map(r=>r.requestId),[]);
 }finally{held.resolve();}
 assert.equal((await stale).code,'AUTH_REQUIRED');
 assert.equal(x.debitCount(),1);
});

for(const schemaReady of [false,true])test('pinned Chrome legacy wire compatibility; schema ready='+schemaReady,async t=>{
 const x=await setup(t,2,{schemaReady}),a=makeInput(601),b=makeInput(602);
 if(!schemaReady){
  await assert.rejects(x.router.generateReplies(b),e=>e.code==='VISIBLE_DELIVERY_NOT_READY');
  assert.equal(x.row(b.requestId),undefined);
  assert.equal(x.debitCount(),0);
  assert.deepEqual(x.balance(),{free_balance:2,free_generation_reserved:0});
 }
 assert.equal(typeof await x.legacyClient.generateReplies(a),'string');
 assert.equal(x.row(a.requestId).consumed,1);
 assert.equal(x.debitCount(),1);
 assert.ok(x.calls.some(c=>c.path==='/v1/ai/requests/'+a.requestId+'/delivered'));
 assert.deepEqual(x.balance(),{free_balance:1,free_generation_reserved:0});
});

for(const mode of ['lost-response','invalid-response'])test('P0: failed A at last credit, no explicit cancellation message, immediate B succeeds: '+mode,async t=>{
 const x=await setup(t),a=makeInput(701),b=makeInput(702);
 x.setIntercept(async({path,body,invoke})=>{
  const response=await invoke();
  if(path==='/v1/ai/generate'&&body.requestId===a.requestId){
   assert.equal(response.status,200);
   if(mode==='lost-response')throw Error('synthetic A response lost after provider success');
   return Response.json({raw:'malformed synthetic result'},{status:200});
  }
  return response;
 });
 await assert.rejects(x.router.generateReplies(a));
 assert.equal(x.row(a.requestId).status,'reserved');
 assert.equal(x.debitCount(),0);
 assert.equal((await x.states.getState({force:true})).status,'credits_exhausted');
 // No UI cancellation, recovery, clock advance, retry of A, or separate receipt.
 assert.equal(typeof await x.router.generateReplies(b),'string');
 assert.deepEqual(x.calls.find(c=>c.path==='/v1/ai/generate'&&c.body.requestId===b.requestId).body.priorTerminalOutcomes,[{requestId:a.requestId,reason:'generation_error'}]);
 assert.equal(x.calls.some(c=>c.path.endsWith('/'+a.requestId+'/display-outcome')),false);
 assert.equal(x.row(a.requestId).consumed,0);
 assert.equal(x.row(a.requestId).status,'upstream_failed');
 assert.equal((await x.coordinator.reportDisplayOutcome(receipt(b.requestId))).ok,true);
 assert.equal(x.debitCount(),1);
 assert.deepEqual(x.balance(),{free_balance:0,free_generation_reserved:0});
});
