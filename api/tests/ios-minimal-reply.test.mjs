import test from "node:test";
import assert from "node:assert/strict";
import {Script,runInNewContext} from "node:vm";
import {autoDraft,warning} from "../../userscript/minimal/reply.mjs";
import {buildMinimalIosCandidate} from "../scripts/build-ios-minimal-candidate.mjs";
function fixture(){
 const result={recommendation:"reply",defaultStyle:"natural",replies:{natural:"Synthetic draft",light_humor:"Synthetic joke",thoughtful:"Synthetic thought"}};
 let current=true,empty=true,confirmed=false,visible=true;const calls=[];
 const v={auth:{status:"connected"},busy:false,blocked:false,recoveryRequired:false,result:null};
 const session={view:()=>v,async generate(input,present){calls.push("generate");assert.equal(input.sourceText,"Fixture post");if(await present(result)){calls.push("receipt");confirmed=true;v.result={replyEligible:true,result};}},async useCandidate(fn){assert.ok(confirmed);calls.push("lease");await fn(result);}};
 const opts={session,post:{sourceText:"Fixture post",sourceUrl:"https://x.com/fixture/status/1"},requestId:"00000000-0000-4000-8000-000000000001",isCurrent:()=>current,isEmpty:()=>empty,present:async()=>{calls.push("present");return visible;},insert:text=>{assert.ok(confirmed);assert.equal(text,warning+"Synthetic draft");calls.push("insert");empty=false;return true;}};
 return {opts,v,calls,setCurrent:x=>current=x,setEmpty:x=>empty=x,setVisible:x=>visible=x};
}
test("minimal flow presents, confirms shared receipt, then fills once",async()=>{
 const f=fixture();assert.equal(await autoDraft(f.opts),true);
 assert.deepEqual(f.calls,["generate","present","receipt","lease","insert"]);
 assert.equal(await autoDraft(f.opts),false);
 assert.equal(f.calls.filter(x=>x==="generate").length,1);
});
test("minimal flow never generates for draft, unconfirmed account, unresolved settlement or blocked session",async()=>{
 for(const change of [f=>f.setEmpty(false),f=>f.setCurrent(false),f=>f.v.auth.status="identity-review",f=>f.v.recoveryRequired=true,f=>f.v.blocked=true,f=>f.v.busy=true]){
  const f=fixture();change(f);assert.equal(await autoDraft(f.opts),false);assert.deepEqual(f.calls,[]);
 }
});
test("minimal flow cannot settle hidden candidates or a closed editor",async()=>{
 const f=fixture();f.setVisible(false);assert.equal(await autoDraft(f.opts),false);assert.deepEqual(f.calls,["generate","present"]);
 const g=fixture();g.opts.present=async()=>{g.calls.push("present");g.setCurrent(false);return true;};
 assert.equal(await autoDraft(g.opts),false);assert.deepEqual(g.calls,["generate","present"]);
});
test("minimal flow preserves typing after receipt and before insertion",async()=>{
 const f=fixture(),use=f.opts.session.useCandidate;
 f.opts.session.useCandidate=async fn=>{f.setEmpty(false);return use(fn);};
 assert.equal(await autoDraft(f.opts),false);assert.deepEqual(f.calls,["generate","present","receipt","lease"]);
});
test("minimal candidate compiles and remains inert outside exact top-level X origin",async()=>{
 const script=buildMinimalIosCandidate();assert.match(script,/STAGING ACCEPTANCE ONLY/);assert.match(script,/TEST DRAFT/);assert.match(script,/\/\/ @match https:\/\/x\.com\/\*/);new Script(script);
 for(const origin of ["https://example.invalid","https://twitter.com","http://x.com"]){
  const w={location:{origin}};w.top=w;await runInNewContext(script,{window:w,get GM(){throw Error("Unexpected GM access");}});
 }
 const w={location:{origin:"https://x.com"},top:{}};await runInNewContext(script,{window:w,get GM(){throw Error("Unexpected GM access");}});
});
