import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import {mountDiscoveryHome} from './staging/discovery/home.js';window.mountDiscoveryHome=mountDiscoveryHome;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
test("native home mount: opt-in, no automatic fetch, native click, route/identity change, late state and teardown",{timeout:60000},async()=>{
 await withMomentumBrowser("<div id='tabs'><button id='native'>For you</button></div><div id='timeline'>native posts</div><script>"+bundle+"</script>",async({evaluate})=>{
 const facts=await evaluate(`(async()=>{
 const tabs=document.querySelector("#tabs"),timeline=document.querySelector("#timeline");let pref,nav,identity,reads=0,stops=0,callback,route=true,registered=0;
 const prefObj={subscribe(f){pref=f;return ()=>{pref=null}}};
 const args={document,preference:prefObj,sourceReady:true,locateHome:()=>route?{tabs,timeline}:null,subscribeNavigation(f){registered++;nav=f;return ()=>{registered--;nav=null}},subscribeIdentity(f){identity=f;return ()=>{identity=null}},createController(onState){callback=onState;return {async setEnabled(v){if(!v)stops++},async refresh(){reads++;onState({status:"ready",posts:[],ownerUserId:"10"})}}},getPlan:()=>[]};
 const blocked=mountDiscoveryHome({...args,sourceReady:false});const noSubscription=pref===undefined;blocked();
 const destroy=mountDiscoveryHome(args);const q=()=>document.querySelector(".xrh-discovery-entry-v1"),panel=()=>document.querySelector(".xrh-discovery-panel-v1");
 pref(false);const off=!q()&&registered===0;pref(true);const enabled=!!q()&&reads===0;nav();const one=tabs.querySelectorAll(".xrh-discovery-entry-v1").length===1;
 q().click();await new Promise(r=>setTimeout(r,0));const opened=!!panel()&&getComputedStyle(timeline).display==="none"&&reads===1;
 document.querySelector("#native").click();const nativeRestored=!panel()&&getComputedStyle(timeline).display!=="none"&&stops===1;
 q().click();await new Promise(r=>setTimeout(r,0));const late=callback;pref(false);late({status:"ready",posts:[]});const disabled=!q()&&!panel()&&registered===0&&getComputedStyle(timeline).display!=="none";
 pref(true);q().click();await new Promise(r=>setTimeout(r,0));identity();const ownerChange=!!q()&&!panel();
 route=false;nav();const routeExit=!q()&&!panel();route=true;nav();const reenter=!!q();destroy();const cleanup=!q()&&!panel()&&registered===0&&pref===null;
 return {noSubscription,off,enabled,one,opened,nativeRestored,disabled,ownerChange,routeExit,reenter,cleanup};
 })()`);
 assert.ok(Object.values(facts).every(Boolean),JSON.stringify(facts));
 });
});
