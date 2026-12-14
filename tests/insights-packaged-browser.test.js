import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
test("packaged Staging insights use restricted preferences and one inline badge without Discovery",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/home";
 const html='<main><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a><article data-testid="tweet" style="width:600px"><div data-testid="User-Name" style="display:flex;align-items:center;height:24px;gap:4px"><a href="/alice">@alice</a><button aria-label="Follow @alice">Follow</button><span data-testid="userFollowIndicator">Follows you</span></div><div data-testid="tweetText">native post</div></article></main><script>window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests,call})=>{
  await call("Page.bringToFront");
  const status=()=>evaluateExtension('chrome.tabs.query({}).then(tabs=>Promise.all(tabs.filter(t=>Number.isInteger(t.id)).map(t=>chrome.tabs.sendMessage(t.id,{type:"XRH_INSIGHTS_STATUS_V1"},{frameId:0}).catch(()=>null)))).then(rows=>rows.filter(Boolean).map(r=>r.status))');
  const wait=async expr=>{for(let i=0;i<200;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,25));}throw Error("Fixture state not reached: "+expr+"; states="+JSON.stringify(await status())+"; visibility="+await evaluate("document.visibilityState"));};
  await evaluateExtension('chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"}).then(()=>true)');
  await wait('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label").includes("他关注我")');
  assert.equal(await evaluate('document.querySelectorAll("article .xrh-insight-v1").length'),1);
  assert.ok((await status()).includes("ready"));
  const hover=await evaluate('(()=>{const n=document.querySelector(".xrh-insight-v1");n.dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}));const t=document.querySelector(".xrh-insight-tooltip-v2");const r=t?.getBoundingClientRect();return !!t&&!n.hasAttribute("title")&&t.textContent.includes("对方关注了你，但你没有关注对方")&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()');assert.equal(hover,true);
  await evaluate('document.querySelector(".xrh-insight-v1").dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"}));true');assert.equal(await evaluate('!document.querySelector(".xrh-insight-tooltip-v2")'),true);
  assert.equal(await evaluate('(()=>{const n=document.querySelector(".xrh-insight-v1");return n.scrollWidth<=n.clientWidth+1&&getComputedStyle(n).textOverflow==="clip"})()'),true);
  const set=enabled=>evaluateExtension('chrome.storage.local.set({"xrh.insights.settings.v1":{relationships:'+enabled+',accounts:false,posts:false}}).then(()=>true)');
  await set(false);await wait('!document.querySelector(".xrh-insight-v1")');
  await set(true);await wait('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label").includes("他关注我")');
  assert.equal(await evaluate('!document.querySelector(".xrh-discovery-entry-v1")'),true);
  assert.ok(fixtureRequests.includes(url));assert.ok(!fixtureRequests.some(u=>u.includes("SearchTimeline")));
  // A real CDP click, not a synthetic page event, opens a fixed internal route.
  const target=await evaluate('(()=>{const n=document.querySelector(".xrh-insight-v1 [data-help-topic=incoming]");const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await evaluate('window.nativeClicks=0;document.querySelector("article").addEventListener("click",()=>window.nativeClicks++);document.querySelector(".xrh-insight-v1 [data-help-topic=incoming]").click();true');
  assert.equal(await evaluate("window.nativeClicks"),0);
  assert.ok(!(await call("Target.getTargets")).result.targetInfos.some(t=>t.type==="page"&&t.url.includes("/options/options.html#xrh-insight-help-")),"synthetic click must not open settings");
  await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...target});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...target});
  let help=null;for(let i=0;i<150;i++){const targets=(await call("Target.getTargets")).result.targetInfos;help=targets.find(t=>t.type==="page"&&t.url.endsWith("/options/options.html#xrh-insight-help-incoming"));if(help)break;await new Promise(r=>setTimeout(r,25));}assert.ok(help,"settings help route missing");
  const sid=(await call("Target.attachToTarget",{targetId:help.targetId,flatten:true})).result.sessionId;
  let ready=false;for(let i=0;i<150;i++){const r=await call("Runtime.evaluate",{expression:'document.querySelector("#panel-behavior.active")!==null&&document.querySelector("#xrh-insight-help-incoming[data-help-highlight=true]")?.textContent.includes("他关注我")===true',returnByValue:true},sid);if(r.result.result.value){ready=true;break;}await new Promise(r=>setTimeout(r,25));}assert.ok(ready,"settings did not select and highlight exact legend row");assert.equal(await evaluate("window.nativeClicks"),0);
 },{extensionPath,fixtureUrl:url});
});

