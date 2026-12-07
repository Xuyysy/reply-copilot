import test from "node:test";
import assert from "node:assert/strict";
import {OfflineMvpClient} from "../userscript/phase1/offline-mvp-client.mjs";
const deviceId="12345678-1234-4123-8123-123456789abc", id="23456789-1234-4123-8123-123456789abc";
const token="a".repeat(64), bearer="b".repeat(64);
const present=()=>true; // explicit synthetic presentation, never a DOM claim
const input=()=>({requestId:id,sourceText:"Synthetic post",sourceUrl:"https://x.com/example/status/123",replyStyle:"natural-friendly"});
const result={requestId:id,raw:JSON.stringify({recommendation:"reply",defaultStyle:"natural",language:"en",replies:{natural:"Synthetic natural",light_humor:"Synthetic humor",thoughtful:"Synthetic thoughtful"},reason:"Synthetic reason",quoteCandidate:null})};
function setup(){
 let now=1700000000000,handler=null;const calls=[];
 const defaultResponse=c=>{
  switch(c.path){
   case "/v1/extension/device-code":return {deviceCode:"ABCDEF12",deviceToken:token,verificationUrl:"https://fixture.invalid/account?device_code=ABCDEF12",expiresAt:new Date(now+600000).toISOString(),intervalSeconds:3};
   case "/v1/extension/exchange":return {status:"approved",accessToken:bearer,expiresAt:new Date(now+86400000).toISOString()};
   case "/v1/me":return {user:{userId:"fixture-owner",status:"active",emailVerified:true}};
   case "/v1/ai/generate":return result;
   case "/v1/ai/requests/"+id+"/display-outcome":return {ok:true,requestId:id,alreadyConfirmed:false};
   case "/v1/ai/requests/"+id:return {state:"ready",...result};
   case "/v1/auth/logout":return {ok:true};
   default:throw Error("unexpected fixture route");
  }
 };
 const client=new OfflineMvpClient({deviceId,clock:()=>now,sendFixture:async c=>{calls.push(c);return handler?handler(c,defaultResponse):defaultResponse(c);}});
 const bind=async()=>{await client.beginBinding();now+=3000;await client.pollBinding();client.confirmIdentity("fixture-owner");client.setEditor("123");};
 return {client,calls,bind,tick:ms=>now+=ms,override:h=>{handler=h;}};
}
test("MVP binding, explicit identity review, three candidates after ACK, and logout",async()=>{
 const f=setup(),c=f.client;
 await c.beginBinding();f.tick(3000);const review=await c.pollBinding();
 assert.equal(review.auth.status,"identity-review");c.setEditor("123");
 await assert.rejects(c.generate(input(),present),{code:"AUTH_OR_EDITOR_REQUIRED"});
 c.confirmIdentity("fixture-owner");
 f.override((cmd,respond)=>{if(cmd.path.endsWith("/display-outcome"))assert.equal(c.view().result,null);return respond(cmd);});
 const view=await c.generate(input(),present);
 assert.equal(view.result.result.replies.natural,"Synthetic natural");
 assert.equal(Object.keys(view.result.result.replies).length,3);
 assert.equal(view.result.replyEligible,true);
 assert.ok(!JSON.stringify(view).includes(bearer));assert.ok(!JSON.stringify(view).includes(token));
 assert.equal(f.calls.find(x=>x.path==="/v1/ai/generate").bearer,bearer);
 assert.equal(f.calls.filter(x=>x.path.endsWith("/display-outcome")).length,1);
 assert.equal((await c.logout()).auth.status,"idle");assert.equal(c.view().result,null);
});
test("lost exchange stays uncertain, no duplicate binding",async()=>{
 const f=setup(),c=f.client;await c.beginBinding();f.tick(3000);
 f.override((cmd,respond)=>{if(cmd.path.endsWith("/exchange"))throw Error("synthetic lost response");return respond(cmd);});
 await assert.rejects(c.pollBinding(),{code:"TRANSPORT_UNCERTAIN"});
 assert.equal(c.view().auth.status,"exchange-outcome-unknown");
 await assert.rejects(c.beginBinding(),{code:"BINDING_NOT_IDLE"});
});
test("lost ACK explicitly recovers original request, no new generation",async()=>{
 const f=setup(),c=f.client;await f.bind();
 f.override((cmd,respond)=>{if(cmd.path.endsWith("/display-outcome"))throw Error("synthetic lost ACK");return respond(cmd);});
 await assert.rejects(c.generate(input(),present),{code:"TRANSPORT_UNCERTAIN"});
 assert.equal(c.view().result,null);assert.equal(c.view().deliveryStatus,"recovery-required");
 await assert.rejects(c.generate(input(),present),{code:"RECOVERY_REQUIRED"});
 f.override(null);assert.ok((await c.recover(present)).result);
 assert.equal(f.calls.filter(x=>x.path==="/v1/ai/generate").length,1);
 assert.equal(f.calls.filter(x=>x.path.endsWith("/display-outcome")).length,2);
});
test("editor change during generation fences ACK and duplicate click",async()=>{
 const f=setup(),c=f.client;await f.bind();let resolve;
 f.override((cmd,respond)=>cmd.path==="/v1/ai/generate"?new Promise(r=>{resolve=()=>r(respond(cmd));}):respond(cmd));
 const pending=c.generate(input(),present);assert.throws(()=>c.generate(input(),present),{code:"BUSY"});
 c.setEditor("456");resolve();
 await assert.rejects(pending,{code:"STALE_EDITOR"});
 assert.equal(c.view().result,null);assert.equal(f.calls.filter(x=>x.path.endsWith("/display-outcome")).length,0);
});
test("editor change during ACK never exposes candidate in reopened same post",async()=>{
 const f=setup(),c=f.client;await f.bind();let resolve,started;
 const wait=new Promise(r=>{started=r;});
 f.override((cmd,respond)=>cmd.path.endsWith("/display-outcome")?new Promise(r=>{resolve=()=>r(respond(cmd));started();}):respond(cmd));
 const pending=c.generate(input(),present);await wait;
 c.setEditor(null);c.setEditor("123");resolve();
 const settled=await pending;assert.equal(settled.deliveryStatus,"confirmed");assert.equal(settled.result,null);
});
test("expired session never dispatches generation",async()=>{
 const f=setup(),c=f.client;await f.bind();f.tick(86400000);
 await assert.rejects(c.generate(input(),present),{code:"SESSION_EXPIRED"});
 assert.equal(c.view().auth.status,"revocation-required");assert.equal(c.view().result,null);
 assert.equal(f.calls.filter(x=>x.path==="/v1/ai/generate").length,0);
});
test("explicit same-ID retry after missing status keeps immutable original payload",async()=>{
 const f=setup(),c=f.client;await f.bind();const original=input();
 f.override((cmd,respond)=>{if(cmd.path==="/v1/ai/generate")throw Error("synthetic lost generation");return respond(cmd);});
 await assert.rejects(c.generate(original,present),{code:"TRANSPORT_UNCERTAIN"});
 original.sourceText="Changed post";
 f.override((cmd,respond)=>cmd.method==="GET"&&cmd.path==="/v1/ai/requests/"+id?{requestId:id,state:"missing"}:respond(cmd));
 await c.recover(present);assert.equal(c.view().deliveryStatus,"missing");
 f.override(null);assert.ok((await c.retryMissing(present)).result);
 const calls=f.calls.filter(x=>x.path==="/v1/ai/generate");assert.equal(calls.length,2);
 assert.deepEqual(calls[0],calls[1]);assert.equal(calls[1].body.post.text,"Synthetic post");
});

