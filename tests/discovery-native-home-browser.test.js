import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import * as N from './staging/discovery/native-home.js';import {mountDiscoveryHome} from './staging/discovery/home.js';window.N=N;window.mountDiscoveryHome=mountDiscoveryHome;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
test("legacy and rebuilt home locator rejects ambiguous roots; native selection and teardown",{timeout:60000},async()=>{
 await withMomentumBrowser("<main></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const main=document.querySelector('main'),url='https://x.com/home',checks={};
 main.innerHTML='<div><header data-page-header><div role="tablist"><button role="tab" aria-selected="true" data-pinned-timeline="for-you">For you</button><button role="tab" data-pinned-timeline="following">Following</button></div></header><div id="urt:home:for-you:1">posts</div></div>';
 let m=N.locateNativeHome(document,url);checks.modern=m?.layout==='modern'&&m.timeline.id==='urt:home:for-you:1';
 checks.route=N.locateNativeHome(document,'https://x.com/search')===null;checks.host=N.locateNativeHome(document,'https://example.com/home')===null;
 const duplicate=document.createElement('div');duplicate.id='urt:home:following:2';m.timeline.after(duplicate);checks.ambiguous=N.locateNativeHome(document,url)===null;duplicate.remove();
 let calls=0,pref,stops=0,reads=0;const win={document,location:{href:url},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener:()=>{},removeEventListener:()=>{}};
 const locate=()=>N.locateNativeHome(document,win.location.href);
 const destroy=mountDiscoveryHome({document,preference:{subscribe(f){pref=f;return ()=>{pref=null}}},sourceReady:true,locateHome:locate,subscribeNavigation:f=>N.subscribeNativeHome(win,()=>{calls++;f()},{locate}),subscribeIdentity:()=>()=>{},createController:onState=>({async setEnabled(v){if(!v)stops++},async refresh(){reads++;onState({status:'ready',posts:[],ownerUserId:'10'})}}),getPlan:()=>[{query:"AI",sort:"latest"}]});
 const entry=()=>document.querySelector('.xrh-discovery-entry-v1'),panel=()=>document.querySelector('.xrh-discovery-panel-v1');
 const tick=()=>new Promise(r=>setTimeout(r,20));
 pref(true);if(!entry())throw Error('Home entry was not mounted after opt-in');entry().click();await tick();checks.open=!!panel()&&reads===1;
 m.tabs.querySelector('[data-pinned-timeline="for-you"]').setAttribute('aria-selected','false');m.tabs.querySelector('[data-pinned-timeline="following"]').setAttribute('aria-selected','true');await tick();checks.keyboardRestores=!panel()&&!!entry()&&stops===1&&getComputedStyle(m.timeline).display!=='none';
 main.innerHTML='<div data-testid="primaryColumn"><nav><div role="tablist"><a role="tab" aria-selected="true">为你推荐</a><a role="tab">正在关注</a></div></nav><section><h1>Timeline</h1><div aria-label="Timeline"><div id="legacy">posts</div></div></section></div>';
 await tick();m=locate();checks.legacy=m?.layout==='legacy'&&m.timeline.id==='legacy'&&!!entry();m.tabs.querySelector('[aria-selected]').removeAttribute('aria-selected');await tick();checks.noSelection=locate()===null&&!entry();
 const before=calls;destroy();main.innerHTML='';await tick();checks.cleanup=calls===before&&pref===null&&!entry();
 return checks;
 })()`);
 assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});

test("native home subscription releases timer and listeners when initial location fails",{timeout:60000},async()=>{
 await withMomentumBrowser("<main></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(()=>{
  const events=new Set();let started=0,cleared=0,thrown=false;
  const win={document,location:{href:'https://x.com/home'},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval(fn,ms){started++;return window.setInterval(fn,ms)},clearInterval(id){cleared++;window.clearInterval(id)},addEventListener(name){events.add(name)},removeEventListener(name){events.delete(name)}};
  try{N.subscribeNativeHome(win,()=>{},{locate:()=>{throw Error('fixture_locator_failure')}})}catch(e){thrown=e.message==='fixture_locator_failure'}
  return {started,cleared,remaining:events.size,thrown};
 })()`);
 assert.deepEqual(result,{started:1,cleared:1,remaining:0,thrown:true});
 });
});

