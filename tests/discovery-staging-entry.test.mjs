import test from "node:test";
import assert from "node:assert/strict";
import {createStagingIdentity} from "../staging/discovery/account-identity.js";
import {stagingSearchApproval} from "../staging/discovery/approved-config.js";
const profile=(href,visible=true)=>({href,getClientRects:()=>visible?[{}]:[],closest:()=>null});
function setup(){
 const calls=[],events=new Map();let cookies=[{name:"twid",value:"u%3D10"}],links=[profile("https://x.com/alice")],tick;
 const doc={querySelectorAll:()=>links,addEventListener(){},removeEventListener(){}};
 const store={async getAll(a){calls.push(a);return cookies},addEventListener:(k,f)=>events.set(k,f),removeEventListener:k=>events.delete(k)};
 const win={document:doc,location:{origin:"https://x.com"},setInterval:f=>{tick=f;return 1},clearInterval:()=>{tick=null},addEventListener(){},removeEventListener(){}};
 const identity=createStagingIdentity({win,store});
 return {identity,calls,events,setCookies:v=>{cookies=v},setLinks:v=>{links=v},tick:()=>tick?.(),win};
}
test("fixed Staging search operation with explicit bounded pilot; no alternate host",()=>{
 const a=stagingSearchApproval("https://x.com");assert.equal(a.authorized,true);assert.equal(a.maxPages,2);assert.equal(a.minIntervalMs,1800);assert.match(a.path,/SearchTimeline$/);assert.ok(Object.values(a.features).every(x=>typeof x==="boolean"));
 assert.throws(()=>stagingSearchApproval("https://example.com"),/source_unavailable/);
});
test("current numeric account ID and unique visible profile; only named non-authentication cookie",async()=>{
 const f=setup();assert.deepEqual(await f.identity.identify(),{ownerUserId:"10",accountSessionId:"account-10-alice"});assert.deepEqual(f.calls,[{name:"twid"}]);
 f.setLinks([profile("https://x.com/alice"),profile("https://x.com/bob")]);await assert.rejects(()=>f.identity.identify(),/owner_unverified/);
 f.setLinks([profile("https://x.com/alice",false)]);await assert.rejects(()=>f.identity.identify(),/owner_unverified/);
 f.setLinks([profile("https://x.com/alice")]);f.setCookies([{name:"twid",value:"u=10"},{name:"twid",value:"u=11"}]);await assert.rejects(()=>f.identity.identify(),/owner_unverified/);
 await assert.rejects(()=>createStagingIdentity({win:f.win,store:null}).identify(),/owner_unverified/);
});
test("identity change subscription observes account switch and removes listener",async()=>{
 const f=setup();let changes=0;const stop=f.identity.subscribeIdentity(()=>changes++);await new Promise(r=>setImmediate(r));
 f.setCookies([{name:"twid",value:"u=11"}]);f.setLinks([profile("https://x.com/bob")]);f.events.get("change")({changed:[{name:"twid"}]});await new Promise(r=>setImmediate(r));assert.equal(changes,1);
 stop();assert.equal(f.events.size,0);f.tick();assert.equal(changes,1);
});
