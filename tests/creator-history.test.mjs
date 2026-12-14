import "fake-indexeddb/auto";
import Dexie from "dexie";
import test from "node:test";
import assert from "node:assert/strict";
import {cleanObservation,observationStats,cohort,registerCreatorHistory,HISTORY_KEY,HISTORY_REVISION,HISTORY_OBSERVE,HISTORY_OPEN,HISTORY_CLEAR,HISTORY_READ,SESSION_KEY} from "../staging/insights/history.js";
import {createCreatorStore,snapshotSlot} from "../staging/insights/history-db.js";
const n=value=>({value,approx:false}),now=Date.UTC(2026,0,1),day=86400000;
const raw=(id,views,createdAt=now-600000)=>({id:String(id),createdAt,views:n(views),likes:n(0),bookmarks:null,secret:"discard",text:"discard"});
const storage=data=>({get:async k=>({[k]:data[k]}),set:async v=>Object.assign(data,v),remove:async k=>delete data[k]});
function fixture(legacy=[]){
 const local={[HISTORY_KEY]:legacy},session={},tabs=[],api={runtime:{id:"a".repeat(32),getURL:p=>"chrome-extension://"+"a".repeat(32)+"/"+p,onMessage:{addListener(){},removeListener(){}}},storage:{local:storage(local),session:storage(session)},tabs:{create:async t=>tabs.push(t)}};
 const name="creator-test-"+crypto.randomUUID(),store=createCreatorStore(Dexie,api,{name});
 return {api,local,session,tabs,store,name,cleanup:async()=>{store.close();await Dexie.delete(name);}};
}
test("creator observations keep known zeros, discard non-metric data and use age-based buckets",()=>{
 const row=cleanObservation(raw(1,28),now);assert.equal(row.point.likes.value,0);assert.equal(row.point.bookmarks,null);assert.equal(row.secret,undefined);assert.equal(row.point.text,undefined);
 assert.match(snapshotSlot(now,now-600000),/^300000:/);assert.match(snapshotSlot(now,now-2*day),/^1800000:/);assert.match(snapshotSlot(now,now-10*day),/^7200000:/);assert.match(snapshotSlot(now,now-31*day),/^86400000:/);
});
test("Dexie migrates legacy observations exactly once, keeps old snapshots and account isolation",async()=>{
 const legacy=[{owner:"alice",id:"1",createdAt:now-600000,points:[cleanObservation(raw(1,28),now-300000).point,cleanObservation(raw(1,30),now).point]},{owner:"bob",id:"1",createdAt:now-600000,points:[cleanObservation(raw(1,50),now).point]}];
 const f=fixture(legacy);
 try{
  await f.store.initialize();assert.equal(f.local[HISTORY_KEY],undefined);
  let a=await f.store.read("alice","1");assert.deepEqual(a.selected.points.map(p=>p.views.value),[28,30]);assert.equal(a.rows.length,1);assert.equal((await f.store.read("bob","1")).selected.points[0].views.value,50);assert.equal(await f.store.read("carol","1"),null);
  f.local[HISTORY_KEY]=legacy;const reopened=createCreatorStore(Dexie,f.api,{name:f.name});
  try{await reopened.initialize();assert.equal((await reopened.read("alice","1")).selected.points.length,2);assert.equal(f.local[HISTORY_KEY],undefined);}finally{reopened.close();}
  await f.store.observe("alice",[raw(1,60)],now+600000);assert.equal((await f.store.read("alice","1")).selected.points.length,3);
  assert.equal((await f.store.read("alice","1")).selected.points.at(-1).bookmarks,null);assert.equal((await f.store.read("alice","1")).selected.points.at(-1).likes.value,0);
  await f.store.clear();assert.equal(await f.store.read("alice","1"),null);assert.equal(await f.store.read("bob","1"),null);
 }finally{await f.cleanup();}
});
test("Dexie preserves more than 250 posts and 48 points, queries same-age samples, prunes expired observations",async()=>{
 const f=fixture();
 try{
  for(let i=0;i<3;i++)await f.store.observe("alice",Array.from({length:100},(_,j)=>raw(1+i*100+j,10+j)),now);
  assert.equal((await f.store.read("alice","1")).rows.length,300);
  for(let i=1;i<=50;i++)await f.store.observe("alice",[raw(1,10+i)],now+i*300000);
  await f.store.observe("alice",[raw(1,61)],now+50*300000+1000);
  const a=await f.store.read("alice","1");assert.equal(a.selected.points.length,51);assert.equal(a.selected.points.at(-1).views.value,61);assert.ok(f.local[HISTORY_REVISION]);
  const early=await f.store.read("alice","2");assert.ok(early.comparison.samples>=5);
  await f.store.observe("bob",[raw(999,28,now-366*day)],now-366*day);
  await f.store.observe("alice",[raw(1,70)],now+day);
  assert.equal(await f.store.read("bob","999"),null);
 }finally{await f.cleanup();}
});
test("creator trends require exact real intervals and rank comparable same-account samples",()=>{
 const a=[{at:now,views:n(28)},{at:now+300000,views:n(38)},{at:now+600000,views:n(58)}];assert.equal(observationStats(a).recent,4);assert.equal(observationStats(a).acceleration,.4);assert.equal(observationStats([{at:now,views:n(28)}]).recent,null);
 const selected={owner:"alice",id:"99",createdAt:now-600000},rows=Array.from({length:5},(_,i)=>({owner:"alice",id:String(i),createdAt:now-600000,points:[{at:now,views:n(10+i)}]}));assert.equal(cohort(rows,selected,{at:now,views:n(28)}).rank,1);assert.equal(cohort(rows.slice(1),selected,{at:now,views:n(28)}),null);
});
test("creator worker fences extension-only read, account route, disabled history and deletion",async()=>{
 const f=fixture(),{api,store,local,session,tabs}=f;let handler,pref={posts:true,history:true};api.runtime.onMessage.addListener=fn=>handler=fn;
 const path="staging/insights/analytics.html";registerCreatorHistory(api,{store,settings:async()=>pref,path});const sender={id:api.runtime.id,frameId:0,tab:{id:1},url:"https://x.com/alice"},ext={...sender,url:api.runtime.getURL(path)},call=(m,s=sender)=>new Promise(resolve=>handler(m,s,resolve));
 try{
  assert.equal((await call({type:HISTORY_OBSERVE,owner:"bob",rows:[raw(1,28)]})).ok,false);
  assert.equal((await call({type:HISTORY_OBSERVE,owner:"alice",rows:[raw(1,28)]})).ok,true);assert.equal(local[HISTORY_KEY],undefined);assert.equal((await store.read("alice","1")).rows.length,1);
  pref.history=false;assert.equal((await call({type:HISTORY_OPEN,owner:"alice",row:raw(2,30)})).ok,true);assert.equal((await store.read("alice","1")).rows.length,1);assert.equal(tabs.length,1);
  const token=Object.keys(session[SESSION_KEY])[0];assert.equal(session[SESSION_KEY][token].row.id,"2");
  assert.equal((await call({type:HISTORY_READ,token,id:"2"})).ok,false);
  const detail=await call({type:HISTORY_READ,token,id:"2"},ext);assert.equal(detail.ok,true);assert.equal(detail.selected.points[0].views.value,30);assert.equal(detail.rows.length,1);
  assert.equal((await call({type:HISTORY_READ,token,id:"999"},ext)).ok,false);
  assert.equal((await call({type:HISTORY_CLEAR})).ok,false);assert.equal((await call({type:HISTORY_CLEAR},ext)).ok,true);
  assert.equal(await store.read("alice","1"),null);assert.equal((await call({type:HISTORY_READ,token,id:"2"},ext)).ok,false);
 }finally{await f.cleanup();}
});

