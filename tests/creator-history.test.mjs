import test from "node:test";import assert from "node:assert/strict";
import {cleanObservation,addObservations,observationStats,cohort,registerCreatorHistory,HISTORY_KEY,HISTORY_OBSERVE,HISTORY_OPEN,HISTORY_CLEAR,SESSION_KEY} from "../staging/insights/history.js";
const n=value=>({value,approx:false}),now=1800000000000,raw=(id,views)=>({id:String(id),createdAt:now-600000,views:n(views),likes:n(0),bookmarks:null,secret:"discard",text:"discard"});
test("creator history normalizes fields, keeps explicit zeros and bounded account-isolated snapshots",()=>{
 const row=cleanObservation(raw(1,28),now);assert.equal(row.point.likes.value,0);assert.equal(row.point.bookmarks,null);assert.equal(row.secret,undefined);assert.equal(row.point.text,undefined);
 let a=addObservations([],"alice",[raw(1,28)],now);a=addObservations(a.rows,"bob",[raw(1,50)],now);a=addObservations(a.rows,"alice",[raw(1,30)],now+1000);assert.equal(a.rows.length,2);assert.equal(a.rows.find(r=>r.owner==="alice").points.length,1);
 a=addObservations(a.rows,"alice",[raw(1,60)],now+600000);assert.equal(a.rows.find(r=>r.owner==="alice").points.length,2);assert.equal(addObservations(a.rows,"alice",[],now+31*86400000).rows.length,0);
});
test("creator trends require exact real intervals and rank comparable same-account samples",()=>{
 const a=[{at:now,views:n(28)},{at:now+300000,views:n(38)},{at:now+600000,views:n(58)}];assert.equal(observationStats(a).recent,4);assert.equal(observationStats(a).acceleration,.4);assert.equal(observationStats([{at:now,views:n(28)}]).recent,null);
 const selected={owner:"alice",id:"99",createdAt:now-600000},rows=Array.from({length:5},(_,i)=>({owner:"alice",id:String(i),createdAt:now-600000,points:[{at:now,views:n(10+i)}]}));assert.equal(cohort(rows,selected,{at:now,views:n(28)}).rank,1);assert.equal(cohort(rows.slice(1),selected,{at:now,views:n(28)}),null);
});
test("creator worker checks root route, default preference, disabled history and extension-only deletion",async()=>{
 let handler,pref={posts:true,history:true};const local={},session={},tabs=[];
 const storage=data=>({get:async k=>({[k]:data[k]}),set:async v=>Object.assign(data,v),remove:async k=>delete data[k]});
 const api={runtime:{id:"a".repeat(32),getURL:p=>"chrome-extension://"+"a".repeat(32)+"/"+p,onMessage:{addListener:f=>handler=f,removeListener(){}}},storage:{local:storage(local),session:storage(session)},tabs:{create:async t=>tabs.push(t)}};
 registerCreatorHistory(api,{settings:async()=>pref,path:"staging/insights/analytics.html"});const sender={id:api.runtime.id,frameId:0,tab:{id:1},url:"https://x.com/alice"},call=(m,s=sender)=>new Promise(resolve=>handler(m,s,resolve));
 assert.equal((await call({type:HISTORY_OBSERVE,owner:"bob",rows:[raw(1,28)]})).ok,false);
 assert.equal((await call({type:HISTORY_OBSERVE,owner:"alice",rows:[raw(1,28)]})).ok,true);assert.equal(local[HISTORY_KEY].length,1);
 pref.history=false;assert.equal((await call({type:HISTORY_OPEN,owner:"alice",row:raw(2,30)})).ok,true);assert.equal(local[HISTORY_KEY].length,1);assert.equal(tabs.length,1);assert.equal(Object.values(session[SESSION_KEY])[0].row.id,"2");
 assert.equal((await call({type:HISTORY_CLEAR})).ok,false);assert.equal((await call({type:HISTORY_CLEAR},{...sender,url:api.runtime.getURL("staging/insights/analytics.html")})).ok,true);assert.equal(local[HISTORY_KEY],undefined);
});
