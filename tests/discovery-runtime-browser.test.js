import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import {mountDiscoveryRuntime,mountAuthorizedWebDiscovery} from './staging/discovery/runtime.js';window.mountDiscoveryRuntime=mountDiscoveryRuntime;window.mountAuthorizedWebDiscovery=mountAuthorizedWebDiscovery;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
test("complete injected-source Chrome path: topic opt-in, pages, language, refresh, native link and teardown",{timeout:60000},async()=>{
 await withMomentumBrowser("<main><div><header data-page-header><div role='tablist'><button role='tab' data-pinned-timeline='for-you' aria-selected='true'>For you</button><button role='tab' data-pinned-timeline='following' aria-selected='false'>Following</button></div></header><div id='urt:home:for-you:test'>native</div></div></main><script>"+bundle+"</script>",async({evaluate})=>{
 const facts=await evaluate(`(async()=>{
 const now=1795860000000,values={},listeners=new Set(),identityListeners=new Set(),calls=[],connections=[];
 const api={storage:{local:{async get(k){return {[k]:values[k]}},async set(v){for(const [k,newValue] of Object.entries(v)){values[k]=newValue;for(const f of listeners)f({[k]:{newValue}},"local")}}},onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}}};
 const put=(k,v)=>api.storage.local.set({["xrh.discovery."+k+".v1"]:v});
 const make=(id,uid,lang,type="Individual",following=false)=>({__typename:"Tweet",rest_id:id,legacy:{id_str:id,user_id_str:uid,created_at:new Date(now-1000).toISOString(),full_text:"fixture "+lang,lang},core:{user_results:{result:{__typename:"User",rest_id:uid,core:{screen_name:"u"+uid},is_blue_verified:true,verification:{verified_type:type},relationship_perspectives:{following}}}}});
 const envelope=(rows,next)=>({data:{search_by_raw_query:{search_timeline:{timeline:{instructions:[{type:"TimelineAddEntries",entries:[...rows.map(t=>({entryId:"tweet-"+t.rest_id,content:{entryType:"TimelineTimelineItem",itemContent:{itemType:"TimelineTweet",tweet_results:{result:t}}}})),...(next?[{entryId:"cursor-bottom",content:{entryType:"TimelineTimelineCursor",cursorType:"Bottom",value:next}}]:[])]},...(!next?[{type:"TimelineTerminateTimeline",direction:"Bottom"}]:[])]}}}}});
 const source={accepted:true,identify:async()=>({ownerUserId:"10"}),subscribeIdentity:f=>{identityListeners.add(f);return ()=>identityListeners.delete(f)},async connect({ownerUserId}){const binding={ownerUserId,sessionId:"session-"+connections.length},state={closed:false};connections.push(state);return {binding,close:()=>{state.closed=true},transport:{identify:async()=>binding,search:async a=>{calls.push([a.query,a.cursor]);return {...binding,query:a.query,cursor:a.cursor,sort:a.sort,status:200,body:a.cursor?envelope([make("103","23","en"),make("104","24","zh","Business")],null):envelope([make("101","21","zh"),make("102","22","en"),make("105","25","zh","Individual",true)],"next")}}}}}};
 // Actual Chromium DOM and IndexedDB, but synthetic location and authorized transport.
 const win={document,indexedDB,location:{href:"https://x.com/home"},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener:window.addEventListener.bind(window),removeEventListener:window.removeEventListener.bind(window)};
 const wait=async (fn,stage)=>{for(let i=0;i<250;i++){if(fn())return true;await new Promise(r=>setTimeout(r,20));}throw Error("stage="+stage+"; calls="+calls.length+"; connections="+connections.length+"; panel="+(panel()?.querySelector("[role=status]")?.textContent??"missing"));};
 const entry=()=>document.querySelector(".xrh-discovery-entry-v1"),panel=()=>document.querySelector(".xrh-discovery-panel-v1"),links=()=>[...document.querySelectorAll(".xrh-discovery-panel-v1 a")].map(a=>a.href);
 const blocked=await mountDiscoveryRuntime({win,chromeApi:api,source:{accepted:false}});const gated=!entry()&&listeners.size===0;await blocked();
 const destroy=await mountDiscoveryRuntime({win,chromeApi:api,source,clock:()=>now});
 await new Promise(r=>setTimeout(r,30));const defaultOff=!entry()&&calls.length===0;
 await put("enabled",true);await wait(entry,"entry");const noAutoFetch=calls.length===0;entry().click();
 const noTopics=await wait(()=>links().length===3&&connections[0]?.closed,"default unrestricted topics");const pages=calls.length===2&&calls[0][0]==="filter:blue_verified -filter:replies -filter:retweets"&&calls[0][1]===null&&calls[1][1]==="next";
 await put("topics",[["AI"]]);const all=await wait(()=>links().length===3&&connections[1]?.closed,"topic filter");const topicApplied=calls[2][0].includes('"AI"');
 await put("language","zh");const zh=await wait(()=>links().length===1&&links()[0].endsWith("/101")&&connections[2]?.closed,"Chinese");
 const refresh=[...panel().querySelectorAll("button")].find(b=>b.textContent==="刷新");if(!refresh)throw Error("ready refresh button missing");refresh.click();const fresh=await wait(()=>connections.length===4&&connections[3]?.closed&&links().length===1,"refresh");
 await put("language","en");const en=await wait(()=>links().length===2&&connections[4]?.closed,"English");
 const nativeLink=links().every(url=>new URL(url).origin==="https://x.com"&&new URL(url).pathname.includes("/status/"));
 for(const f of [...identityListeners])f();const switched=!panel();await put("enabled",false);const off=!entry()&&!panel()&&document.getElementById("urt:home:for-you:test").style.display!=="none";
 await destroy();return {gated,defaultOff,noAutoFetch,noTopics,all,pages,topicApplied,zh,fresh,en,nativeLink,switched,off,cleanup:listeners.size===0&&identityListeners.size===0};
 })()`);
 assert.ok(Object.values(facts).every(Boolean),JSON.stringify(facts));
 });
});

