import test from 'node:test';
import assert from 'node:assert/strict';
import {HostedAIClient} from '../services/hosted-ai-client.js';
import {DeliveryCoordinator} from '../services/delivery-coordinator.js';
import {AccountStateService} from '../services/account-state-service.js';
const id='12345678-1234-4234-8234-123456789abc';
const raw=JSON.stringify({recommendation:'reply',defaultStyle:'natural',language:'en',reason:'Relevant.',quoteCandidate:null,replies:{natural:'One.',light_humor:'Two.',thoughtful:'Three.'}});
test('visible mode: generation and recovery do not ACK; receipt endpoint only after display',async()=>{
 const paths=[],accountClient={request:async(path,options)=>{paths.push({path,body:options.body});return path.endsWith('/display-outcome')?{ok:true}:{raw};}};
 const c=new HostedAIClient({visibleDelivery:true,config:{hostedApiUrl:'https://example.test'},accountClient});
 assert.equal(await c.generateReplies({requestId:id,sourceText:'post'}),raw);
 assert.equal(paths[0].body.deliveryProtocol,'visible-v1');
 assert.equal(await c.receiveDelivery({requestId:id,raw}),raw);
 assert.equal(paths.length,1);
 await c.reportDisplayOutcome({requestId:id,eventType:'displayed',reason:'visible_candidate',surface:'inline'});
 assert.equal(paths[1].path,'/v1/ai/requests/'+id+'/display-outcome');
});
test('ready generation stays recoverable and commits history only after display; wrong owner cannot settle',async()=>{
 const data={},calls=[];let owner='owner-a',commits=0;
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=>owner,
  createClient:()=>({generateReplies:async()=>raw,reportDisplayOutcome:async e=>{calls.push(e);return {ok:true}}}),
  completion:{patch:()=>{commits++;return {}}}});
 await c.generateReplies({requestId:id,sourceText:'post',sourceUrl:'https://x.com/example/status/1'});
 assert.equal(commits,0);assert.equal(calls.length,0);assert.equal((await c.listPending()).length,1);
 await c.reportDisplayOutcome({requestId:id,eventType:'not_displayed',reason:'panel_hidden',surface:'none'});
 assert.equal(commits,0);
 owner='owner-b';await assert.rejects(c.reportDisplayOutcome({requestId:id,eventType:'displayed',reason:'recovered_visible',surface:'sidepanel'}),e=>e.code==='REQUEST_NOT_FOUND');
 owner='owner-a';await c.reportDisplayOutcome({requestId:id,eventType:'displayed',reason:'recovered_visible',surface:'sidepanel'});
 assert.equal(commits,1);assert.equal((await c.listPending()).length,0);assert.equal(calls.length,2);
 await c.reportDisplayOutcome({requestId:id,eventType:'displayed',reason:'recovered_visible',surface:'sidepanel'});assert.equal(commits,1);
});

test('more than eight unconfirmed or failed drafts never block a different request ID',async()=>{
 const data={},calls=[];
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=> 'owner-a',
  createClient:()=>({generateReplies:async input=>{calls.push(input.requestId);return raw;}})});
 for(let i=0;i<40;i++)await c.generateReplies({requestId:'12345678-1234-4234-8234-'+String(i).padStart(12,'0'),sourceText:'post '+i,sourceUrl:'https://x.com/example/status/'+(i+1)});
 assert.equal(calls.length,40);assert.equal((await c.listPending()).length,32);
});
test('a pending display confirmation for A never delays generation B',async()=>{
 const data={};let release,entered;
 const started=new Promise(resolve=>entered=resolve);
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=> 'owner-a',
  createClient:()=>({generateReplies:async()=>raw,reportDisplayOutcome:async()=>{entered();await new Promise(r=>release=r);return {ok:true}}})});
 const a={requestId:id,sourceText:'a',sourceUrl:'https://x.com/a/status/1'};
 const b={requestId:'12345678-1234-4234-8234-123456789abd',sourceText:'b',sourceUrl:'https://x.com/a/status/2'};
 await c.generateReplies(a);
 const receipt=c.reportDisplayOutcome({requestId:id,eventType:'displayed',reason:'visible_candidate',surface:'inline'});
 await started;
 try{assert.equal(await c.generateReplies(b),raw);}finally{release();await receipt;}
});

