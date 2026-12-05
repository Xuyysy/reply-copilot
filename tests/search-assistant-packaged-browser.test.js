import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {existsSync,readFileSync} from "node:fs";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
import {PRESETS,searchUrl} from "../staging/search-assistant/core.js";
const root=fileURLToPath(new URL("../",import.meta.url));
const build=channel=>execFileSync(process.execPath,["scripts/build.js",channel],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:channel==="staging"?"https://staging.x-reply-helper.top":"https://app.x-reply-helper.top",REPLY_COPILOT_API_URL:channel==="staging"?"https://api-staging.x-reply-helper.top":"https://api.x-reply-helper.top"},stdio:"pipe"});
const fixture=(body="")=>'<html lang="en"><body style="margin:0;background:white"><main><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a><div style="display:flex"><div data-testid="primaryColumn" style="width:400px">'+body+'</div><div data-testid="sidebarColumn" style="width:340px;flex:none"><div role="search"><input data-testid="SearchBox_Search_Input" style="width:300px;height:32px" placeholder="搜索"></div></div></div></main><script>window.momentumReady=true</script></body></html>';
const badge='<svg data-testid="icon-verified" style="color:rgb(29,155,240);fill:currentColor" width="14" height="14" viewBox="0 0 14 14"><path d="M0 0h14v14H0z"/></svg>';
function row(name,id,control="",mark=badge){return '<article data-testid="tweet" id="'+name+'" style="width:390px"><div data-testid="User-Name" style="display:flex;align-items:center;gap:4px;height:24px"><a href="/'+name+'">@'+name+'</a>'+mark+control+'<a href="/'+name+'/status/'+id+'"><time datetime="2026-12-04T00:00:00Z">time</time></a></div><div data-testid="tweetText">native post</div></article>';}
const follow=n=>'<button aria-label="Follow @'+n+'">Follow</button>';
const following=n=>'<button aria-label="Following @'+n+'">Following</button>';
test("packaged search assistant: trusted one-click native query, confirmed blue authors, unknown and account isolation",{timeout:90000},async()=>{
 build("staging");
 const extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
 const home="https://x.com/home",search=searchUrl(PRESETS[0].filters);
 const page=fixture(row("alice","123",follow("alice"))+row("bob","124",following("bob"))+row("carol","125")+row("dave","126",follow("dave"),'<svg data-testid="icon-verified" aria-label="Government account"></svg>'));
 await withMomentumBrowser(fixture(),async({evaluate,evaluateExtension,call,fixtureRequests})=>{
  await call("Page.bringToFront");await call("DOM.enable");
  const attr=(n,k,v)=>{const a=n.attributes??[];for(let i=0;i<a.length;i+=2)if(a[i]===k&&a[i+1]===v)return true;return false;};
  async function node(key,value){
   const {result:{root}}=await call("DOM.getDocument",{depth:-1,pierce:true});const stack=[root];
   while(stack.length){const n=stack.pop();if(attr(n,key,value))return n;stack.push(...(n.children??[]),...(n.shadowRoots??[]));}return null;
  }
  const wait=async(fn,label)=>{for(let i=0;i<240;i++){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,40));}throw Error("Search fixture timeout: "+label);};
  // Resolve again immediately before each physical click (Playwright locator
  // principle). Retry only pre-dispatch stale-node failures, never a click.
  async function click(key,value,expanded){
   const target=await wait(async()=>{
    const n=await node(key,value);if(!n||attr(n,"disabled","")||(expanded!==undefined&&!attr(n,"aria-expanded",String(expanded))))return null;
    try{
     const r=await call("DOM.getBoxModel",{backendNodeId:n.backendNodeId});const q=r.result.model.content;
     const x=(q[0]+q[2]+q[4]+q[6])/4,y=(q[1]+q[3]+q[5]+q[7])/4;
     if(!Number.isFinite(x)||!Number.isFinite(y))throw Error("Invalid click coordinates");
     const current=await node(key,value);if(!current||current.backendNodeId!==n.backendNodeId||attr(current,"disabled",""))return null;
     return {x,y};
    }catch(e){if(/Could not find node with given id|No node with given id|Could not compute box model/i.test(String(e)))return null;throw e;}
   },"click target "+key+"="+value);
   await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...target});
   await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...target});
  }
  await wait(()=>node("data-xrh-preset","new-blue"),"wide preset");
  assert.equal(await evaluate('document.querySelectorAll("[data-xrh-search-assistant]").length'),1);
  assert.equal(await evaluate('document.querySelector("[data-xrh-search-assistant]").dataset.xrhLayout'),"wide");
  assert.ok(attr(await node("data-xrh-preset","new-blue"),"aria-label","发现新蓝 V"),"Chinese default independent of X language");
  const h=await call("DOM.getBoxModel",{backendNodeId:(await node("data-xrh-panel","1")).backendNodeId});assert.ok(h.result.model.height<=430,"compact panel");
  await click("data-xrh-customize","hot-original");
  await wait(()=>node("data-xrh-action","back"),"editor top back");
  await click("data-xrh-action","back");
  await wait(()=>node("data-xrh-preset","new-blue"),"back to preset list");
  await click("data-xrh-preset","new-blue");
  await wait(()=>evaluate("location.href==="+JSON.stringify(search)+"&&document.readyState==='complete'"),"native query navigation");
  await wait(()=>node("data-xrh-result","alice"),"explicit blue, not-following");
  assert.equal(await node("data-xrh-result","bob"),null);assert.equal(await node("data-xrh-result","carol"),null);assert.equal(await node("data-xrh-result","dave"),null);
  assert.equal(await evaluate('document.querySelectorAll("article").length'),4);
  await wait(()=>node("data-xrh-result-counts","1:1:2:4"),"recognized author counts");
  await evaluate('document.querySelector("#dave [data-testid=tweetText]").textContent="总统大选结果与竞选集会";true');
  await wait(()=>evaluate('document.querySelector("#dave").getAttribute("data-xrh-search-hidden")==="political"'),"political article hidden");
  await evaluate('document.querySelector("#dave [data-testid=tweetText]").textContent="X 创作者收益政策更新";true');
  await wait(()=>evaluate('!document.querySelector("#dave").hasAttribute("data-xrh-search-hidden")'),"creator policy content preserved");
  await wait(()=>evaluate('document.querySelector("#bob").getAttribute("data-xrh-search-hidden")==="followed"&&getComputedStyle(document.querySelector("#bob")).display==="none"'),"known followed author actually hidden");
  assert.equal(await evaluate('document.querySelector("#dave").hasAttribute("data-xrh-search-hidden")'),false,"nonadult government account not hidden by adult filter");
  await evaluate('(()=>{const n=document.createElement("div");n.dataset.testid="sensitiveMediaWarning";n.textContent="This media may contain sensitive material";n.id="fixture-warning";document.querySelector("#dave").append(n);return true})()');
  await wait(()=>evaluate('document.querySelector("#dave").getAttribute("data-xrh-search-hidden")==="sensitive"&&getComputedStyle(document.querySelector("#dave")).display==="none"'),"native sensitive warning hidden");
  await evaluate('document.querySelector("#fixture-warning").remove();true');
  await wait(()=>evaluate('!document.querySelector("#dave").hasAttribute("data-xrh-search-hidden")'),"safe restoration on recycled content");
  await wait(()=>node("data-xrh-candidate","carol"),"unknown relationship candidate");
  assert.equal(await node("data-xrh-candidate","bob"),null);assert.equal(await node("data-xrh-candidate","dave"),null);
  // Model an already-open native author hover card, not an automated visit.
  await evaluate('(()=>{const card=document.createElement("div");card.id="fixture-hover";card.dataset.testid="HoverCard";const name=document.createElement("div");name.dataset.testid="User-Name";const a=document.createElement("a");a.href="/carol";a.textContent="@carol";name.append(a);const b=document.createElement("button");b.setAttribute("aria-label","Follow @carol");b.textContent="Follow";card.append(name,b);document.body.append(card);return true})()');
  await wait(()=>node("data-xrh-result","carol"),"current native author card provides evidence");
  assert.equal(await node("data-xrh-candidate","carol"),null);
  await evaluate('document.querySelector("#fixture-hover").remove();true');
  await wait(()=>node("data-xrh-candidate","carol"),"closed author card returns to candidate");
  assert.equal(await node("data-xrh-result","carol"),null);
  // Add contradictory native evidence for Alice. Search must not reuse the
  // previous cached false relationship to classify her as confirmed.
  await evaluate('(()=>{const b=document.createElement("button");b.setAttribute("aria-label","Following @alice");b.textContent="Following";b.id="conflicting-control";document.querySelector("#alice [data-testid=User-Name]").append(b);return true})()');
  await wait(()=>node("data-xrh-result-counts","0:2:2:4"),"conflicting relation unknown");
  assert.equal(await node("data-xrh-result","alice"),null);
  await evaluate('document.querySelector("#conflicting-control").remove();true');
  await wait(()=>node("data-xrh-result","alice"),"current unambiguous evidence restored");
  await evaluate('document.querySelector("#alice button").remove();true');
  await wait(()=>node("data-xrh-result-counts","0:2:2:4"),"missing relationship no stale confirmation");
  await evaluate('(()=>{const b=document.createElement("button");b.setAttribute("aria-label","Follow @alice");b.textContent="Follow";document.querySelector("#alice [data-testid=User-Name]").append(b);return true})()');
  await wait(()=>node("data-xrh-result","alice"),"restored native control");
  assert.equal(await evaluate('document.querySelectorAll("article").length'),4);
  // User can collapse active discovery and reopen it without losing results.
  await click("data-xrh-action","collapse",true);
  await wait(async()=>{const n=await node("data-xrh-action","collapse");return n&&attr(n,"aria-expanded","false")&&!attr(n,"disabled","")&&!(await node("data-xrh-result","alice"));},"active panel collapsed");
  await wait(()=>evaluateExtension('chrome.storage.local.get("xrh.search-assistant.v1").then(v=>v["xrh.search-assistant.v1"]?.collapsed===true)'),"collapsed preference committed");
  await click("data-xrh-action","collapse",false);
  await wait(()=>node("data-xrh-result","alice"),"active panel reopened");
  await wait(()=>evaluateExtension('chrome.storage.local.get("xrh.search-assistant.v1").then(v=>v["xrh.search-assistant.v1"]?.collapsed===false)'),"expanded preference committed");
  assert.ok(fixtureRequests.includes(search));
  assert.ok(!fixtureRequests.some(x=>x.includes("/i/api/graphql/")));
  // Follow transition: the author leaves the confirmed result list without a request.
  await evaluate('document.querySelector("#alice button").setAttribute("aria-label","Following @alice");document.querySelector("#alice button").textContent="Following";true');
  await wait(async()=>!(await node("data-xrh-result","alice")),"follow transition");
  // Reproduce a wide but clipped fixed sidebar, then force narrow width.
  await evaluate('(()=>{const s=document.querySelector("[data-testid=sidebarColumn]");const w=document.createElement("div");w.style.cssText="position:fixed;top:-150px;width:340px;left:400px;";const old=s.querySelector("[role=search]");old.replaceWith(w);w.append(old);return true})()');
  await wait(()=>node("data-xrh-action","trigger"),"unsafe sticky ancestor fallback");
  const tr=await call("DOM.getBoxModel",{backendNodeId:(await node("data-xrh-action","trigger")).backendNodeId});const viewport=await evaluate("({w:innerWidth,h:innerHeight})");assert.ok(tr.result.model.border.every((v,i)=>v>=0&&(i%2===0?v<=viewport.w:v<=viewport.h)),"viewport-safe trigger");
  assert.equal(await evaluate('document.querySelector("[data-xrh-search-assistant]").parentElement===document.body'),true);
  await evaluate('(()=>{const s=document.querySelector("[data-testid=sidebarColumn]");s.style.width="250px";const old=s.querySelector("[role=search]");old.replaceWith(old.cloneNode(true));return true})()');
  await wait(()=>node("data-xrh-action","trigger"),"narrow trigger");
  assert.equal(await evaluate('document.querySelectorAll("[data-xrh-search-assistant]").length'),1);
  assert.equal(await evaluate('document.querySelector("[data-xrh-search-assistant]").dataset.xrhLayout'),"narrow");
  // Account switch and session state invalidation.
  await evaluate('document.querySelector("[data-testid=AppTabBar_Profile_Link]").href="/other";true');
  await wait(async()=>{const n=await node("data-xrh-confirmed","1");return !n||attr(n,"hidden","");},"viewer fence");
  await wait(async()=>(await evaluateExtension('chrome.storage.session.get(null).then(v=>Object.keys(v).filter(k=>k.startsWith("xrh.search.active.v1.")))')).length===0,"session cleared");
  await wait(()=>evaluate('!document.querySelector("#bob").hasAttribute("data-xrh-search-hidden")'),"followed filter removed on viewer switch");
 },{extensionPath,fixtureUrl:home,fixtureDocuments:{[search]:page}});
});
test("production build excludes unapproved search modules and retains permissions",{timeout:30000},()=>{
 build("production");
 const dir=fileURLToPath(new URL("../dist/production/",import.meta.url)),manifest=JSON.parse(readFileSync(dir+"manifest.json","utf8")),source=JSON.parse(readFileSync(root+"manifest.json","utf8"));
 assert.deepEqual(manifest.permissions,source.permissions);
 assert.ok(!JSON.stringify(manifest).includes("search-assistant"));
 assert.ok(!existsSync(dir+"staging/search-assistant"));assert.ok(!existsSync(dir+"search-assistant"));
 assert.ok(!readFileSync(dir+"background/service-worker.js","utf8").includes("registerSearchPreferences"));
});
