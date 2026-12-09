import test from "node:test";
import assert from "node:assert/strict";
import {createAutoReplyAttempt} from "../userscript/auto-reply.mjs";
const id="00000000-0000-4000-8000-000000000001";
const raw=JSON.stringify({recommendation:"reply",defaultStyle:"natural",language:"en",reason:"Relevant",replies:{natural:"Example reply",light_humor:"Example joke",thoughtful:"Example thought"},quoteCandidate:null});
function fixture(extra={}){
 const calls=[];let current=true,draft=false,owner=true;
 const f={calls,close:()=>current=false,type:()=>draft=true,switchOwner:()=>owner=false};
 const args={requestId:id,post:{text:"Example post",url:"https://x.com/example/status/1"},ownerCurrent:()=>owner,editorCurrent:()=>current,hasDraft:()=>draft,
 generate:async input=>{calls.push("generate");assert.equal(input.deliveryProtocol,"visible-v1");return {requestId:id,raw};},
 present:async(candidate,eligible)=>{calls.push("present");assert.equal(eligible(),true);return true;},
 reportOutcome:async body=>{calls.push(body.eventType);assert.equal(body.requestId,id);return {ok:true,requestId:id,released:body.eventType==="not_displayed"};},
 fill:(text,eligible)=>{assert.equal(eligible(),true);assert.equal(text,"Example reply");calls.push("fill");return true;}};
 f.attempt=createAutoReplyAttempt({...args,...extra});return f;
}
test("fresh mobile core fills only after visible receipt, once per opening",async()=>{
 const f=fixture();assert.equal(await f.attempt.run(),"filled");assert.equal(await f.attempt.run(),"skipped");
 assert.deepEqual(f.calls,["generate","present","displayed","fill"]);
});
test("fresh mobile core skips existing drafts and stale accounts",async()=>{
 const f=fixture();f.type();assert.equal(await f.attempt.run(),"skipped");assert.deepEqual(f.calls,[]);
 const g=fixture();g.switchOwner();assert.equal(await g.attempt.run(),"skipped");assert.deepEqual(g.calls,[]);
});
test("fresh mobile core releases a closed editor before presentation",async()=>{
 let f;f=fixture({generate:async()=>{f.calls.push("generate");f.close();return {requestId:id,raw};}});
 assert.equal(await f.attempt.run(),"released");assert.deepEqual(f.calls,["generate","not_displayed"]);
});
test("fresh mobile core never overwrites a draft typed during receipt",async()=>{
 let f;f=fixture({reportOutcome:async body=>{f.calls.push(body.eventType);f.type();return {ok:true,requestId:id};}});
 assert.equal(await f.attempt.run(),"presented");assert.deepEqual(f.calls,["generate","present","displayed"]);
});
test("fresh mobile core does not release or fill after an uncertain display receipt",async()=>{
 let f;f=fixture({reportOutcome:async body=>{f.calls.push(body.eventType);throw Error("Synthetic network failure");}});
 assert.equal(await f.attempt.run(),"uncertain");assert.deepEqual(f.calls,["generate","present","displayed"]);
});
test("fresh mobile core will not force quote or skip into a reply editor",async()=>{
 let f;f=fixture({generate:async()=>{f.calls.push("generate");return {requestId:id,raw:JSON.stringify({...JSON.parse(raw),recommendation:"skip"})};}});
 assert.equal(await f.attempt.run(),"presented");assert.deepEqual(f.calls,["generate","present","displayed"]);
});