test("browser approved HTTP path: bounded pages preserve ready results, denial stops further reads",{timeout:60000},async()=>{
 await withMomentumBrowser("<main><div><header data-page-header><div role='tablist'><button role='tab' data-pinned-timeline='for-you' aria-selected='true'>For you</button><button role='tab' data-pinned-timeline='following' aria-selected='false'>Following</button></div></header><div id='urt:home:for-you:test'>native</div></div></main><script>"+bundle+"</script>",async({evaluate})=>{
 const facts=await evaluate(`(async()=>{
 const values={},listeners=new Set(),identities=new Set(),calls=[];
 const api={storage:{local:{async get(k){return {[k]:values[k]}},async set(v){for(const [k,newValue] of Object.entries(v)){values[k]=newValue;for(const f of [...listeners])f({[k]:{newValue}},"local")}}},onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}}};
 const put=(k,v)=>api.storage.local.set({["xrh.discovery."+k+".v1"]:v});
 const win={document,indexedDB,location:{origin:"https://x.com",href:"https://x.com/home"},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener:window.addEventListener.bind(window),removeEventListener:window.removeEventListener.bind(window)};
 const row=(id,uid)=>({__typename:"Tweet",rest_id:id,legacy:{id_str:id,user_id_str:uid,created_at:new Date(Date.now()-1000).toISOString(),full_text:"fixture",lang:"zh"},core:{user_results:{result:{__typename:"User",rest_id:uid,core:{screen_name:"u"+uid},is_blue_verified:true,relationship_perspectives:{following:false}}}}});
 const body=(t,next)=>({data:{search_by_raw_query:{search_timeline:{timeline:{instructions:[{type:"TimelineAddEntries",entries:[{entryId:"tweet-"+t.rest_id,content:{entryType:"TimelineTimelineItem",itemContent:{itemType:"TimelineTweet",tweet_results:{result:t}}}},{entryId:"cursor-bottom",content:{entryType:"TimelineTimelineCursor",cursorType:"Bottom",value:next}}]}]}}}}});
 const approval={authorized:true,origin:"https://x.com",path:"/i/api/graphql/fixtureRoute/SearchTimeline",minIntervalMs:1800,maxPages:2,verificationProfile:"x-blue-absent-type-v1"};
 // Real browser DOM, Response stream, provider and IndexedDB. The only
 // simulated boundaries are the approved identity, X origin and HTTP response.
 const destroy=await mountAuthorizedWebDiscovery({win,chromeApi:api,approval,identify:async()=>({ownerUserId:"10",accountSessionId:"fixture-account"}),subscribeIdentity:f=>{identities.add(f);return ()=>identities.delete(f)},request:async(url,options)=>{
  const u=new URL(url),q=JSON.parse(u.searchParams.get("variables"));calls.push({origin:u.origin,method:options.method,cursor:q.cursor??null});
  if(calls.length>2)return new Response("denied",{status:403});
  return new Response(JSON.stringify(body(row(String(100+calls.length),String(20+calls.length)),"next-"+calls.length)),{headers:{"content-type":"application/json"}});
 }});
 const entry=()=>document.querySelector(".xrh-discovery-entry-v1"),panel=()=>document.querySelector(".xrh-discovery-panel-v1"),links=()=>[...panel()?.querySelectorAll("a")??[]];
 const wait=async(fn,stage)=>{for(let i=0;i<350;i++){if(fn())return true;await new Promise(r=>setTimeout(r,20));}throw Error("stage="+stage+" calls="+calls.length+" status="+panel()?.querySelector("[role=status]")?.textContent);};
 await put("enabled",true);await wait(entry,"entry");const optIn=calls.length===0;entry().click();
 const budget=await wait(()=>links().length===2&&panel().querySelector("[role=status]")?.dataset.xrhDiscoveryReason==="page_limit","bounded result");
 const exact=calls.length===2&&calls[0].cursor===null&&calls[1].cursor==="next-1"&&calls.every(c=>c.origin==="https://x.com"&&c.method==="GET");
 const validLinks=links().every(a=>new URL(a.href).origin==="https://x.com");
 [...panel().querySelectorAll("button")].find(b=>b.textContent==="刷新").click();
 const denied=await wait(()=>panel()?.querySelector("[role=status]")?.dataset.xrhDiscoveryReason==="forbidden","denial");
 const fallback=links().filter(a=>a.dataset.xrhDiscoveryFallback==="true");
 const cleared=links().length===fallback.length&&fallback.length===1&&new URL(fallback[0].href).pathname==="/search"&&new URL(fallback[0].href).searchParams.get("f")==="live"&&!panel().querySelector("button:not([type])");
 const noRetry=![...panel().querySelectorAll("button")].some(b=>b.textContent==="重新加载");
 [...panel().querySelectorAll("button")].find(b=>b.textContent==="返回原生时间线").click();
 const restored=!panel();entry().click();
 await wait(()=>panel()?.querySelector("[role=status]")?.dataset.xrhDiscoveryReason==="forbidden","denial lockout");
 const stopped=calls.length===3;
 await put("enabled",false);const off=!entry()&&!panel();await destroy();
 return {optIn,budget,exact,validLinks,denied,cleared,noRetry,restored,stopped,off,cleanup:!listeners.size&&!identities.size};
 })()`);
 assert.ok(Object.values(facts).every(Boolean),JSON.stringify(facts));
 });
});