test("home locator accepts nested wrappers but rejects ambiguous timeline or native tab sets",{timeout:60000},async()=>{
 await withMomentumBrowser("<main></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(()=>{
 const main=document.querySelector("main"),url="https://x.com/home";
 main.innerHTML='<div><div><header data-page-header><div role="tablist"><a role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</a><a role="tab" data-pinned-timeline="following">Following</a></div></header></div><div><div id="urt:home:for-you:one">feed</div></div></div>';
 const modern=N.locateNativeHome(document,url);const nested=modern?.timeline.id==="urt:home:for-you:one";
 const other=document.createElement("div");other.id="urt:home:following:two";main.append(other);const ambiguous=N.locateNativeHome(document,url)===null;other.remove();
 const second=main.querySelector("header").cloneNode(true);main.append(second);const duplicateTabs=N.locateNativeHome(document,url)===null;
 main.innerHTML='<div data-testid="primaryColumn"><nav><div role="tablist"><a role="tab" aria-selected="true">为你</a><a role="tab">正在关注</a></div></nav><section><h1>Timeline</h1><div></div><div aria-label="Timeline"><div id="legacy-wrapped">feed</div></div></section></div>';
 const legacy=N.locateNativeHome(document,url)?.timeline.id==="legacy-wrapped";
 return {nested,ambiguous,duplicateTabs,legacy};
 })()`);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});

test("home entry and native visibility recover when X removes injected nodes; late attributes trigger discovery",{timeout:60000},async()=>{
 await withMomentumBrowser("<main></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const main=document.querySelector("main"),url="https://x.com/home";
 main.innerHTML='<div><header><div role="tablist"><button role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</button><button role="tab" data-pinned-timeline="following">Following</button></div></header><div id="urt:home:one">native</div></div>';
 const win={document,location:{href:url},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener:()=>{},removeEventListener:()=>{}};
 const entry=()=>document.querySelector(".xrh-discovery-entry-v1"),panel=()=>document.querySelector(".xrh-discovery-panel-v1"),timeline=main.querySelector('[id^="urt:home:"]'),tick=()=>new Promise(r=>setTimeout(r,30));
 let pref,reads=0,stops=0;const statuses=[];
 const destroy=mountDiscoveryHome({document,sourceReady:true,onStatus:s=>statuses.push(s),preference:{subscribe(f){pref=f;return ()=>{}}},locateHome:()=>N.locateNativeHome(document,url),subscribeNavigation:f=>N.subscribeNativeHome(win,f),subscribeIdentity:()=>()=>{},createController:()=>({async setEnabled(v){if(!v)stops++},async refresh(){reads++}}),getPlan:()=>[{query:"AI",sort:"latest"}]});
 pref(true);const waiting=!entry()&&statuses.at(-1)==="waiting_home";
 main.querySelector("header").setAttribute("data-page-header","");await tick();const late=!!entry()&&statuses.at(-1)==="ready"&&reads===0;
 entry().remove();await tick();const restored=!!entry()&&main.querySelectorAll(".xrh-discovery-entry-v1").length===1&&reads===0;
 entry().click();await tick();const open=!!panel()&&reads===1&&getComputedStyle(timeline).display==="none";
 panel().remove();await tick();const visible=!panel()&&!!entry()&&getComputedStyle(timeline).display!=="none"&&stops===1;
 entry().click();await tick();timeline.classList.remove("xrh-discovery-native-hidden-v1");await tick();const classRestored=!panel()&&!!entry()&&getComputedStyle(timeline).display!=="none"&&stops===2;
 destroy();return {waiting,late,restored,open,visible,classRestored,cleanup:!entry()&&!panel()};
 })()`);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});

