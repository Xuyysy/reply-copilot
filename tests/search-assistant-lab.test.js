import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
import {runLabCase,labDriver} from "./helpers/extension-test-lab.js";
import {searchUrl} from "../staging/search-assistant/core.js";
const root=fileURLToPath(new URL("../",import.meta.url)),extensionPath=fileURLToPath(new URL("../dist/staging",import.meta.url));
const home="https://x.com/home",key="xrh.search-assistant.v1";
const fixture=()=>'<html lang="en"><head><style>body{margin:0;background:white;color:#0f1419;font:14px system-ui}main{display:flex;max-width:1200px;margin:0 auto;gap:16px}.left{width:210px;flex:none}.center{width:570px;flex:1;min-width:0}.rail{width:340px;flex:none}.search{margin:12px 0;width:100%}input{box-sizing:border-box;height:36px;width:100%;border:1px solid #aaa;border-radius:18px;padding:8px}.compact{display:none}article{padding:20px;border-bottom:1px solid #ccc;height:130px}@media(max-width:1100px){.rail{display:none}.left{width:80px}.compact{display:block;max-width:480px}}</style></head><body><main><nav class="left"><a data-testid="AppTabBar_Profile_Link" href="/viewer">Profile</a></nav><section class="center" data-testid="primaryColumn"><div class="compact search" role="search"><input data-testid="SearchBox_Search_Input" placeholder="Search X"></div>'+Array.from({length:8},(_,i)=>'<article><p>Example post '+i+'</p><p>Offline test fixture</p></article>').join("")+'</section><aside class="rail" data-testid="sidebarColumn"><div class="search" role="search"><input data-testid="SearchBox_Search_Input" placeholder="Search X"></div><section style="border:1px solid #aaa;border-radius:16px;padding:16px">What’s happening</section></aside></main><script>window.momentumReady=true</script></body></html>';
const build=()=>execFileSync(process.execPath,["scripts/build.js","staging"],{cwd:root,env:{...process.env,REPLY_COPILOT_WEBSITE_URL:"https://staging.x-reply-helper.top",REPLY_COPILOT_API_URL:"https://api-staging.x-reply-helper.top"},stdio:"pipe"});
const wrap=(extra={})=>(action,diagnostics)=>withMomentumBrowser(fixture(),action,{extensionPath,fixtureUrl:home,viewport:{width:1440,height:900},diagnostics,...extra});
// The whole packaged extension is visible in screenshots, not just search.
// Fresh profile has the momentum entry enabled by default; wait for its
// asynchronous preference read and linked CSS rather than hide or mask it.
async function captureReady(ctx,driver,label,details={}){
 const entry=await driver.wait(()=>ctx.evaluate(`(()=>{for(const host of document.querySelectorAll('[data-zane-reply-copilot]')){const root=host.shadowRoot,control=root?.querySelector('details.momentum-entry'),summary=control?.querySelector('summary'),style=root?.querySelector('link[rel="stylesheet"]');if(!summary||!style?.sheet||control.open)continue;const r=summary.getBoundingClientRect(),c=getComputedStyle(summary);if(r.width>0&&r.height>0&&r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&c.visibility==='visible'&&c.display!=='none')return {x:r.x,y:r.y,w:r.width,h:r.height,text:summary.textContent};}return null})()`),"default momentum entry and stylesheet ready");
 assert.equal(entry.text,"势能");
 await ctx.capture(label,{...details,momentumEntry:entry});
}
test("Test Lab: packed search assistant responsive matrix, theme, clipped sidebar, compose",{timeout:120000},async()=>{
 build();
 await runLabCase("search-layout-matrix",wrap(),async ctx=>{
  const {call,evaluate,capture}=ctx,d=labDriver(ctx);await call("Page.bringToFront");await call("DOM.enable");
  for(const [width,height] of [[1440,900],[1280,720],[1920,1080],[1024,768]]){
   await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
   const layout=width<=1100?"narrow":"wide";
   await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.dataset.xrhLayout==='+JSON.stringify(layout)),"layout "+width);
   if(layout==="narrow"&&!(await d.node("data-xrh-panel","1")))await d.click("data-xrh-action","trigger");
   await d.wait(()=>d.node("data-xrh-preset","new-blue"),"preset tiles");
   const geometry=await d.panelGeometry();assert.equal((await d.all("data-xrh-preset")).length,6);assert.equal((await d.all("data-xrh-customize")).length,6);
   await captureReady(ctx,d,"light-"+width+"x"+height,{layout,...geometry});
  }
  await evaluate('document.body.style.backgroundColor="rgb(21,32,43)";document.body.style.color="white";true');
  await d.wait(async()=>(await d.bounds("data-xrh-panel","1")).background==="rgb(21, 32, 43)","live theme");
  await captureReady(ctx,d,"dark-narrow",{...await d.panelGeometry()});
  await call("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.dataset.xrhLayout==="wide"'),"wide restored");
  await evaluate('(()=>{const rail=document.querySelector(".rail"),w=document.createElement("div");w.style.cssText="position:fixed;top:-150px;width:340px;left:900px";const old=rail.querySelector("[role=search]");old.replaceWith(w);w.append(old);return true})()');
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.dataset.xrhLayout==="narrow"'),"fixed sidebar fallback");
  if(!(await d.node("data-xrh-panel","1")))await d.click("data-xrh-action","trigger");
  await captureReady(ctx,d,"clipped-sidebar-recovery",{...await d.panelGeometry()});
  await evaluate('(()=>{const modal=document.createElement("div");modal.setAttribute("role","dialog");modal.innerHTML="<div data-testid=tweetTextarea_0 contenteditable=true></div>";document.body.append(modal);return true})()');
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.hidden===true'),"compose hides assistant");
  await evaluate('document.querySelector("[role=dialog]").remove();true');
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.hidden===false'),"compose closes");
  await captureReady(ctx,d,"compose-recovered",{...await d.panelGeometry()});
  assert.ok(!ctx.fixtureRequests.some(x=>x.includes("/i/api/graphql/")));
 });
});
test("Test Lab: packed personal searches create, edit, reorder, reload and execute",{timeout:120000},async()=>{
 build();const target=searchUrl({keywords:"agent tools"});
 await runLabCase("search-personal-workflow",wrap({fixtureDocuments:{[target]:fixture()}}),async ctx=>{
  const {call,evaluate,evaluateExtension,capture}=ctx,d=labDriver(ctx);await call("Page.bringToFront");await call("DOM.enable");
  const saved=()=>evaluateExtension('chrome.storage.local.get('+JSON.stringify(key)+').then(v=>v['+JSON.stringify(key)+']?.saved??[])');
  async function create(name,keywords,count){await d.click("data-xrh-action","new");await d.fill("data-xrh-field","name",name);await d.fill("data-xrh-field","keywords",keywords);await d.click("data-xrh-action","save");return d.wait(async()=>{const a=await saved();return a.length===count&&a.at(-1).name===name?a:null;},"saved "+name);}
  const first=await create("AI research","AI",1);await d.wait(()=>d.node("data-xrh-saved","run:"+first[0].id),"first saved row");
  const second=await create("Agent tools","agent tools",2),id=second[1].id;
  await d.wait(()=>d.node("data-xrh-saved","edit:"+id),"second saved row");
  await d.click("data-xrh-saved","edit:"+id);await d.fill("data-xrh-field","name","Agent research");await d.click("data-xrh-action","save");
  await d.wait(async()=>{const a=await saved();return a.length===2&&a[1].name==="Agent research";},"edit persisted");
  await d.wait(()=>d.node("data-xrh-saved","up:"+id),"move enabled");await d.click("data-xrh-saved","up:"+id);await d.wait(async()=>(await saved())[0]?.id===id,"reordered");
  await call("Page.reload");await d.wait(()=>d.node("data-xrh-saved","run:"+id),"reload retains template");
  await captureReady(ctx,d,"saved-and-reloaded",{saved:(await saved()).map(p=>({name:p.name,filters:p.filters})),...await d.panelGeometry()});
  await d.click("data-xrh-saved","run:"+id);
  await d.wait(()=>evaluate("location.href==="+JSON.stringify(target)),"execute exact saved search");
  await captureReady(ctx,d,"native-query",{query:new URL(target).searchParams.get("q")});
  assert.ok(ctx.fixtureRequests.includes(target));assert.ok(!ctx.fixtureRequests.some(x=>x.includes("/i/api/graphql/")));
 });
});
