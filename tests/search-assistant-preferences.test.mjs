import test from "node:test";
import assert from "node:assert/strict";
import {registerSearchPreferences} from "../staging/search-assistant/preferences.js";
import {PRESETS,searchUrl} from "../staging/search-assistant/core.js";
const event=()=>{const handlers=new Set();return {handlers,addListener:f=>handlers.add(f),removeListener:f=>handlers.delete(f)};};
function fixture(){
 const area=()=>{const data={};return {data,async get(k){return Object.hasOwn(data,k)?{[k]:structuredClone(data[k])}:{};},async set(v){Object.assign(data,structuredClone(v));},async remove(k){delete data[k];}};};
 const api={runtime:{id:"extension",onMessage:event()},storage:{local:area(),session:area(),onChanged:event()},tabs:{onRemoved:event(),async query(){return []},async sendMessage(){}}};
 const stop=registerSearchPreferences(api),listener=[...api.runtime.onMessage.handlers][0];
 const sender={id:"extension",frameId:0,tab:{id:7},url:"https://x.com/home"};
 const call=(message,s=sender)=>new Promise(resolve=>{const r=listener(message,s,resolve);if(!r&&!message.type.startsWith("XRH_SEARCH_"))resolve(null);});
 return {api,call,sender,stop};
}
test("search preferences validate sender and preserve personalized configurations across serialized writes",async()=>{
 const {api,call,sender,stop}=fixture();
 try{
  assert.equal((await call({type:"XRH_SEARCH_GET_V1"},{...sender,frameId:1})).ok,false);
  assert.equal((await call({type:"XRH_SEARCH_GET_V1"},{...sender,url:"https://example.com/"})).ok,false);
  const a={kind:"save",item:{id:"a",name:"AI",filters:{keywords:"AI",relationship:"not-following"}}};
  const b={kind:"save",item:{id:"b",name:"Code",filters:{keywords:"code",hours:3}}};
  const replies=await Promise.all([call({type:"XRH_SEARCH_UPDATE_V1",action:a}),call({type:"XRH_SEARCH_UPDATE_V1",action:b})]);
  assert.ok(replies.every(x=>x.ok));
  let c=(await call({type:"XRH_SEARCH_GET_V1"})).config;assert.equal(c.uiLanguage,"zh");assert.deepEqual(c.saved.map(x=>x.id),["a","b"]);assert.equal(c.saved[0].filters.relationship,"not-following");
  await call({type:"XRH_SEARCH_UPDATE_V1",action:{kind:"move",id:"b",direction:-1}});
  await call({type:"XRH_SEARCH_UPDATE_V1",action:{kind:"prefs",collapsed:true,language:"en",uiLanguage:"en"}});
  c=(await call({type:"XRH_SEARCH_GET_V1"})).config;assert.deepEqual(c.saved.map(x=>x.id),["b","a"]);assert.equal(c.collapsed,true);assert.equal(c.language,"en");assert.equal(c.uiLanguage,"en");
  await call({type:"XRH_SEARCH_UPDATE_V1",action:{kind:"delete",id:"a"}});
  assert.equal((await call({type:"XRH_SEARCH_GET_V1"})).config.saved.length,1);
  assert.equal(Object.keys(api.storage.session.data).length,0);
 }finally{stop();}
});
test("relationship search session is exact-route, account and tab bound; stale state is removed",async()=>{
 const {api,call,sender,stop}=fixture(),filters=PRESETS[0].filters,url=searchUrl(filters);
 try{
  assert.equal((await call({type:"XRH_SEARCH_START_V1",filters,owner:null})).ok,false);
  assert.equal((await call({type:"XRH_SEARCH_START_V1",filters,owner:"viewer"})).url,url);
  const request={type:"XRH_SEARCH_ACTIVE_V1",owner:"viewer"};
  assert.equal((await call(request,{...sender,url,tab:{id:8}})).active,null);
  assert.equal((await call(request,{...sender,url})).active.owner,"viewer");
  assert.equal((await call({...request,owner:"other"},{...sender,url})).active,null);
  assert.deepEqual(api.storage.session.data,{});
  await call({type:"XRH_SEARCH_START_V1",filters,owner:"viewer"});
  assert.equal((await call(request,{...sender,url:url.replace("f=live","f=people")})).active,null);
  await call({type:"XRH_SEARCH_START_V1",filters,owner:"viewer"});
  const k=Object.keys(api.storage.session.data)[0];api.storage.session.data[k].at=Date.now()-1800001;
  assert.equal((await call(request,{...sender,url})).active,null);
  assert.deepEqual(api.storage.session.data,{});
  await call({type:"XRH_SEARCH_START_V1",filters,owner:"viewer"});
  await call({type:"XRH_SEARCH_START_V1",filters:{...filters,relationship:"all"},owner:"viewer"});
  assert.deepEqual(api.storage.session.data,{});
 }finally{stop();}
});
