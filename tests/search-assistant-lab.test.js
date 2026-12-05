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
   await capture("light-"+width+"x"+height,{layout,...geometry});
  }
  await evaluate('document.body.style.backgroundColor="rgb(21,32,43)";document.body.style.color="white";true');
  await d.wait(async()=>(await d.bounds("data-xrh-panel","1")).background==="rgb(21, 32, 43)","live theme");
  await capture("dark-narrow",{...await d.panelGeometry()});
  await call("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.dataset.xrhLayout==="wide"'),"wide restored");
  await evaluate('(()=>{const rail=document.querySelector(".rail"),w=document.createElement("div");w.style.cssText="position:fixed;top:-150px;width:340px;left:900px";const old=rail.querySelector("[role=search]");old.replaceWith(w);w.append(old);return true})()');
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.dataset.xrhLayout==="narrow"'),"fixed sidebar fallback");
  if(!(await d.node("data-xrh-panel","1")))await d.click("data-xrh-action","trigger");
  await capture("clipped-sidebar-recovery",{...await d.panelGeometry()});
  await evaluate('(()=>{const modal=document.createElement("div");modal.setAttribute("role","dialog");modal.innerHTML="<div data-testid=tweetTextarea_0 contenteditable=true></div>";document.body.append(modal);return true})()');
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.hidden===true'),"compose hides assistant");
  await evaluate('document.querySelector("[role=dialog]").remove();true');
  await d.wait(()=>evaluate('document.querySelector("[data-xrh-search-assistant]")?.hidden===false'),"compose closes");
  await capture("compose-recovered",{...await d.panelGeometry()});
  assert.ok(!ctx.fixtureRequests.some(x=>x.includes("/i/api/graphql/")));
 });
});
test("Test Lab: packed personal searches CRUD, independent languages, failed save retry and execute",{timeout:120000},async()=>{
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
  await capture("saved-and-reloaded",{saved:(await saved()).map(p=>({name:p.name,filters:p.filters})),...await d.panelGeometry()});
  // Exercise native select change inside the closed shadow root; the real
  // browser handles the settings event, while CDP drives physical buttons.
  async function choose(key,value){
   const n=await d.wait(()=>d.node("data-xrh-preference",key),"preference "+key);
   const {result:{object}}=await call("DOM.resolveNode",{backendNodeId:n.backendNodeId});
   try{const result=await call("Runtime.callFunctionOn",{objectId:object.objectId,functionDeclaration:"function(v){this.value=v;this.dispatchEvent(new Event('change',{bubbles:true}));return this.value;}",arguments:[{value}],returnByValue:true});assert.equal(result.result.result.value,value);}
   finally{await call("Runtime.releaseObject",{objectId:object.objectId});}
  }
  const prefs=()=>evaluateExtension('chrome.storage.local.get('+JSON.stringify(key)+').then(v=>v['+JSON.stringify(key)+'])');
  await d.click("data-xrh-action","settings");await choose("ui-language","en");
  await d.wait(async()=>{const n=await d.node("data-xrh-preset","new-blue");return n?.attributes?.includes("Discover new blue checks");},"English interface");
  assert.equal((await prefs()).language,"zh");
  await choose("post-language","en");
  await d.wait(async()=>(await prefs())?.language==="en","post language persisted");
  await choose("ui-language","zh");
  await d.wait(async()=>{const n=await d.node("data-xrh-preset","new-blue");return n?.attributes?.includes("发现新蓝 V");},"Chinese interface independent of post language");
  assert.equal((await prefs()).language,"en");
  await d.click("data-xrh-action","settings");
  // Real capacity rejection: seed only disposable fixture storage, preserve
  // the user's draft on failed save, free capacity, then retry the same ID.
  const initial=await prefs(),full={...initial,saved:[...initial.saved,...Array.from({length:48},(_,i)=>({id:"fixture-"+i,name:"Fixture "+i,filters:{keywords:"fixture"}}))]};
  await evaluateExtension('chrome.storage.local.set('+JSON.stringify({[key]:full})+').then(()=>true)');
  await d.wait(()=>d.node("data-xrh-saved","run:fixture-47"),"capacity fixture loaded");
  await d.click("data-xrh-action","new");await d.fill("data-xrh-field","name","Retry draft");await d.fill("data-xrh-field","keywords","retry query");await d.click("data-xrh-action","save");
  await d.wait(()=>d.node("data-xrh-status","1"),"capacity feedback");
  const draft=await d.node("data-xrh-field","name");assert.ok(draft);
  const draftRef=(await call("DOM.resolveNode",{backendNodeId:draft.backendNodeId})).result.object.objectId;
  try{const v=await call("Runtime.callFunctionOn",{objectId:draftRef,functionDeclaration:"function(){return this.value}",returnByValue:true});assert.equal(v.result.result.value,"Retry draft");}finally{await call("Runtime.releaseObject",{objectId:draftRef});}
  assert.equal((await saved()).length,50);
  await evaluateExtension('chrome.storage.local.set('+JSON.stringify({[key]:initial})+').then(()=>true)');
  await d.wait(async()=>(await saved()).length===2,"fixture capacity released");
  await d.click("data-xrh-action","save");
  const retried=await d.wait(async()=>{const a=await saved();return a.length===3&&a.at(-1).name==="Retry draft"?a.at(-1):null;},"retry preserved draft");
  await d.wait(()=>d.node("data-xrh-saved","delete:"+retried.id),"delete ready");
  await d.click("data-xrh-saved","delete:"+retried.id);await d.click("data-xrh-saved","cancel-delete:"+retried.id);
  assert.equal((await saved()).length,3);
  await d.click("data-xrh-saved","delete:"+retried.id);await d.click("data-xrh-saved","confirm-delete:"+retried.id);
  await d.wait(async()=>(await saved()).length===2,"delete persisted");
  await call("Page.reload");await d.wait(()=>d.node("data-xrh-saved","run:"+id),"saved settings survive reload");
  assert.equal((await prefs()).uiLanguage,"zh");assert.equal((await prefs()).language,"en");
  assert.equal(await d.node("data-xrh-saved","run:"+retried.id),null);
  await d.click("data-xrh-saved","run:"+id);
  await d.wait(()=>evaluate("location.href==="+JSON.stringify(target)),"execute exact saved search");
  await capture("native-query",{query:new URL(target).searchParams.get("q")});
  assert.ok(ctx.fixtureRequests.includes(target));assert.ok(!ctx.fixtureRequests.some(x=>x.includes("/i/api/graphql/")));
 });
});