test("packaged hybrid insights annotate native timeline without follow buttons, preserve X responses and fence account switches",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/home",apiUrl="https://x.com/i/api/graphql/fixture/HomeTimeline";
 const row=(name)=>'<article data-testid="tweet" id="'+name+'" style="width:600px"><div data-testid="User-Name" style="display:flex;align-items:center;height:24px;gap:4px"><a href="/'+name+'">@'+name+'</a></div><div data-testid="tweetText">native post</div></article>';
 const person={__typename:"User",rest_id:"42",core:{screen_name:"alice",created_at:"Wed Nov 02 00:00:00 +0000 2022"},relationship_counts:{followers:12800,following:320},relationship_perspectives:{following:true,followed_by:true}};
 const networkUser={__typename:"User",rest_id:"43",legacy:{screen_name:"bob",followers_count:6500,friends_count:100,following:false,followed_by:true}};
 const payload={data:{home:{home_timeline_urt:{instructions:[{entries:[{content:{itemContent:{tweet_results:{result:{__typename:"Tweet",rest_id:"456",legacy:{id_str:"456"},core:{user_results:{result:networkUser}}}}}}}]}]}}}};
 const modern='<div role="link" data-href="/carol/status/789"><article id="carol" style="width:600px"><div style="display:flex;align-items:center;height:24px;gap:4px"><a href="/carol">Carol</a><a href="/carol">@carol</a></div><div dir="auto" class="whitespace-pre-wrap">native modern post</div></article></div>';
 const html='<main><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a>'+row("alice")+row("bob")+row("dave")+modern+'</main><script>Object.defineProperty(document.getElementById("alice"),"__reactProps$fixture",{value:{user:'+JSON.stringify(person)+'}});const records=new Map([["user:44",{__typename:"User",core:{__ref:"core:44"},relationship_counts:{__ref:"counts:44"},relationship_perspectives:{__ref:"rel:44"}}],["core:44",{screen_name:"carol"}],["counts:44",{followers:4200,following:200}],["rel:44",{following:true,followed_by:false}]]);const environment={getStore:()=>({getSource:()=>({getRecordIDs:()=>Array.from(records.keys()),get:k=>records.get(k)})})};Object.defineProperty(document.getElementById("carol"),"__reactFiber$fixture",{value:{memoizedState:{memoizedState:{environment,snapshot:{data:{__id:"tweet:789"}}}}}});Object.defineProperty(document.getElementById("dave"),"__reactProps$fixture",{value:{items:[{user:{__typename:"User",rest_id:"45",core:{screen_name:"dave"},relationship_perspectives:{following:false,followed_by:false}}},{user:{__typename:"User",rest_id:"45",core:{screen_name:"dave"},relationship_counts:{followers:0,following:12}}}]}});window.originalHeights=Array.from(document.querySelectorAll("article"),x=>x.getBoundingClientRect().height);window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests,call})=>{
  await call("Page.bringToFront");
  const wait=async expr=>{for(let i=0;i<400;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,25));}throw Error("Hybrid fixture state not reached: "+expr+"; labels="+JSON.stringify(await evaluate('Array.from(document.querySelectorAll(".xrh-insight-v1"),n=>({text:n.textContent,title:n.getAttribute("aria-label")}))')));};
  await evaluateExtension('chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"}).then(()=>true)');
  await wait('document.querySelector("#alice .xrh-insight-v1")?.getAttribute("aria-label").includes("互相关注")');
  assert.equal(await evaluate('document.querySelector("#alice .xrh-insight-v1").textContent.includes("↔")'),true);
  assert.equal(await evaluate('document.querySelector("#alice .xrh-insight-v1").getAttribute("aria-label").includes("12.8K 粉丝")'),true);
  assert.equal(await evaluate('document.querySelector("#alice .xrh-insight-v1").getAttribute("aria-label").includes("粉关比 40:1")'),true);
  await wait('document.querySelector("#bob .xrh-insight-v1")?.textContent==="?"');
  await wait('document.querySelector("#carol .xrh-insight-v1")?.getAttribute("aria-label").includes("我关注他")');
  assert.equal(await evaluate('document.querySelector("#carol .xrh-insight-v1").textContent.includes("→")&&document.querySelector("#carol .xrh-insight-v1").getAttribute("aria-label").includes("4.2K 粉丝")'),true);
  await wait('document.querySelector("#dave .xrh-insight-v1")?.getAttribute("aria-label").includes("双方未关注")');
  assert.equal(await evaluate('document.querySelector("#dave .xrh-insight-v1").textContent.includes("–")&&document.querySelector("#dave .xrh-insight-v1").getAttribute("aria-label").includes("0 粉丝")'),true);
  assert.equal(fixtureRequests.filter(u=>u===apiUrl).length,0);
  const network=await evaluate('fetch('+JSON.stringify(apiUrl)+').then(r=>r.json())');
  assert.deepEqual(network,payload);
  await wait('document.querySelector("#bob .xrh-insight-v1")?.getAttribute("aria-label").includes("他关注我")');
  assert.equal(await evaluate('document.querySelector("#bob .xrh-insight-v1").textContent.includes("←")'),true);
  assert.equal(await evaluate('document.querySelector("#bob .xrh-insight-v1").getAttribute("aria-label").includes("6.5K 粉丝")'),true);
  assert.equal(fixtureRequests.filter(u=>u===apiUrl).length,1);
  assert.equal(await evaluate('Array.from(document.querySelectorAll("article")).every((n,i)=>n.getBoundingClientRect().height<=window.originalHeights[i]+1&&n.querySelectorAll(".xrh-insight-v1").length===1)'),true);
  await evaluate('document.querySelector("[data-testid=AppTabBar_Profile_Link]").href="/other";true');
  await wait('Array.from(document.querySelectorAll("article .xrh-insight-v1")).length===4&&Array.from(document.querySelectorAll("article .xrh-insight-v1")).every(n=>n.textContent==="?")');
  await evaluate('document.querySelector("[data-testid=AppTabBar_Profile_Link]").href="/viewer";true');
  await new Promise(r=>setTimeout(r,5500));
  assert.equal(await evaluate('Array.from(document.querySelectorAll("article .xrh-insight-v1")).length===4&&Array.from(document.querySelectorAll("article .xrh-insight-v1")).every(n=>n.textContent==="?")'),true);
  await evaluateExtension('chrome.storage.local.set({"xrh.insights.settings.v1":{relationships:false,accounts:false,posts:false}}).then(()=>true)');
  await wait('!document.querySelector(".xrh-insight-v1")');
  assert.equal(fixtureRequests.filter(u=>u===apiUrl).length,1);
 },{extensionPath,fixtureUrl:url,fixtureResponses:{[apiUrl]:payload}});
});