test('terminal A handoff survives failed receipt and restart; B never waits for A network',async()=>{
 const data={},calls=[];let rejectReceipt,entered;
 const started=new Promise(resolve=>entered=resolve);
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 let owner='owner-a';
 const options={storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=>owner,
  createClient:()=>({generateReplies:async input=>{calls.push(input);return raw;},reportDisplayOutcome:async()=>{entered();await new Promise((_,reject)=>rejectReceipt=reject);}})};
 const c=new DeliveryCoordinator(options);
 const a={requestId:id,sourceText:'a',sourceUrl:'https://x.com/a/status/1'};
 const b={requestId:'12345678-1234-4234-8234-123456789abd',sourceText:'b',sourceUrl:'https://x.com/a/status/2'};
 await c.generateReplies(a);
 const receipt=c.reportDisplayOutcome({requestId:id,eventType:'not_displayed',reason:'reply_closed',surface:'none'}).catch(e=>e);
 await started;
 try{
  assert.equal(await c.generateReplies(b),raw);
  assert.deepEqual(calls[1].priorTerminalOutcomes,[{requestId:id,reason:'reply_closed'}]);
 }finally{rejectReceipt(Error('network lost'));await receipt;}
 const restarted=new DeliveryCoordinator(options);
 assert.deepEqual(await restarted.priorTerminalOutcomes(owner,b.requestId),[{requestId:id,reason:'reply_closed'}]);
 owner='owner-b';assert.equal(await restarted.hasPriorTerminalOutcomes(owner),false);
});
test('display observed before lost ACK is never a terminal handoff',async()=>{
 const data={},calls=[];
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=> 'owner-a',
  createClient:()=>({generateReplies:async input=>{calls.push(input);return raw;},reportDisplayOutcome:async()=>{throw Error('network lost');}})});
 await c.generateReplies({requestId:id,sourceText:'a',sourceUrl:'https://x.com/a/status/1'});
 await assert.rejects(c.reportDisplayOutcome({requestId:id,eventType:'displayed',reason:'visible_candidate',surface:'inline'}));
 await assert.rejects(c.reportDisplayOutcome({requestId:id,eventType:'not_displayed',reason:'reply_closed',surface:'none'}),e=>e.code==='DISPLAY_ALREADY_OBSERVED');
 await c.generateReplies({requestId:'12345678-1234-4234-8234-123456789abd',sourceText:'b',sourceUrl:'https://x.com/a/status/2'});
 assert.deepEqual(calls[1].priorTerminalOutcomes,[]);
});

test('stale B storage snapshot still includes owner-bound A cancellation staged later',async()=>{
 const data={},calls=[];let owner='owner-a',readA,entered;
 const held=new Promise(resolve=>entered=resolve);
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=>owner,
  createClient:()=>({generateReplies:async input=>{calls.push(input);return raw;},reportDisplayOutcome:async()=>{entered();await new Promise(resolve=>readA=resolve);return {ok:true,released:true};}})});
 const stale=structuredClone(data);
 await c.generateReplies({requestId:id,sourceText:'a',sourceUrl:'https://x.com/a/status/1'});
 const receipt=c.reportDisplayOutcome({requestId:id,eventType:'not_displayed',reason:'reply_closed',surface:'none'});
 await held;
 try{
  assert.deepEqual(await c.priorTerminalOutcomes('owner-a','new',stale),[{requestId:id,reason:'reply_closed'}]);
  assert.deepEqual(await c.priorTerminalOutcomes('owner-b','new',stale),[]);
  assert.deepEqual(await c.priorTerminalOutcomes('owner-a',id,stale),[]);
 }finally{readA();await receipt;}
 assert.deepEqual(await c.priorTerminalOutcomes('owner-a','new',stale),[]);
});