test("dual home adapters reject visible ambiguity and accept explicit hidden alternatives; disclosure restores keyboard focus",{timeout:60000},async()=>{
 await withMomentumBrowser("<main></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const main=document.querySelector("main"),url="https://x.com/home";
 main.innerHTML='<header data-page-header><div role="tablist"><button role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</button><button role="tab" data-pinned-timeline="following">Following</button></div></header><div id="urt:home:one">native</div><div hidden id="urt:home:two">inactive</div>';
 const hidden=N.locateNativeHome(document,url)?.timeline.id==="urt:home:one";
 main.lastElementChild.hidden=false;const ambiguous=N.locateNativeHome(document,url)===null;main.lastElementChild.hidden=true;
 const tabs=main.querySelector('[role="tablist"]'),native=tabs.firstElementChild;let pref;
 const destroy=mountDiscoveryHome({document,sourceReady:true,preference:{subscribe(f){pref=f;return ()=>{}}},locateHome:()=>N.locateNativeHome(document,url),subscribeNavigation:()=>()=>{},subscribeIdentity:()=>()=>{},createController:()=>({async setEnabled(){},async refresh(){}}),getPlan:()=>[{query:"AI",sort:"latest"}]});
 pref(true);const entry=main.querySelector(".xrh-discovery-entry-v1");entry.click();const panel=main.querySelector(".xrh-discovery-panel-v1");const expanded=entry.getAttribute("aria-expanded")==="true"&&entry.getAttribute("aria-controls")===panel.id&&native.getAttribute("aria-selected")==="true"&&entry.getAttribute("role")===null;
 panel.focus();panel.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));const escape=!panel.isConnected&&entry.getAttribute("aria-expanded")==="false"&&document.activeElement===entry&&native.getAttribute("aria-selected")==="true";
 destroy();main.innerHTML='<div data-testid="primaryColumn"><nav><div role="tablist"><a role="tab" aria-selected="true">為你</a><a role="tab">正在關注</a></div></nav><section><div><h1>Timeline</h1></div><div><div aria-label="Timeline"><div id="legacy">posts</div></div></div></section></div>';
 main.querySelector('[aria-selected]').textContent="推薦";const legacy=N.locateNativeHome(document,url)?.timeline.id==="legacy";
 const dup=main.querySelector('[aria-selected]').cloneNode(true);dup.removeAttribute("aria-selected");main.querySelector('[role="tablist"]').append(dup);const duplicate=N.locateNativeHome(document,url)===null;
 return {hidden,ambiguous,expanded,escape,legacy,duplicate};
 })()`);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});

test("discovery precedes all native tabs without shrinking in a crowded horizontal bar and repairs ordering",{timeout:60000},async()=>{
 await withMomentumBrowser("<main></main><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const main=document.querySelector("main"),url="https://x.com/home";
 main.innerHTML='<header data-page-header><div role="tablist" style="display:flex;width:280px;overflow-x:auto"><button style="flex:none;width:100px" role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</button><button style="flex:none;width:100px" role="tab" data-pinned-timeline="following">Following</button><button style="flex:none;width:100px" role="tab">Health</button><button style="flex:none;width:100px" role="tab">Finance</button><button style="flex:none;width:100px" role="tab">Politics</button></div></header><div id="urt:home:one">native</div>';
 const win={document,location:{href:url},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener:()=>{},removeEventListener:()=>{}};
 const tabs=main.querySelector('[role="tablist"]'),native=[...tabs.children];tabs.scrollLeft=300;let pref,reads=0;
 const destroy=mountDiscoveryHome({document,sourceReady:true,preference:{subscribe(f){pref=f;return ()=>{}}},locateHome:()=>N.locateNativeHome(document,url),subscribeNavigation:f=>N.subscribeNativeHome(win,f),subscribeIdentity:()=>()=>{},createController:()=>({async setEnabled(){},async refresh(){reads++}}),getPlan:()=>[{query:"AI",sort:"latest"}]});
 pref(true);const entry=tabs.firstElementChild;
 const first=entry.textContent==="发现新人"&&getComputedStyle(entry).flexShrink==="0"&&entry.clientWidth>=entry.scrollWidth&&tabs.scrollLeft===0;
 tabs.append(entry);await new Promise(r=>setTimeout(r,30));const repaired=tabs.firstElementChild===entry&&tabs.querySelectorAll(".xrh-discovery-entry-v1").length===1;
 const preserved=native.every((n,i)=>tabs.children[i+1]===n)&&native[0].getAttribute("aria-selected")==="true";
 destroy();return {first,repaired,preserved,cleanup:tabs.children.length===native.length,noRead:reads===0};
 })()`);assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});