test("official Production package defaults to insights and supports exact help navigation and opt-out",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/production",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","production"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://app.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/home",html='<main><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a><article data-testid="tweet" style="width:600px"><div data-testid="User-Name" style="display:flex;align-items:center;height:24px;gap:4px"><a href="/alice">@alice</a><button aria-label="Follow @alice">Follow</button><span data-testid="userFollowIndicator">Follows you</span></div><div data-testid="tweetText">native post</div></article></main><script>window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,call,fixtureRequests})=>{
  await call("Page.bringToFront");
  const wait=async check=>{for(let i=0;i<200;i++){if(await check())return;await new Promise(r=>setTimeout(r,25));}throw Error("Production insight fixture did not reach expected state");};
  assert.equal(await evaluateExtension("chrome.runtime.id"),"fgfjajofkapebgphfidblngcjomkbdaj");
  await wait(()=>evaluate('document.querySelector(".xrh-insight-v1 [data-help-topic=incoming]")!==null'));
  const target=await evaluate('(()=>{const r=document.querySelector(".xrh-insight-v1 [data-help-topic=incoming]").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...target});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...target});
  let help;await wait(async()=>{help=(await call("Target.getTargets")).result.targetInfos.find(t=>t.type==="page"&&t.url==="chrome-extension://fgfjajofkapebgphfidblngcjomkbdaj/options/options.html#xrh-insight-help-incoming");return !!help;});
  const sid=(await call("Target.attachToTarget",{targetId:help.targetId,flatten:true})).result.sessionId;
  await wait(async()=>{const r=await call("Runtime.evaluate",{expression:'document.querySelector("#panel-behavior.active")!==null&&document.querySelector("#xrh-insight-help-incoming[data-help-highlight=true]")!==null',returnByValue:true},sid);return r.result.result.value===true;});
  await evaluateExtension('chrome.storage.local.set({"xrh.insights.settings.v1":{relationships:false,accounts:false,posts:false}}).then(()=>true)');
  await wait(()=>evaluate('!document.querySelector(".xrh-insight-v1")'));
  assert.ok(!fixtureRequests.some(u=>u.includes("/i/api/graphql/")));
 },{extensionPath,fixtureUrl:url});
});

