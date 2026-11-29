import test from "node:test";
import assert from "node:assert/strict";
import {createDiscoverySearchDiagnostic,matchSearchRequest} from "../staging/discovery/search-diagnostic.js";
const now=1795860000000,query="AI lang:zh";
const req=(v={},host="https://x.com")=>({method:"GET",url:host+"/i/api/graphql/example123/SearchTimeline?variables="+encodeURIComponent(JSON.stringify({rawQuery:query,product:"Latest",...v}))});
function event(){const listeners=new Set();return {addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f),emit:v=>{for(const f of [...listeners])f(v)},size:()=>listeners.size};}
function fixture(){const network={onRequestFinished:event(),onNavigated:event()},reports=[];let timer;
 const probe=createDiscoverySearchDiagnostic({network,notify:r=>reports.push(r),clock:()=>now,schedule:f=>(timer=f,1),unschedule:()=>{timer=null}});
 return {network,reports,probe,timeout:()=>timer?.()};}
function envelope(next){
 const t={__typename:"Tweet",rest_id:"101",legacy:{id_str:"101",user_id_str:"20",created_at:new Date(now-1000).toISOString(),full_text:"private fixture text",lang:"zh"},core:{user_results:{result:{__typename:"User",rest_id:"20",is_blue_verified:true,core:{screen_name:"fixture"},relationship_perspectives:{following:false}}}}};
 const entries=[{entryId:"tweet-101",content:{entryType:"TimelineTimelineItem",itemContent:{itemType:"TimelineTweet",tweet_results:{result:t}}}}];
 if(next)entries.push({entryId:"cursor-bottom",content:{entryType:"TimelineTimelineCursor",cursorType:"Bottom",value:next}});
 return {data:{search_by_raw_query:{search_timeline:{timeline:{instructions:[{type:"TimelineAddEntries",entries},...(!next?[{type:"TimelineTerminateTimeline",direction:"Bottom"}]:[])]}}}}};
}
const response=(request,next,status=200)=>({request,response:{status,content:{size:100}},getContent:cb=>cb(JSON.stringify(envelope(next)),"")});
test("diagnostic matches exact user query, native origin, GET and Latest only",()=>{
 assert.deepEqual(matchSearchRequest(req(),query),{latest:true,cursor:null});
 assert.deepEqual(matchSearchRequest(req({product:"Top"}),query),{latest:false});
 for(const r of [req({rawQuery:"other"}),req({},"https://example.com"),{...req(),method:"POST"},req({cursor:[]})])assert.equal(matchSearchRequest(r,query),null);
});
test("two native pages require exact cursor; output is anonymous and unverified",()=>{
 const {probe,network,reports}=fixture();assert.throws(()=>probe.start({query}),/invalid_context/);
 probe.start({query,authorized:true,maxPages:2});network.onRequestFinished.emit(response(req({product:"Top"}),"wrong"));
 network.onRequestFinished.emit(response(req({cursor:"unexpected"}),"wrong"));assert.equal(reports.length,1);
 network.onRequestFinished.emit(response(req(),"opaque-next"));assert.equal(reports.at(-1).phase,"progress");assert.equal(reports.at(-1).pages[0].hypotheticalFresh3h.zh,1);
 network.onRequestFinished.emit(response(req({cursor:"opaque-next"}),null));const r=reports.at(-1);assert.equal(r.phase,"complete");assert.equal(r.pages.length,2);assert.equal(r.nonLatestMatches,1);assert.equal(r.ownerVerified,false);assert.equal(r.badgeVerified,false);assert.equal(network.onRequestFinished.size(),0);
 for(const privateValue of ["opaque-next","private fixture text","fixture","AI lang:zh","101"])assert.equal(JSON.stringify(r).includes(privateValue),false);
});
test("access failures, navigation and late body callbacks stop without reading or publishing further data",()=>{
 for(const status of [401,403,429]){const {probe,network,reports}=fixture();probe.start({query,authorized:true});network.onRequestFinished.emit({...response(req(),null,status),getContent:()=>assert.fail("denied body")});assert.equal(reports.at(-1).phase,"rejected");assert.equal(probe.active,false);}
 const {probe,network,reports}=fixture();let pending;probe.start({query,authorized:true});network.onRequestFinished.emit({...response(req(),null),getContent:cb=>{pending=cb}});network.onNavigated.emit("https://x.com/home");pending(JSON.stringify(envelope(null)),"");assert.equal(reports.at(-1).reason,"navigation");assert.equal(reports.at(-1).pages.length,0);assert.equal(network.onNavigated.size(),0);
});
test("timeout and unrelated requests do not access content",()=>{
 const {probe,network,reports,timeout}=fixture();probe.start({query,authorized:true});network.onRequestFinished.emit({...response(req({rawQuery:"other"}),null),getContent:()=>assert.fail("unrelated body")});timeout();assert.equal(reports.at(-1).reason,"timeout");assert.equal(probe.active,false);
});