test("reading after expiration hides previously confirmed candidates",async()=>{
 const f=setup(),c=f.client;await f.bind();await c.generate(input(),present);
 assert.ok(c.view().result);f.tick(86400000);
 assert.equal(c.view().auth.status,"revocation-required");assert.equal(c.view().result,null);
});
test("close after presentation and in-flight ACK records settlement without stale candidate",async()=>{
 const f=setup(),c=f.client;await f.bind();let resolve,started;
 const wait=new Promise(r=>{started=r;});
 f.override((cmd,respond)=>cmd.path.endsWith("/display-outcome")?new Promise(r=>{resolve=()=>r(respond(cmd));started();}):respond(cmd));
 const pending=c.generate(input(),present);await wait;c.setEditor(null);resolve();
 const view=await pending;assert.equal(view.deliveryStatus,"confirmed");assert.equal(view.result,null);
 assert.equal(f.calls.filter(x=>x.path.endsWith("/display-outcome")).length,1);
 c.setEditor("123");assert.equal(c.view().result,null);
});
test("abandoned editor cannot ACK ready result and remains in recovery",async()=>{
 const f=setup(),c=f.client;await f.bind();
 f.override((cmd,respond)=>{if(cmd.path==="/v1/ai/generate")throw Error("lost");return respond(cmd);});
 await assert.rejects(c.generate(input(),present),{code:"TRANSPORT_UNCERTAIN"});
 c.setEditor("456");f.override(null);
 await assert.rejects(c.recover(present),{code:"STALE_EDITOR"});
 assert.equal(c.view().deliveryStatus,"recovery-required");assert.equal(c.view().result,null);
 assert.equal(f.calls.filter(x=>x.path.endsWith("/display-outcome")).length,0);
});
test("confirmed request id cannot be reused for new generation even with case change",async()=>{
 const f=setup(),c=f.client;await f.bind();await c.generate(input(),present);
 await assert.rejects(c.generate(input(),present),{code:"REQUEST_ID_REUSED"});
 await assert.rejects(c.generate({...input(),requestId:id.toUpperCase()},present),{code:"REQUEST_ID_REUSED"});
 assert.equal(f.calls.filter(x=>x.path==="/v1/ai/generate").length,1);
});

test("no presentation callback, false presentation, or editor replacement before display cannot dispatch ACK",async()=>{
 for(const mode of ["missing","not-shown","replaced"]){
  const f=setup(),c=f.client;await f.bind();
  const show=mode==="missing"?undefined:mode==="not-shown"?()=>false:()=>{c.setEditor("456");return true;};
  await assert.rejects(c.generate(input(),show),{code:mode==="replaced"?"STALE_EDITOR":"PRESENTATION_CANCELLED"});
  assert.equal(c.view().result,null);
  assert.equal(c.view().deliveryStatus,"recovery-required");
  assert.equal(f.calls.filter(x=>x.path.endsWith("/display-outcome")).length,0);
 }
});
