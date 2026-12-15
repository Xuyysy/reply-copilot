import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source=fs.readFileSync(new URL("../content/notification-row-sizing.js",import.meta.url),"utf8");
function fixture({defer=false,horizontal=false}={}){
  const calls=[],cache=new Map([["r0",96],["r1",120]]);
  const v={options:{count:2,horizontal,getItemKey:i=>"r"+i},itemSizeCache:cache,resizeItem(i,h){calls.push([i,h]);if(!defer)cache.set("r"+i,h);}};
  const list={children:[],isConnected:true,__reactFiber$test:{memoizedProps:{virtualizer:v}}};
  const rows=[0,1].map(i=>({parentElement:list,hidden:false,normal:i===0?96:120,matches:s=>s==="li[data-index]",hasAttribute(){return this.hidden},getAttribute:()=>String(i),get offsetHeight(){return this.hidden?1:this.normal}}));
  list.children=rows;list.matches=s=>s==="ul";
  const tasks=[];let cb;const win={addEventListener(){}};win.top=win;
  vm.runInNewContext(source,{window:win,location:{pathname:"/notifications"},document:{documentElement:{},querySelectorAll:()=>rows.filter(r=>r.hidden)},MutationObserver:class{constructor(fn){cb=fn}observe(){}disconnect(){}},requestAnimationFrame:fn=>{tasks.push(fn);return tasks.length},cancelAnimationFrame(){}});
  const flush=()=>{while(tasks.length)tasks.shift()();};
  const mutate=()=>{cb([{type:"attributes"}]);flush();};
  flush();return {rows,list,calls,cache,mutate};
}
test("collapse, stable refresh, and restoration use measured row sizes",()=>{
  const {rows,calls,mutate}=fixture();rows[0].hidden=true;mutate();
  assert.deepEqual(calls,[[0,1]]);
  for(let i=0;i<20;i++)mutate();
  assert.deepEqual(calls,[[0,1]]);
  rows[0].hidden=false;mutate();
  assert.deepEqual(calls,[[0,1],[0,96]]);
});
test("deferred resize does not resubmit an identical measurement",()=>{
  const {rows,calls,cache,mutate}=fixture({defer:true});rows[0].hidden=true;mutate();
  for(let i=0;i<20;i++)mutate();
  assert.deepEqual(calls,[[0,1]]);
  cache.set("r0",1);mutate();
  rows[0].hidden=false;mutate();
  assert.deepEqual(calls,[[0,1],[0,96]]);
  for(let i=0;i<20;i++)mutate();assert.equal(calls.length,2);
});
test("unrelated or horizontal lists are not resized",()=>{
  const {rows,calls,mutate}=fixture({horizontal:true});rows[0].hidden=true;mutate();assert.equal(calls.length,0);
});
