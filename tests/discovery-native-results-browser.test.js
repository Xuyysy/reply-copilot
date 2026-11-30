import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import {mountNativeDiscoveryResults} from './staging/discovery/native-results.js';import {buildNativeDiscoveryLinks} from './staging/discovery/native-search.js';window.mountResults=mountNativeDiscoveryResults;window.buildLinks=buildNativeDiscoveryLinks;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
test("native discovery marks uncertainty, excludes only explicit evidence, and restores native cards",{timeout:60000},async()=>{
 await withMomentumBrowser("<main><div data-testid='primaryColumn'></div></main><script>"+bundle+"</script>",async({evaluate})=>{
 const checks=await evaluate(`(async()=>{
 const root=document.querySelector('[data-testid="primaryColumn"]'),callbacks={},pref=k=>({subscribe(f){callbacks[k]=f;return ()=>delete callbacks[k];}}),tick=()=>new Promise(r=>setTimeout(r,30));
 let requests=0;window.fetch=()=>{requests++;throw Error("unexpected request");};
 const win={document,location:{href:buildLinks([],"en")[0].url},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener(){},removeEventListener(){}};
 const make=(handle,badge,button,age=0,lang="en")=>{const card=document.createElement("article");card.dataset.testid="tweet";card.innerHTML='<div data-testid="User-Name"><a href="/'+handle+'">@'+handle+'</a>'+(badge?'<svg data-testid="icon-verified" aria-label="'+badge+'"></svg>':'')+(button?'<button aria-label="'+button+'"></button>':'')+'<a href="/'+handle+'/status/123"><time datetime="'+new Date(Date.now()-age).toISOString()+'"></time></a></div><div data-testid="tweetText" lang="'+lang+'">hello</div><button data-testid="reply">Reply</button>';root.append(card);return card;};
 const unknown=make("alice","Verified account",""),known=make("bob","Blue verified account","Follow @bob"),following=make("cat","Blue verified account","Following @cat"),gold=make("dog","Verified organization","Follow @dog"),old=make("eve","Verified account","",4*3600000),foreign=make("fox","Verified account","",0,"zh");
 const stop=mountResults({win,preferences:{enabled:pref("enabled"),language:pref("language"),topics:pref("topics")}});
 callbacks.enabled(true);callbacks.language("en");callbacks.topics([]);await tick();
 const state=c=>c.querySelector(".xrh-native-discovery-mark-v1")?.textContent??"";
 const result={unknown:state(unknown).includes("待确认"),known:state(known).includes("已确认"),following:state(following).includes("已关注"),gold:state(gold).includes("非个人"),old:state(old).includes("3 小时"),foreign:state(foreign).includes("语言不符"),hidden:getComputedStyle(following).display==="none",reply:!!known.querySelector('[data-testid="reply"]')};
 const own=document.createElement("a");own.href="/mine";own.dataset.testid="AppTabBar_Profile_Link";document.body.append(own);const self=make("mine","Verified account","");await tick();result.self=state(self).includes("自己的帖子");
 const extra=make("newuser","Verified account","");await tick();result.dynamic=state(extra).includes("待确认");
 root.querySelector(".xrh-native-discovery-toolbar-v1 button").click();result.restore=getComputedStyle(following).display!=="none";
 win.location.href="https://x.com/home";callbacks.enabled(false);await tick();result.cleanup=!root.querySelector(".xrh-native-discovery-mark-v1")&&!root.querySelector(".xrh-native-discovery-toolbar-v1")&&getComputedStyle(gold).display!=="none";stop();result.noRequests=requests===0&&Object.keys(callbacks).length===0;return result;
 })()`);assert.ok(Object.values(checks).every(Boolean),JSON.stringify(checks));
 });
});