// Modern-only evidence with no legacy testid/time and a normalized Tweet record.
test("packaged modern insights read owned metrics and pause Relay work during compose",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const id=String((BigInt(Date.now()-10*60000)-1288834974657n)<<22n),url="https://x.com/home";
 const records=[["user:44",{__typename:"User",core:{__ref:"core:44"},relationship_counts:{__ref:"counts:44"},relationship_perspectives:{__ref:"rel:44"}}],["core:44",{screen_name:"carol"}],["counts:44",{followers:4200,following:200}],["rel:44",{following:true,followed_by:false}]];
 const html='<nav><a aria-label="Profile" href="/viewer">Profile</a></nav><main><div role="link" data-href="/carol/status/'+id+'"><article style="width:700px"><div style="display:flex;align-items:center;height:24px;gap:4px"><a href="/carol">Carol</a><a href="/carol">@carol</a></div><div dir="auto" class="whitespace-pre-wrap">native modern post</div><div role="group"><button data-engagement-action="reply" aria-label="8 replies">8</button><button data-engagement-action="like" aria-label="100 likes">100</button><button data-engagement-action="retweet" aria-label="10 reposts">10</button><button data-engagement-action="bookmark" aria-label="2 bookmarks">2</button><div data-engagement-action="generic"><button aria-label="20000 views">20000</button></div></div></article></div></main><script>window.relayScans=0;const records=window.fixtureRecords=new Map('+JSON.stringify(records)+');const environment={getStore:()=>({getSource:()=>({getRecordIDs:()=>{window.relayScans++;return Array.from(records.keys())},get:k=>records.get(k)})})};Object.defineProperty(document.querySelector("article"),"__reactFiber$fixture",{value:{memoizedState:{memoizedState:{environment,snapshot:{data:{__id:"tweet"}}}}}});window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests,call})=>{
  await call("Page.bringToFront");
  const wait=async expr=>{for(let i=0;i<300;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,25));}throw Error("Modern insights not ready: "+expr+" "+await evaluate('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label")'));};
  await evaluateExtension('chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"}).then(()=>true)');
  await wait('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label").includes("4.2K 粉丝")');
  await wait('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label").includes("浏览/回复 2500")');
  assert.equal(await evaluate('document.querySelector(".xrh-insight-v1").textContent.includes("⚡")'),true);
  assert.equal(await evaluate('document.querySelector(".xrh-insight-v1").getAttribute("aria-label").includes("可见互动率 0.6%")'),true);
  // Replace DOM evidence with different linked Tweet counts. The changed
  // ratio proves that neither cached DOM metrics nor stale UI can pass.
  await evaluate('(()=>{fixtureRecords.set("tweet:'+id+'",{__typename:"Tweet",rest_id:"'+id+'",counts:{__ref:"metrics"},views:{__ref:"views"}});fixtureRecords.set("metrics",{reply_count:8,favorite_count:100,retweet_count:10,bookmark_count:2});fixtureRecords.set("views",{count:24000});document.querySelector("[role=group]").remove();return true})()');
  await wait('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label").includes("浏览/回复 3000")');
  await evaluate('history.pushState({},"","/compose/post?in_reply_to='+id+'");window.dispatchEvent(new PopStateEvent("popstate"));window.beforeScans=window.relayScans;true');
  await new Promise(r=>setTimeout(r,5300));
  assert.equal(await evaluate('window.relayScans===window.beforeScans'),true,"no Relay enumeration during composer");
  await evaluate('history.pushState({},"","/home");window.dispatchEvent(new PopStateEvent("popstate"));true');
  await wait('window.relayScans>window.beforeScans');
  assert.ok(!fixtureRequests.some(u=>u.includes("/graphql/")),"insights must not issue requests");
 },{extensionPath,fixtureUrl:url});
});

