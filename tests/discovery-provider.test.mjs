import test from "node:test";
import assert from "node:assert/strict";
import {createDiscoveryProvider} from "../staging/discovery/provider.js";
import {collectDiscovery} from "../staging/discovery/collect.js";
import {createDiscoveryController} from "../staging/discovery/controller.js";
import {buildSearchPlan} from "../staging/discovery/query-plan.js";
const now=1795860000000,binding={ownerUserId:"10",sessionId:"test-session"},plan=buildSearchPlan([["AI"]]);
const row=(id,userId,type,following)=>({__typename:"Tweet",rest_id:id,legacy:{id_str:id,user_id_str:userId,created_at:new Date(now-60000).toISOString(),full_text:"test",favorite_count:1},core:{user_results:{result:{__typename:"User",rest_id:userId,is_blue_verified:true,verified_type:type,legacy:{screen_name:"u"+userId,following}}}}});
const body=rows=>({data:{search_by_raw_query:{search_timeline:{timeline:{instructions:[{type:"TimelineAddEntries",entries:rows.map(r=>({entryId:"tweet-"+r.rest_id,content:{entryType:"TimelineTimelineItem",itemContent:{itemType:"TimelineTweet",tweet_results:{result:r}}}}))},{type:"TimelineTerminateTimeline",direction:"Bottom"}]}}}}});
const response=(a,rows=[],extra={})=>({...binding,query:a.query,cursor:a.cursor,sort:a.sort,status:200,body:body(rows),...extra});
const create=transport=>createDiscoveryProvider({transport,binding,clock:()=>now});
const ident=async()=>binding;
const args={ownerUserId:"10",query:plan[0].query,cursor:null,sort:"latest"};
test("provider -> decoder -> collector excludes followed, gold, grey, unknown; no embedded quotes",async()=>{
 const a=row("101","20","Individual",false),q=row("999","99","Individual",false);a.legacy.is_quote_status=true;a.quoted_status_result={result:q};
 const p=create({identify:ident,search:async arg=>response(arg,[a,row("102","21","Business",false),row("103","22","Government",false),row("104","23","Individual",true),row("105","24","Individual",undefined)])});
 const result=await collectDiscovery({provider:p,ownerUserId:"10",plan,clock:()=>now});
 assert.deepEqual(result.candidates.map(x=>x.postId),["101"]);assert.equal(result.reason,"source_exhausted");p.close();
});
test("authorization failures stop provider rather than use next source",async()=>{
 for(const [status,code] of [[401,"unauthenticated"],[403,"forbidden"],[429,"rate_limited"]]){
 let calls=0;const p=create({identify:ident,search:async a=>{calls++;return response(a,[],{status});}});
 await assert.rejects(()=>p.readPage(args),new RegExp(code));await assert.rejects(()=>p.readPage(args),/cancelled/);assert.equal(calls,1);
 }
});
test("wrong viewer, session or response query cannot be projected",async()=>{
 for(const extra of [{ownerUserId:"11"},{sessionId:"other"},{query:"wrong"},{cursor:"wrong"}]){
 const p=create({identify:ident,search:async a=>response(a,[],extra)});
 await assert.rejects(()=>p.readPage(args),/identity_changed|response_mismatch/);
 }
 let n=0;const p=create({identify:async()=>++n===1?binding:{...binding,sessionId:"other"},search:async a=>response(a,[row("101","20","Individual",false)])});
 await assert.rejects(()=>p.readPage(args),/identity_changed/);
});
test("deadline or explicit cancel fences a transport that ignores abort",async()=>{
 const p=createDiscoveryProvider({binding,transport:{identify:ident,search:()=>new Promise(()=>{})},requestTimeoutMs:15});
 await assert.rejects(()=>p.readPage(args),/time_limit/);await assert.rejects(()=>p.readPage(args),/cancelled/);
 const ac=new AbortController();let entered;const start=new Promise(r=>{entered=r});const q=create({identify:ident,search:()=>{entered();return new Promise(()=>{})}});
 const pending=q.readPage({...args,signal:ac.signal});await start;ac.abort();await assert.rejects(pending,/cancelled/);
});
test("disabled controller makes no calls; verified response flows to local repository and ready state",async()=>{
 let calls=0,active=null,snapshot=null;const states=[];
 const p=create({identify:ident,search:async a=>{calls++;return response(a,[row("101","20","Individual",false)])}});
 const repository={async begin(ownerUserId){active={ownerUserId};return active;},async end(s){if(active===s)active=null;},async clear(){snapshot=null;},async replace(s,r){assert.equal(s,active);snapshot=r;},async read(){return {posts:snapshot.candidates,capturedAt:now}}};
 const c=createDiscoveryController({repository,provider:p,identify:async()=>"10",clock:()=>now,onState:s=>states.push(s)});
 assert.equal(await c.refresh(plan),null);assert.equal(calls,0);await c.setEnabled(true);assert.equal(calls,0);
 const result=await c.refresh(plan);assert.deepEqual(result.posts.map(x=>x.postId),["101"]);assert.equal(states.at(-1).status,"ready");await c.setEnabled(false);assert.deepEqual(states.at(-1),{status:"disabled",posts:[]});p.close();
});

test("source-specific absent-type profile never trusts the search hint or conflicting identity",async()=>{
 const a=row("101","20",undefined,false),b=row("102","21","Business",false),c=row("103","22","Government",false),d=row("104","23",undefined,true),e=row("105","24",undefined,undefined),f=row("106","25",undefined,false),g=row("107","26","unexpected",false),h=row("108","27",undefined,false);
 f.core.user_results.result.is_verified_organization=true;
 h.core.user_results.result.legacy.is_blue_verified=false;
 const transport={identify:ident,search:async arg=>response(arg,[a,b,c,d,e,f,g,h],{verificationProfile:"x-blue-absent-type-v1"})};
 for(const [verificationProfile,expected] of [["strict",[]],["x-blue-absent-type-v1",["101"]]]){
  const p=createDiscoveryProvider({transport,binding,clock:()=>now,verificationProfile});
  const result=await collectDiscovery({provider:p,ownerUserId:"10",plan,clock:()=>now});
  assert.deepEqual(result.candidates.map(x=>x.postId),expected);p.close();
 }
 assert.throws(()=>createDiscoveryProvider({transport,binding,verificationProfile:"unknown"}),/invalid_context/);
});
