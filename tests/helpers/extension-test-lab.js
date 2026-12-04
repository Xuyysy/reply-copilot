// Reports are restricted to synthetic offline browser fixtures. No live X data.
import {mkdirSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// PNG checks guard against missing/truncated or stale-size captures. Not a pixel baseline.
export function pngInfo(bytes){
 const magic=Buffer.from([137,80,78,71,13,10,26,10]);
 if(!Buffer.isBuffer(bytes)||bytes.length<45||!bytes.subarray(0,8).equals(magic)||bytes.toString("ascii",12,16)!=="IHDR"||bytes.toString("ascii",bytes.length-8,bytes.length-4)!=="IEND")throw Error("Invalid or incomplete PNG evidence");
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 if(!width||!height)throw Error("Invalid PNG dimensions");
 return {width,height,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")};
}
export async function captureViewport(ctx,step){
 const {call,evaluate}=ctx;step.captureAttempts=[];
 // Focus and settle after every resize/dialog/navigation. A single bounded retry
 // is restricted to an image acquisition timeout, never a functional assertion.
 for(let attempt=0;attempt<2;attempt++){
  const start=performance.now();
  try{
   await call("Page.bringToFront");
   const state=await evaluate('(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return {w:innerWidth,h:innerHeight,dpr:devicePixelRatio,visible:document.visibilityState==="visible",fonts:document.fonts.status}})()');
   if(!state?.visible||state.fonts!=="loaded")throw Error("Screenshot page not ready");
   if(step.viewport&&(state.w!==step.viewport.w||state.h!==step.viewport.h))throw Error("Viewport changed after geometry assertion");
   const shot=await call("Page.captureScreenshot",{format:"png",fromSurface:true,captureBeyondViewport:false},undefined,10000);
   const bytes=Buffer.from(shot.result.data,"base64"),info=pngInfo(bytes);
   if(info.width!==Math.round(state.w*state.dpr)||info.height!==Math.round(state.h*state.dpr))throw Error("PNG viewport mismatch "+JSON.stringify({info,state}));
   step.captureAttempts.push({status:"passed",ms:Math.round(performance.now()-start)});
   step.image=info;step.captureViewport=state;return bytes;
  }catch(e){
   step.captureAttempts.push({status:"failed",error:String(e).slice(0,300),ms:Math.round(performance.now()-start)});
   if(attempt!==0||!/Isolated browser command timeout: Page\.captureScreenshot/.test(String(e)))throw e;
  }
 }
 throw Error("Screenshot acquisition failed");
}
export async function runLabCase(name,withBrowser,action){
 const started=performance.now(),steps=[],diagnostics={},out=process.env.XRH_TEST_LAB_DIR;
 if(!/^[a-z0-9-]+$/.test(name))throw Error("Invalid lab case name");
 const dir=out?join(out,name):null;if(dir)mkdirSync(dir,{recursive:true});
 const report={schemaVersion:2,name,sourceSha:process.env.SOURCE_SHA||process.env.GITHUB_SHA||null,fixtureOnly:true,browser:null,platform:process.platform,node:process.version,status:"failed",steps,diagnostics};
 try{
  await withBrowser(async ctx=>{
   const v=await ctx.call("Browser.getVersion",{},null);report.browser=v.result.product;
   const capture=async(label,details={})=>{
    const step={label,...details};steps.push(step);
    if(dir){const bytes=await captureViewport(ctx,step);const file=String(steps.length).padStart(2,"0")+".png";writeFileSync(join(dir,file),bytes);step.screenshot=file;}
   };
   try{await action({...ctx,capture});}catch(e){try{await capture("failure",{error:String(e).slice(0,1200)});}catch(shotError){steps.push({label:"failure screenshot unavailable",error:String(shotError).slice(0,500)});}throw e;}
  },diagnostics);report.status="passed";
 }catch(e){report.error=String(e).slice(0,1800);throw e;}
 finally{
  report.durationMs=Math.round(performance.now()-started);
  if(dir){
   writeFileSync(join(dir,"report.json"),JSON.stringify(report,null,2));
   writeFileSync(join(dir,"report.html"),'<!doctype html><meta charset="utf-8"><title>'+esc(name)+'</title><style>body{font:15px system-ui;max-width:1100px;margin:30px auto;padding:20px}img{width:100%;border:1px solid #ccc}pre{white-space:pre-wrap;background:#eee;padding:12px}section{margin:24px 0}</style><h1>'+esc(name)+' — '+esc(report.status)+'</h1><p>Offline fixture · '+esc(report.browser)+' · '+esc(report.sourceSha)+'</p><pre>'+esc(JSON.stringify({...report,steps:undefined},null,2))+'</pre>'+steps.map(s=>'<section><h2>'+esc(s.label)+'</h2><pre>'+esc(JSON.stringify(s,null,2))+'</pre>'+(s.screenshot?'<img src="'+esc(s.screenshot)+'" alt="'+esc(s.label)+'">':'')+'</section>').join(""));
  }
 }
}
export function labDriver(ctx){
 const {call,evaluate}=ctx;
 const attr=(n,k,v)=>{const a=n.attributes??[];for(let i=0;i<a.length;i+=2)if(a[i]===k&&(v===undefined||a[i+1]===v))return true;return false;};
 const all=async(k,v)=>{const {result:{root}}=await call("DOM.getDocument",{depth:-1,pierce:true});const stack=[root],out=[];while(stack.length){const n=stack.pop();if(attr(n,k,v))out.push(n);stack.push(...(n.children??[]),...(n.shadowRoots??[]));}return out;};
 const node=async(k,v)=>(await all(k,v))[0]??null;
 const wait=async(fn,label)=>{for(let i=0;i<240;i++){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,40));}throw Error("Lab timeout: "+label);};
 const geometry=async n=>{
  const {result}=await call("DOM.resolveNode",{backendNodeId:n.backendNodeId});
  const objectId=result.object.objectId;
  try{const r=await call("Runtime.callFunctionOn",{objectId,functionDeclaration:"function(){const r=this.getBoundingClientRect(),c=getComputedStyle(this);return {x:r.x,y:r.y,w:r.width,h:r.height,color:c.color,background:c.backgroundColor,clientWidth:this.clientWidth,scrollWidth:this.scrollWidth,clientHeight:this.clientHeight,scrollHeight:this.scrollHeight};}",returnByValue:true});return r.result.result.value;}
  finally{await call("Runtime.releaseObject",{objectId});}
 };
 async function click(k,v){
  const pt=await wait(async()=>{
   const n=await node(k,v);if(!n||attr(n,"disabled"))return null;
   try{await call("DOM.scrollIntoViewIfNeeded",{backendNodeId:n.backendNodeId});const g=await geometry(n);const again=await node(k,v);if(again?.backendNodeId!==n.backendNodeId||!g||g.w<=0||g.h<=0)return null;
    const x=g.x+g.w/2,y=g.y+g.h/2;
    const hit=await call("DOM.getNodeForLocation",{x:Math.round(x),y:Math.round(y),includeUserAgentShadowDOM:true});
    // Browser may return a nested SVG/text node; use the actual event outcome as the assertion.
    if(!hit.result.backendNodeId)return null;return {x,y};
   }catch(e){if(/node|box model|object|location/i.test(String(e)))return null;throw e;}
  },"click "+k+"="+v);
  await call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...pt});await call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...pt});
 }
 async function fill(k,v,value){await click(k,v);await call("Input.dispatchKeyEvent",{type:"keyDown",key:"a",code:"KeyA",windowsVirtualKeyCode:65,modifiers:process.platform==="darwin"?4:2});await call("Input.dispatchKeyEvent",{type:"keyUp",key:"a",code:"KeyA",windowsVirtualKeyCode:65,modifiers:process.platform==="darwin"?4:2});await call("Input.insertText",{text:value});}
 async function bounds(k,v){return wait(async()=>{const n=await node(k,v);if(!n)return null;try{return await geometry(n);}catch(e){if(/Could not find node|No node with given id|Cannot find context|Could not find object/i.test(String(e)))return null;throw e;}},k+"="+v);}
 async function panelGeometry(){
  const panel=await bounds("data-xrh-panel","1"),vp=await evaluate("({w:innerWidth,h:innerHeight})");
  assert.ok(panel.x>=-1&&panel.y>=-1&&panel.x+panel.w<=vp.w+1&&panel.y+panel.h<=vp.h+1,"Panel outside viewport: "+JSON.stringify({panel,vp}));
  assert.ok(panel.h<=431&&panel.w>0&&panel.h>0,"Panel size");assert.ok(panel.scrollWidth<=panel.clientWidth+2,"Panel horizontal overflow");
  assert.equal(await evaluate('document.querySelectorAll("[data-xrh-search-assistant]").length'),1);
  return {panel,viewport:vp};
 }
 return {node,all,wait,click,fill,bounds,panelGeometry};
}