test('visible recovery cannot share an old account promise or return a stale account result',async()=>{
 const data={},calls=[];let owner='owner-a',token='token-a',release,entered;
 const started=new Promise(resolve=>entered=resolve);
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,getAccountId:async()=>owner,getSessionToken:async()=>token,
  createClient:()=>({recoverGeneration:async(requestId,abandon,expectedToken)=>{
   calls.push({requestId,abandon,expectedToken});
   if(expectedToken==='token-a'){entered();await new Promise(resolve=>release=resolve);}
   return {state:'ready',requestId:id,raw};
  },receiveDelivery:async state=>state.raw})});
 const a=c.recoverPending().catch(e=>e);
 await started;
 owner='owner-b';token='token-b';
 try{
  const b=await c.recoverPending();
  assert.equal(b.requestId,id);
  assert.deepEqual(calls.map(x=>x.expectedToken),['token-a','token-b']);
  assert.deepEqual((await c.listPending()).map(x=>x.requestId),[id]);
 }finally{release();}
 assert.equal((await a).code,'AUTH_REQUIRED');
 assert.ok(data.pendingAiDeliveries.every(row=>row.ownerId==='owner-b'));
});
test('hosted recovery and abandon transport are bound to the expected auth token',async()=>{
 const calls=[];
 const c=new HostedAIClient({visibleDelivery:true,config:{hostedApiUrl:'https://example.test'},accountClient:{request:async(path,opts)=>{calls.push({path,opts});return {state:'released'};}}});
 await c.recoverGeneration(id,false,'token-a');await c.recoverGeneration(id,true,'token-a');
 assert.deepEqual(calls.map(x=>x.opts.expectedToken),['token-a','token-a']);
 assert.equal(calls[1].opts.method,'POST');
});

for(const mode of ['network','parser','timeout'])test('failed A stages terminal handoff before error escapes, B never waits for notification: '+mode,async()=>{
 const data={},calls=[];
 const storage={get:async()=>structuredClone(data),set:async x=>Object.assign(data,structuredClone(x))};
 const a={requestId:id,sourceText:'a',sourceUrl:'https://x.com/a/status/1'};
 const b={requestId:'12345678-1234-4234-8234-123456789abd',sourceText:'b',sourceUrl:'https://x.com/a/status/2'};
 let late;
 const c=new DeliveryCoordinator({storage,fastPostSwitch:true,visibleDelivery:true,waitTimeoutMs:mode==='timeout'?25:500,getAccountId:async()=> 'owner-a',
  createClient:()=>({generateReplies:async input=>{
    calls.push(input);
    if(input.requestId===a.requestId){
      if(mode==='timeout')return new Promise(resolve=>late=resolve);
      if(mode==='parser'){const {InvalidAIResponseError}=await import('../utils/errors.js');throw new InvalidAIResponseError('invalid synthetic response');}
      throw Object.assign(Error('lost synthetic response'),{code:'NETWORK_ERROR'});
    }
    return raw;
  }})});
 await assert.rejects(c.generateReplies(a));
 // Deliberately no reportDisplayOutcome call between A and B.
 assert.equal(await c.generateReplies(b),raw);
 assert.deepEqual(calls[1].priorTerminalOutcomes,[{requestId:id,reason:'generation_error'}]);
 if(late)late(raw);
 assert.equal(calls.length,2);
});

test('P0 parallel snapshot reuses fresh token for owner lookup but rechecks live token before generation',async()=>{
 const data={},calls=[],lookups=[];let token='token-a',reads=0;
 const states=new AccountStateService({client:{token:async()=>{reads++;return token;}}});
 states.cached={user:{userId:'owner-a'}};states.cachedToken='token-a';states.cachedAt=Date.now();
 const c=new DeliveryCoordinator({storage:{get:async()=>structuredClone(data),set:async patch=>Object.assign(data,structuredClone(patch))},fastPostSwitch:true,visibleDelivery:true,
  getSessionToken:async()=>{reads++;return token;},
  getAccountId:async expected=>{lookups.push(expected);const owner=await states.getOwnerId(expected);if(lookups.length===1)token='token-b';return owner;},
  createClient:()=>({generateReplies:async input=>{calls.push(input);return raw;}})});
 await assert.rejects(c.generateReplies({requestId:id,sourceText:'a',sourceUrl:'https://x.com/a/status/1'}),e=>e.code==='AUTH_REQUIRED');
 assert.deepEqual(lookups,['token-a']);assert.equal(reads,2,'snapshot plus live fence, no duplicate owner lookup read');
 assert.equal(calls.length,0);assert.equal(data.pendingAiDeliveries,undefined);
});
