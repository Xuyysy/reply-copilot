import test from "node:test";
import assert from "node:assert/strict";
import {createDiscoveryPreference,DISCOVERY_ENABLED_KEY,createDiscoveryLanguagePreference,DISCOVERY_LANGUAGE_KEY,createDiscoveryTopicsPreference,parseDiscoveryTopics} from "../staging/discovery/preference.js";
import {createDiscoveryController} from "../staging/discovery/controller.js";
import {buildSearchPlan} from "../staging/discovery/query-plan.js";
const plan=buildSearchPlan([["AI"]]);
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fakeChrome(initial={}){
 const data={...initial},listeners=new Set();
 return {storage:{local:{async get(key){return {[key]:data[key]}},async set(values){for(const [key,newValue] of Object.entries(values)){data[key]=newValue;for(const fn of listeners)fn({[key]:{newValue}},"local");}}},onChanged:{addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn)}}};
}
function repository(){let active=null,data=null;const check=s=>{if(s!==active)throw Error("stale_session")};return {async begin(ownerUserId){active={ownerUserId};return active},async end(s){if(s===active)active=null},async clear(s){check(s);data=null},async replace(s,r){check(s);data=r},async read(s){check(s);return {posts:data.candidates,capturedAt:1}}};}
const empty=a=>({ownerUserId:"10",query:a.query,cursor:a.cursor,terminal:true,nextCursor:null,records:[]});
test("default off, persists, rejects malformed values",async()=>{const p=createDiscoveryPreference(fakeChrome());assert.equal(await p.read(),false);await p.write(true);assert.equal(await p.read(),true);await p.write(false);assert.equal(await p.read(),false);await assert.rejects(()=>p.write("true"),/invalid_preference/);assert.equal(await createDiscoveryPreference(fakeChrome({[DISCOVERY_ENABLED_KEY]:"true"})).read(),false);});
test("subscription does not overwrite new preference with stale initial read",async()=>{const gate=deferred(),api=fakeChrome(),events=[];api.storage.local.get=()=>gate.promise;const unsub=createDiscoveryPreference(api).subscribe(v=>events.push(v));await api.storage.local.set({[DISCOVERY_ENABLED_KEY]:true});gate.resolve({[DISCOVERY_ENABLED_KEY]:false});await new Promise(r=>setImmediate(r));assert.deepEqual(events,[true]);unsub();await api.storage.local.set({[DISCOVERY_ENABLED_KEY]:false});assert.deepEqual(events,[true]);});
test("disabled makes no identity/provider calls; on does not fetch; off fences late reply",async()=>{const entered=deferred(),gate=deferred(),states=[];let reads=0,identities=0;const c=createDiscoveryController({repository:repository(),identify:async()=>{identities++;return "10"},provider:{identify:async()=>"10",readPage:async a=>{reads++;entered.resolve();await gate.promise;return empty(a)}},onState:s=>states.push(s)});await c.refresh(plan);assert.equal(reads,0);assert.equal(identities,0);await c.setEnabled(true);assert.equal(reads,0);const running=c.refresh(plan);await entered.promise;await c.setEnabled(false);gate.resolve();await running;assert.deepEqual(states.at(-1),{status:"disabled",posts:[]});await c.refresh(plan);assert.equal(reads,1);});
test("simultaneous refresh publishes only newest; stop clears visible state",async()=>{const calls=[],states=[];const c=createDiscoveryController({repository:repository(),identify:async()=>"10",provider:{identify:async()=>"10",readPage:async a=>{calls.push(a.query);return empty(a)}},onState:s=>states.push(s)});await c.setEnabled(true);const next=buildSearchPlan([["Agent"]]);await Promise.all([c.refresh(plan),c.refresh(next)]);assert.deepEqual(calls,[next[0].query]);assert.equal(states.filter(s=>s.status==="ready").length,1);await c.stop();assert.deepEqual(states.at(-1),{status:"idle",posts:[]});});

test("discovery language defaults to all; persists independently and rejects invalid settings",async()=>{
 const api=fakeChrome(),p=createDiscoveryLanguagePreference(api),enabled=createDiscoveryPreference(api),events=[];
 assert.equal(await p.read(),"all");const off=p.subscribe(v=>events.push(v));await new Promise(r=>setImmediate(r));
 await p.write("zh");await enabled.write(true);assert.equal(await createDiscoveryLanguagePreference(api).read(),"zh");
 await p.write("en");assert.equal(await p.read(),"en");assert.equal(await enabled.read(),true);
 await assert.rejects(()=>p.write("ja"),/invalid_preference/);await api.storage.local.set({[DISCOVERY_LANGUAGE_KEY]:"invalid"});assert.equal(await p.read(),"all");
 assert.deepEqual(events,["all","zh","en","all"]);off();await p.write("zh");assert.equal(events.length,4);
});
test("language applies to search hints and final collector selection even if source ignores hint",async()=>{
 const now=1795860000000;
 const make=(id,lang)=>({postId:id,author:{userId:String(Number(id)+100),handle:"example"+id,verificationType:"blue",isBlueVerified:true,observedAt:now},relationship:{ownerUserId:"10",authorUserId:String(Number(id)+100),following:false,evidence:"explicit_viewer_relationship",observedAt:now},kind:"original",text:"example",createdAt:now-1000,language:lang});
 const {collectDiscovery}=await import("../staging/discovery/collect.js");
 const provider={identify:async()=>"10",readPage:async a=>({...empty(a),records:[make("101","zh"),make("102","en"),make("103","zxx"),make("104",null)]})};
 for(const [language,expected] of [[null,["101","102","103","104"]],["zh",["101"]],["en",["102"]]]){
  const plan=buildSearchPlan([["AI"]],{language});
  assert.equal(plan[0].query.endsWith(language?"lang:"+language:"-filter:retweets"),true);
  const result=await collectDiscovery({provider,ownerUserId:"10",plan,clock:()=>now,filterOptions:{language}});
  assert.deepEqual(result.candidates.map(x=>x.postId),expected);
 }
});

test("user topic groups persist, normalize and reject search operators",async()=>{
 const api=fakeChrome(),p=createDiscoveryTopicsPreference(api);
 assert.deepEqual(await p.read(),[]);const value=parseDiscoveryTopics("AI， Agent\n创业");
 assert.deepEqual(value,[["AI","Agent"],["创业"]]);await p.write(value);
 assert.deepEqual(await createDiscoveryTopicsPreference(api).read(),value);
 for(const invalid of ["AI,","from:example","AI OR test, AND","a\nb\nc\nd\ne\nf\ng"])assert.throws(()=>parseDiscoveryTopics(invalid));
 await assert.rejects(()=>p.write([["lang:en"]]),/invalid_preference/);await p.write([]);assert.deepEqual(await p.read(),[]);
});
test("provider factory opens and closes one distinct connection on each refresh",async()=>{
 const connections=[],states=[];
 const c=createDiscoveryController({repository:repository(),identify:async()=>"10",providerFactory:async()=>{const state={closed:0};connections.push(state);return {identify:async()=>"10",readPage:async a=>{assert.equal(state.closed,0);return empty(a)},close(){state.closed++}}},onState:s=>states.push(s)});
 await c.setEnabled(true);assert.equal(connections.length,0);
 await c.refresh(plan);await c.refresh(plan);assert.equal(connections.length,2);assert.deepEqual(connections.map(s=>s.closed),[1,1]);assert.equal(states.filter(s=>s.status==="ready").length,2);
 await c.setEnabled(false);assert.equal(states.at(-1).status,"disabled");
});