test("entry mounts before storage opens; failed open is visible and retryable; late disposal closes storage",{timeout:60000},async()=>{
 await withMomentumBrowser("<main><header data-page-header><div role='tablist'><button role='tab' data-pinned-timeline='for-you' aria-selected='true'>For you</button><button role='tab' data-pinned-timeline='following'>Following</button></div></header><div id='urt:home:one'>native</div></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const listeners=new Set(),values={"xrh.discovery.enabled.v1":true};let opens=0,closed=0,reads=0,resolveLate;
 const api={storage:{local:{async get(k){return {[k]:values[k]}}},onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}}};
 const win={document,indexedDB,location:{href:"https://x.com/home"},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener:()=>{},removeEventListener:()=>{}};
 const source={accepted:true,identify:async()=>({ownerUserId:"10"}),subscribeIdentity:()=>()=>{},connect:async()=>{reads++;throw Error("source_unavailable")}};
 const repo={close(){closed++}};
 const destroy=await mountDiscoveryRuntime({win,chromeApi:api,source,repositoryFactory:()=>{opens++;if(opens===1)return Promise.reject(Error("storage_unavailable"));return new Promise(r=>resolveLate=r)}});
 const entry=()=>document.querySelector(".xrh-discovery-entry-v1"),panel=()=>document.querySelector(".xrh-discovery-panel-v1");
 const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return true;await new Promise(r=>setTimeout(r,20));}return false;};
 await wait(entry);const before=!!entry()&&opens===0&&reads===0;
 entry().click();const failed=await wait(()=>panel()?.textContent.includes("本地缓存暂时无法打开"));const still=!!entry()&&opens===1&&reads===0;
 [...panel().querySelectorAll("button")].find(b=>b.textContent==="重新加载").click();const retry=await wait(()=>opens===2&&typeof resolveLate==="function");
 await destroy();const gone=!entry()&&!panel()&&listeners.size===0;resolveLate(repo);const late=await wait(()=>closed===1);
 return {before,failed,still,retry,gone,late,noRead:reads===0};
 })()`);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});
