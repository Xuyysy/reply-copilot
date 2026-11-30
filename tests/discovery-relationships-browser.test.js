import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import {mountRelationshipBadges} from './staging/discovery/relationships.js';import {mountRelationshipSetting} from './staging/discovery/relationship-setting.js';window.mountBadges=mountRelationshipBadges;window.mountSetting=mountRelationshipSetting;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
test("all-page badges use visible relationship evidence and clear on account change or disable",{timeout:60000},async()=>{
 await withMomentumBrowser("<main><div data-testid='primaryColumn'></div></main><script>"+bundle+"</script>",async({evaluate})=>{
 const checks=await evaluate(`(async()=>{
 const root=document.querySelector('[data-testid="primaryColumn"]'),tick=()=>new Promise(r=>setTimeout(r,30));
 const viewer=document.createElement("a");viewer.dataset.testid="AppTabBar_Profile_Link";viewer.href="/viewer";document.body.append(viewer);
 let change,requests=0;window.fetch=()=>{requests++;throw Error("unexpected request");};
 const win={document,location:{href:"https://x.com/home"},MutationObserver,queueMicrotask:window.queueMicrotask.bind(window),setInterval:window.setInterval.bind(window),clearInterval:window.clearInterval.bind(window),addEventListener(){},removeEventListener(){}};
 const add=(handle,content="",tag="article")=>{const node=document.createElement(tag);if(tag==="div")node.dataset.testid="UserCell";node.innerHTML='<div data-testid="User-Name"><a href="/'+handle+'">@'+handle+'</a>'+content+'</div>';root.append(node);return node;};
 const a=add("alice"),b=add("bob",'<button aria-label="Follow @bob">Follow</button><span data-testid="userFollowIndicator">Follows you</span>'),c=add("cat",'<button aria-label="Following @cat">Following</button>'),d=add("dog",'<button aria-label="Follow @dog">Follow</button><span data-testid="userFollowIndicator">Does not follow you</span>'),e=add("eve",'<div data-testid="tweetText"><button aria-label="Following @eve">Following</button><span data-testid="userFollowIndicator">Follows you</span></div>'),self=add("viewer");
 const stop=mountBadges({win,preference:{subscribe(f){change=f;return ()=>{change=null;};}}});
 const text=n=>n.querySelector(".xrh-relationship-badge-v1")?.textContent??"";
 change(true);await tick();
 const result={unknown:text(a).includes("未知"),inbound:text(b)==="他关注我",outboundPartial:text(c).includes("已关注")&&text(c).includes("未知"),none:text(d)==="双方未关注",ignoreContent:text(e).includes("未知")&&!text(e).includes("已关注"),self:!text(self)};
 const hover=document.createElement("div");hover.dataset.testid="HoverCard";hover.innerHTML='<div data-testid="User-Name"><a href="/alice">@alice</a><button aria-label="Following @alice">Following</button><span data-testid="userFollowIndicator">Follows you</span></div>';document.body.append(hover);await tick();result.hover=text(a)==="互相关注"&&text(hover)==="互相关注";hover.remove();await tick();result.noStale=text(a).includes("未知");
 win.location.href="https://x.com/viewer/followers";const cell=add("newuser","","div");await tick();result.ownList=text(cell).includes("他→我：已关注");
 win.location.href="https://x.com/other/followers";cell.querySelector("a").setAttribute("href","/newuser");await tick();result.otherList=text(cell).includes("未知")&&!text(cell).includes("已关注");
 viewer.href="/alice";await tick();result.switch=!text(a);
 change(false);result.off=!document.querySelector(".xrh-relationship-badge-v1");stop();result.noRequests=requests===0&&change===null;return result;
 })()`);assert.ok(Object.values(checks).every(Boolean),JSON.stringify(checks));
 });
});
test("relationship setting defaults on and persists immediately in behavior settings only",{timeout:60000},async()=>{
 await withMomentumBrowser("<section id='panel-behavior'><button id='save-behavior'>Save</button></section><aside id='dashboard'></aside><script>"+bundle+"</script>",async({evaluate})=>{
 const checks=await evaluate(`(async()=>{
 const state={},listeners=new Set(),messages=[],tick=()=>new Promise(r=>setTimeout(r,20));
 const api={storage:{local:{async get(k){return {[k]:state[k]}},async set(v){for(const [k,newValue] of Object.entries(v)){state[k]=newValue;for(const f of listeners)f({[k]:{newValue}},"local")}}},onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}}};
 const stop=mountSetting({doc:document,chromeApi:api,notify:m=>messages.push(m)});await tick();
 const input=document.getElementById("show-relationship-badges"),initial=input.checked&&!input.disabled&&!!input.closest("#panel-behavior")&&!document.querySelector("#dashboard input");
 input.click();await tick();const saved=state["xrh.relationship.enabled.v1"]===false&&!input.checked&&messages.length===1;
 stop();const cleanup=!document.getElementById("show-relationship-badges")&&!listeners.size;
 const reopen=mountSetting({doc:document,chromeApi:api});await tick();const persisted=!document.getElementById("show-relationship-badges").checked;reopen();return {initial,saved,cleanup,persisted};
 })()`);assert.ok(Object.values(checks).every(Boolean),JSON.stringify(checks));
 });
});