test("creator detail opens with preview-only public counts, even when history is unavailable",async()=>{
 const f=fixture(),{api,store,session,tabs}=f;let handler,observed=0;
 api.runtime.onMessage.addListener=fn=>handler=fn;
 const path="staging/insights/analytics.html",broken={...store,observe:async()=>{observed++;throw Error("quota")},read:async()=>{throw Error("storage unavailable")}};
 registerCreatorHistory(api,{store:broken,settings:async()=>({posts:true,history:true}),path});
 const sender={id:api.runtime.id,frameId:0,tab:{id:1},url:"https://x.com/alice"},ext={...sender,url:api.runtime.getURL(path)},call=(m,s=sender)=>new Promise(resolve=>handler(m,s,resolve));
 try{
  const open=await call({type:HISTORY_OPEN,owner:"alice",row:{id:"1"},preview:{...raw(1,75),likes:n(0)}});
  assert.equal(open.ok,true);assert.equal(tabs.length,1);assert.equal(observed,0);
  const token=Object.keys(session[SESSION_KEY])[0];const detail=await call({type:HISTORY_READ,token,id:"1"},ext);
  assert.equal(detail.ok,true);assert.equal(detail.historyUnavailable,true);assert.equal(detail.preview.point.views.value,75);assert.equal(detail.preview.point.likes.value,0);
  assert.equal(detail.preview.point.secret,undefined);assert.equal(detail.selected.points[0].views,null);assert.equal(detail.comparison,null);
  const second=await call({type:HISTORY_OPEN,owner:"alice",row:raw(2,30),preview:raw(3,100)});
  assert.equal(second.ok,true);assert.equal(tabs.length,2);assert.equal(observed,1);
  const nextToken=Object.keys(session[SESSION_KEY])[1],next=await call({type:HISTORY_READ,token:nextToken,id:"2"},ext);assert.equal(next.preview,null);assert.equal(next.selected.points[0].views.value,30);
 }finally{await f.cleanup();}
});