test("packaged modern insights cold reload finds late root Relay provider and directly reads canonical posts",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const id=String((BigInt(Date.now()-2*60000)-1288834974657n)<<22n),url="https://x.com/home";
 const data=[[Buffer.from("Tweet:"+id).toString("base64"),{__typename:"Tweet",rest_id:id,core:{__ref:"tc"},counts:{__ref:"metrics"},views:{__ref:"views"}}],["tc",{user_results:{__ref:"ur"}}],["ur",{result:{__ref:"user"}}],["user",{__typename:"User",rest_id:"42",core:{__ref:"uc"},relationship_counts:{__ref:"counts"},relationship_perspectives:{__ref:"rel"}}],["uc",{screen_name:"carol"}],["counts",{followers:4200,following:200}],["rel",{following:true,followed_by:false}],["metrics",{reply_count:8,favorite_count:3,retweet_count:0,bookmark_count:0}],["views",{count:43}]];
 const html='<nav><a aria-label="Profile" href="/viewer">Profile</a></nav><main><div role="link" data-href="/carol/status/'+id+'"><article style="width:700px"><div style="display:flex;align-items:center;height:24px;gap:4px"><a href="/carol">Carol</a><a href="/carol">@carol</a></div><div dir="auto" class="whitespace-pre-wrap">native modern post</div><div role="group"><button data-engagement-action="reply" aria-label="8 replies">8</button><div data-engagement-action="generic"><button aria-label="43 views">43</button></div></div></article></div></main><script>window.relayScans=0;window.directReads=0;window.installProvider=()=>{const records=new Map('+JSON.stringify(data)+');const src={getRecordIDs:()=>{window.relayScans++;return Array.from(records.keys())},get:k=>{window.directReads++;return records.get(k)}};const router={options:{context:{viewerScreenName:"viewer",relayEnvironment:{getStore:()=>({getSource:()=>src})}}}};const provider={memoizedProps:{router}},root={child:provider};const host={stateNode:{current:root}};Object.defineProperty(document.querySelector("main"),"__reactFiber$root",{value:host,configurable:true});window.providerInstalled=true;};window.momentumReady=true;</script>';
 await withMomentumBrowser(html,async({evaluate,evaluateExtension,fixtureRequests,call})=>{
  await call("Page.bringToFront");
  const wait=async expr=>{for(let i=0;i<400;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,25));}throw Error("Cold reload state not reached: "+expr+" "+await evaluate('document.querySelector(".xrh-insight-v1")?.getAttribute("aria-label")'));};
  await evaluateExtension('chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"}).then(()=>true)');
  const badge='document.querySelector(".xrh-insight-v1")';
  for(let pass=0;pass<2;pass++){
   if(pass){await call("Page.reload",{ignoreCache:true});await wait('window.momentumReady&&!window.providerInstalled');}
   await wait(badge+'?.textContent.includes("?")');
   assert.equal(await evaluate('window.directReads'),0);
   await evaluate('installProvider();true');
   await wait(badge+'?.getAttribute("aria-label").includes("4.2K 粉丝")');
   assert.equal(await evaluate(badge+'.getAttribute("aria-label").includes("我关注他")'),true);
   assert.equal(await evaluate(badge+'.getAttribute("aria-label").includes("浏览/回复 5")'),true);
   assert.match(await evaluate(badge+'.textContent'),/\/m/);
   assert.equal(await evaluate('window.relayScans'),0,"canonical source must avoid enumeration");
   assert.ok(await evaluate('window.directReads>0'));
  }
  await evaluate('document.querySelector("nav a").href="/other";true');
  await wait(badge+'?.textContent.includes("?")');
  assert.equal(await evaluate(badge+'.getAttribute("aria-label").includes("4.2K 粉丝")'),false);
  assert.ok(!fixtureRequests.some(u=>u.includes("/graphql/")),"no new network requests");
 },{extensionPath,fixtureUrl:url});
});

