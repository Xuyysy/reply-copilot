import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {withMomentumBrowser} from "./helpers/momentum-browser.js";
const {buildSync}=createRequire(new URL("../api/package.json",import.meta.url))("esbuild");
const bundle=buildSync({stdin:{contents:"import {mountDiscoveryToggle} from './staging/discovery/toggle.js';window.mountDiscoveryToggle=mountDiscoveryToggle;window.momentumReady=true;",resolveDir:process.cwd()},bundle:true,format:"iife",write:false}).outputFiles[0].text;
test("native search shortcut is opt-in, tracks saved preferences and never requests data",{timeout:60000},async()=>{
 await withMomentumBrowser("<div id='dashboard'></div><script>"+bundle+"</script>",async({evaluate})=>{
 const result=await evaluate(`(async()=>{
 const values={},listeners=new Set();let requests=0;const original=window.fetch;window.fetch=()=>{requests++;throw Error("unexpected fetch")};
 const api={storage:{local:{async get(k){return {[k]:values[k]}},async set(v){for(const [k,newValue] of Object.entries(v)){values[k]=newValue;for(const f of [...listeners])f({[k]:{newValue}},"local")}}},onChanged:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}}};
 const destroy=mountDiscoveryToggle({document,chromeApi:api});
 const tick=()=>new Promise(r=>setTimeout(r,0));await tick();
 const root=()=>document.querySelector('[aria-label="X 原生搜索辅助入口"]');
 const put=(k,v)=>api.storage.local.set({["xrh.discovery."+k+".v1"]:v});
 const off=root().hidden&&root().querySelectorAll("a").length===0;
 await put("enabled",true);await tick();const link=root().querySelector("a");
 const on=!root().hidden&&new URL(link.href).searchParams.get("f")==="live"&&link.target==="_blank"&&link.rel.includes("noopener")&&root().textContent.includes("不保证");
 await put("language","zh");await put("topics",[["AI"],["创业"]]);await tick();
 const changed=[...root().querySelectorAll("a")].map(a=>new URL(a.href).searchParams.get("q"));
 const language=changed.length===4&&changed.every(q=>q.includes("lang:zh"));
 await put("enabled",false);const disabled=root().hidden&&root().querySelectorAll("a").length===0;
 destroy();window.fetch=original;return {off,on,language,disabled,cleanup:!root()&&listeners.size===0,noRequests:requests===0};
 })()`);
 assert.ok(Object.values(result).every(Boolean),JSON.stringify(result));
 });
});