// Actual packaged extension on a synthetic own profile; no X network access.
test("packaged own profile original insight: explicit root evidence, quote/reply exclusion and viewer fence",{timeout:90000},async()=>{
 const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
 const url="https://x.com/viewer",created=new Date(Date.now()-10*60000).toISOString();
 const make=(id,kind,context="",views=12400)=>{
  const legacy={id_str:id,conversation_id_str:kind==="reply"?"999":id,is_quote_status:kind==="quote",favorite_count:220,reply_count:36,retweet_count:18,bookmark_count:26,created_at:created};
  if(kind==="unknown")delete legacy.is_quote_status;
  const record={__typename:"Tweet",rest_id:id,legacy,views:{count:String(views)}};
  return '<article data-testid="tweet" id="p'+id+'" style="width:650px">'+context+'<div data-testid="User-Name" style="display:flex;align-items:center;gap:4px;height:24px"><a href="/viewer">Viewer</a><a href="/viewer/status/'+id+'"><time datetime="'+created+'">10m</time></a></div><div data-testid="tweetText">native own post</div><div role="group"><button data-testid="reply" aria-label="36 replies"></button><button data-testid="like" aria-label="220 likes"></button><button data-testid="retweet" aria-label="18 reposts"></button><button data-testid="bookmark" aria-label="26 bookmarks"></button><a href="/viewer/status/'+id+'/analytics" aria-label="'+views+' views">'+views+'</a></div></article><script>Object.defineProperty(document.getElementById("p'+id+'"),"__reactProps$fixture",{value:{tweet:'+JSON.stringify(record)+'}})</script>';
 };
 const html='<main><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a><div data-testid="primaryColumn"><a href="/viewer/followers/" aria-label="Followers">2000 Followers</a>'+make("101","original")+make("102","quote")+make("103","reply")+make("104","unknown")+make("105","original",'<div data-testid="socialContext">You reposted</div>')+Array.from({length:5},(_,i)=>make(String(106+i),"original","",3875)).join("")+'</div></main><script>window.momentumReady=true</script>';
 await withMomentumBrowser(html,async({evaluate,call,fixtureRequests,evaluateExtension})=>{
  await call("Page.bringToFront");
  const wait=async expr=>{for(let i=0;i<400;i++){if(await evaluate(expr))return;await new Promise(r=>setTimeout(r,25));}throw Error("Original profile fixture timeout: "+expr+"; "+JSON.stringify(await evaluate('Array.from(document.querySelectorAll(".xrh-insight-v1"),n=>n.getAttribute("aria-label"))')));};
  const panel='document.querySelector("#p101 .xrh-original-panel-v1")',shadow=panel+'.shadowRoot';
  await wait(panel+'?.getAttribute("aria-label").includes("相对原创表现 3.2×")');
  assert.ok(await evaluate(panel+'.getAttribute("aria-label").includes("可见互动率 2.42%")'));
  assert.ok(await evaluate(panel+'.getAttribute("aria-label").includes("传播倍数 6.20×")'));
  assert.equal(await evaluate(shadow+'.querySelector("details").open'),false);
  assert.equal(await evaluate(shadow+'.querySelector(".body").children.length'),0);
  const click=async()=>{const point=await evaluate('(()=>{const n='+shadow+'.querySelector("summary");n.scrollIntoView({block:"center"});const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...point});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...point});};
  await evaluate('window.postClicks=0;document.querySelector("#p101").addEventListener("click",()=>window.postClicks++);true');
  await click();await wait(shadow+'.querySelector("details").open&&'+shadow+'.querySelector(".body").textContent.includes("查看完整分析")');
  assert.equal(await evaluate('window.postClicks'),0);
  assert.equal(await evaluate(shadow+'.querySelectorAll(".tile").length'),4);
  assert.ok(await evaluate('Array.from('+shadow+'.querySelectorAll(".tile"),n=>n.textContent).every(t=>!t.includes("—")&&!t.includes("近期观察流速"))'));
  assert.equal(await evaluate(shadow+'.querySelectorAll(".barrow").length'),0);
  for(let i=0;i<150;i++){if(await evaluateExtension('chrome.storage.local.get("xrh.creator.history.revision.v2").then(v=>Boolean(v["xrh.creator.history.revision.v2"]))'))break;if(i===149)throw Error("Default IndexedDB history did not record own post");await new Promise(r=>setTimeout(r,30));}
  assert.ok(await evaluateExtension('(async()=>{const {default:Dexie}=await import(chrome.runtime.getURL("staging/insights/vendor/dexie.mjs"));const db=new Dexie("xrh-creator-history-v2");try{await db.open();const posts=await db.table("posts").toArray(),points=await db.table("points").toArray();return posts.some(r=>r.owner==="viewer"&&r.id==="101")&&posts.every(r=>r.owner==="viewer")&&points.every(p=>!Object.hasOwn(p.point,"text")&&!Object.hasOwn(p.point,"kind"))&&!Object.hasOwn(await chrome.storage.local.get("xrh.creator.history.v1"),"xrh.creator.history.v1");}finally{db.close();}})()'));
  const morePoint=await evaluate('(()=>{const n='+shadow+'.querySelector(".more");n.scrollIntoView({block:"center"});const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...morePoint});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...morePoint});
  let target;for(let i=0;i<100;i++){const found=(await call("Target.getTargets",{},null)).result.targetInfos.find(t=>t.type==="page"&&t.url.includes("/staging/insights/analytics.html#"));if(found){target=found;break;}await new Promise(r=>setTimeout(r,50));}assert.ok(target,"trusted full analysis click opens extension page");
  const analyticsSession=(await call("Target.attachToTarget",{targetId:target.targetId,flatten:true},null)).result.sessionId;
  let detailed=false;for(let i=0;i<100;i++){const result=await call("Runtime.evaluate",{expression:'document.getElementById("content")?.textContent.includes("12,400")&&document.getElementById("content")?.textContent.includes("每千浏览效率")',returnByValue:true},analyticsSession);if(result.result.result.value){detailed=true;break;}await new Promise(r=>setTimeout(r,30));}assert.ok(detailed,"detail page shows native public counts");
  await call("Runtime.evaluate",{expression:'document.getElementById("account-tab").click()',returnByValue:true},analyticsSession);
  const overview=await call("Runtime.evaluate",{expression:'document.getElementById("content").textContent.includes("本人主页已观察帖排行")',returnByValue:true},analyticsSession);assert.equal(overview.result.result.value,true);
  await call("Target.closeTarget",{targetId:target.targetId},null);await call("Page.bringToFront");
  assert.ok(await evaluate('(()=>{const p='+panel+',a=document.querySelector("#p101"),r=p.getBoundingClientRect();return p.previousElementSibling.getAttribute("role")==="group"&&r.left>=a.getBoundingClientRect().left-1&&r.right<=a.getBoundingClientRect().right+1})()'));
  await evaluate('document.querySelector("#p101 [data-testid=like]").setAttribute("aria-label","240 likes");true');
  await wait(shadow+'.querySelector(".body").textContent.includes("2.58%")');
  assert.equal(await evaluate(shadow+'.querySelector("details").open'),true);
  await click();await wait('!'+shadow+'.querySelector("details").open&&'+shadow+'.querySelector(".body").children.length===0');
  await wait('document.querySelector("#p104 .xrh-original-panel-v1")?.getAttribute("aria-label").includes("类型待核实")');
  for(const id of ["102","103","105"])assert.equal(await evaluate('Boolean(document.querySelector("#p'+id+' .xrh-original-panel-v1"))'),false);
  assert.ok(await evaluate('Array.from(document.querySelectorAll("article")).every(n=>n.querySelectorAll(".xrh-insight-v1,.xrh-original-panel-v1").length<=1)'));
  assert.ok(!fixtureRequests.some(u=>u.includes("/i/api/graphql/")));
  // Real-device sparse-count regression: modern group summary, small post,
  // top-level type evidence, and own follower count from loaded local data.
  const modernId=String((BigInt(Date.now()-600000)-1288834974657n)<<22n);
  const modern='<div role="link" data-href="/viewer/status/'+modernId+'"><article id="modern-own" style="width:650px"><div style="display:flex;align-items:center;height:24px;gap:4px"><a href="/viewer">Viewer</a><a href="/viewer">@viewer</a></div><div dir="auto" class="whitespace-pre-wrap">native modern own post</div><div role="group" aria-label="1 reply, 0 reposts, 2 likes, 0 bookmarks, 28 views"><button data-engagement-action="reply" aria-label="Reply"></button><div data-engagement-action="like"><button aria-label="Like">2</button></div><button data-engagement-action="retweet" aria-label="Repost"></button><button data-engagement-action="bookmark" aria-label="Bookmark"></button><div data-engagement-action="generic"><button aria-label="Views">28</button></div></div></article></div>';
  const record={__typename:"Tweet",rest_id:modernId,conversation_id_str:modernId,is_quote_status:false,core:{user_results:{result:{__typename:"User",rest_id:"42",core:{screen_name:"viewer"},relationship_counts:{followers:2000,following:100}}}}};
  await evaluate('(()=>{document.querySelector("[data-testid=primaryColumn] > a").remove();document.querySelector("[data-testid=primaryColumn]").insertAdjacentHTML("beforeend",'+JSON.stringify(modern)+');Object.defineProperty(document.querySelector("#modern-own"),"__reactProps$fixture",{value:{tweet:'+JSON.stringify(record)+'}});return true;})()');
  const modernPanel='document.querySelector("#modern-own .xrh-original-panel-v1")';
  await wait(modernPanel+'?.getAttribute("aria-label").includes("原创透视")&&'+modernPanel+'.getAttribute("aria-label").includes("可见互动率 10.71%")&&'+modernPanel+'.getAttribute("aria-label").includes("传播倍数 0.01×")');
  await evaluate('document.querySelector("#modern-own [role=group]").setAttribute("aria-label","1 reply, 0 reposts, 2 likes, 28 views");true');
  await wait(modernPanel+'?.getAttribute("aria-label").includes("已知互动率（3/4项） 10.71%")');
  // Real-user report: no native counter can be read, but the already-loaded
  // public snapshot is visible. The detail must still open without storing it.
  const sparseId=String((BigInt(Date.now()-1200000)-1288834974657n)<<22n);
  const sparse='<div role="link" data-href="/viewer/status/'+sparseId+'"><article id="sparse-own" style="width:650px"><div style="display:flex;align-items:center;height:24px;gap:4px"><a href="/viewer">Viewer</a><a href="/viewer">@viewer</a></div><div dir="auto" class="whitespace-pre-wrap">native sparse own post</div><div role="group"><button data-engagement-action="reply" aria-label="Reply"></button><button data-engagement-action="like" aria-label="Like"></button><button data-engagement-action="retweet" aria-label="Repost"></button></div></article></div>';
  const sparseRecord={__typename:"Tweet",rest_id:sparseId,legacy:{id_str:sparseId,conversation_id_str:sparseId,favorite_count:5,reply_count:1,retweet_count:0,created_at:created},views:{count:"75"},core:{user_results:{result:{__typename:"User",rest_id:"42",core:{screen_name:"viewer"},relationship_counts:{followers:2000,following:100}}}}};
  await evaluate('(()=>{document.querySelector("[data-testid=primaryColumn]").insertAdjacentHTML("beforeend",'+JSON.stringify(sparse)+');Object.defineProperty(document.querySelector("#sparse-own"),"__reactProps$fixture",{value:{tweet:'+JSON.stringify(sparseRecord)+'}});return true;})()');
  const sparsePanel='document.querySelector("#sparse-own .xrh-original-panel-v1")',sparseShadow=sparsePanel+'.shadowRoot';
  await wait(sparsePanel+'?.getAttribute("aria-label").includes("已知互动率（3/4项） 8.00%")');
  const clickSparse=async selector=>{const point=await evaluate('(()=>{const n='+sparseShadow+'.querySelector('+JSON.stringify(selector)+');n.scrollIntoView({block:"center"});const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...point});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...point});};
  await clickSparse("summary");await wait(sparseShadow+'.querySelector("details").open&&'+sparseShadow+'.querySelectorAll(".tile").length===3');
  assert.ok(await evaluate('Array.from('+sparseShadow+'.querySelectorAll(".tile"),n=>n.textContent).every(t=>!t.includes("—")&&!t.includes("相对原创表现")&&!t.includes("近期观察流速"))'));
  await clickSparse(".more");
  let sparseTarget;for(let i=0;i<100;i++){const found=(await call("Target.getTargets",{},null)).result.targetInfos.find(t=>t.type==="page"&&t.url.includes("/staging/insights/analytics.html#"));if(found){sparseTarget=found;break;}await new Promise(r=>setTimeout(r,50));}assert.ok(sparseTarget,"preview-only detail opens");
  const sparseSession=(await call("Target.attachToTarget",{targetId:sparseTarget.targetId,flatten:true},null)).result.sessionId;
  let sparseDetails=false;for(let i=0;i<100;i++){const result=await call("Runtime.evaluate",{expression:'(()=>{const n=document.getElementById("content");return n?.textContent.includes("75")&&n.textContent.includes("8.00%")&&n.textContent.includes("转发0")&&!n.textContent.includes("峰值观察流速")&&!n.textContent.includes("同龄本人帖排名")&&!n.textContent.includes("真实浏览增长曲线")&&!n.textContent.includes("收藏")})()',returnByValue:true},sparseSession);if(result.result.result.value){sparseDetails=true;break;}await new Promise(r=>setTimeout(r,30));}assert.ok(sparseDetails,"known preview and explicit zero render, unknown metrics hidden");
  assert.ok(await evaluateExtension('(async()=>{const {default:Dexie}=await import(chrome.runtime.getURL("staging/insights/vendor/dexie.mjs"));const db=new Dexie("xrh-creator-history-v2");try{await db.open();return !(await db.table("posts").get(["viewer",'+JSON.stringify(sparseId)+']));}finally{db.close();}})()'));
  await call("Target.closeTarget",{targetId:sparseTarget.targetId},null);await call("Page.bringToFront");
  assert.ok(!fixtureRequests.some(u=>u.includes("/i/api/graphql/")));
  await evaluate('document.querySelector("[data-testid=AppTabBar_Profile_Link]").href="/other";true');
  await wait('!document.querySelector(".xrh-original-panel-v1")&&!Array.from(document.querySelectorAll(".xrh-insight-v1")).some(n=>n.getAttribute("aria-label").includes("原创透视")||n.getAttribute("aria-label").includes("本人帖·类型待核实"))');
 },{extensionPath,fixtureUrl:url});
});
