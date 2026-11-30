import {DISCOVERY_ENABLED_KEY,DISCOVERY_LANGUAGE_KEY,DISCOVERY_TOPICS_KEY,RELATIONSHIP_ENABLED_KEY,normalizeDiscoveryLanguage,normalizeDiscoveryTopics} from "./preference.js";
const GET="XRH_DISCOVERY_PREFERENCES_GET_V1",CHANGED="XRH_DISCOVERY_PREFERENCES_CHANGED_V1";
const KEYS=[DISCOVERY_ENABLED_KEY,DISCOVERY_LANGUAGE_KEY,DISCOVERY_TOPICS_KEY,RELATIONSHIP_ENABLED_KEY];
function isX(value){try{const u=new URL(value);return ["https://x.com","https://twitter.com"].includes(u.origin)&&!u.username&&!u.password;}catch{return false;}}
function normalize(value){return {enabled:value?.enabled===true,language:normalizeDiscoveryLanguage(value?.language),topics:normalizeDiscoveryTopics(value?.topics),relationships:value?.relationships!==false};}
// Staging worker only. Never relax TRUSTED_CONTEXTS or allow generic storage reads/writes.
export function registerDiscoveryPreferenceBridge(api){
 const onMessage=(message,sender,respond)=>{
  if(message?.type!==GET)return false;
  if(sender?.id!==api.runtime.id||sender.frameId!==0||!Number.isInteger(sender.tab?.id)||!isX(sender.url)){respond({ok:false});return false;}
  void api.storage.local.get(KEYS).then(v=>respond({ok:true,settings:normalize({enabled:v[KEYS[0]],language:v[KEYS[1]],topics:v[KEYS[2]],relationships:v[KEYS[3]]})}),()=>respond({ok:false}));
  return true;
 };
 const onChanged=(changes,area)=>{
  if(area!=="local"||!KEYS.some(k=>Object.hasOwn(changes,k)))return;
  // Chrome can withhold Tab.url without tabs permission. Send constant invalidation only.
  void api.tabs.query({}).then(tabs=>Promise.allSettled(tabs.filter(t=>Number.isInteger(t.id)&&(!t.url||isX(t.url))).map(t=>api.tabs.sendMessage(t.id,{type:CHANGED},{frameId:0})))).catch(()=>{});
 };
 api.runtime.onMessage.addListener(onMessage);api.storage.onChanged.addListener(onChanged);
 return ()=>{api.runtime.onMessage.removeListener(onMessage);api.storage.onChanged.removeListener(onChanged);};
}
// Content world: no chrome.storage calls. Coalesced read-only snapshot and revision fencing.
export function createContentDiscoveryPreferences(api){
 let revision=0,pending=null;
 const listeners=new Set();
 function snapshot(){
  if(!pending){
   const task=Promise.resolve().then(()=>api.runtime.sendMessage({type:GET})).then(r=>{
    if(r?.ok!==true)throw Error("preference_unavailable");
    return normalize(r.settings);
   });
   pending=task;
   const clear=()=>{if(pending===task)pending=null;};task.then(clear,clear);
  }
  return pending;
 }
 function refresh(sub){
  const current=revision;
  void snapshot().then(v=>{if(listeners.has(sub)&&current===revision)sub.listener(v[sub.key]);},()=>{if(listeners.has(sub)&&current===revision)sub.listener(sub.fallback);});
 }
 function changed(message,sender){
  if(message?.type!==CHANGED||sender?.id!==api.runtime.id||sender.tab)return;
  revision++;pending=null;for(const sub of [...listeners])refresh(sub);
 }
 function field(key,fallback){
  return {async read(){const current=revision;const value=await snapshot();if(current!==revision)throw Error("preference_changed");return value[key];},subscribe(listener){
   if(!listeners.size)api.runtime.onMessage.addListener(changed);
   const sub={key,fallback,listener};listeners.add(sub);refresh(sub);
   return ()=>{listeners.delete(sub);if(!listeners.size){api.runtime.onMessage.removeListener(changed);revision++;pending=null;}};
  }};
 }
 return {enabled:field("enabled",false),language:field("language","all"),topics:field("topics",[]),relationships:field("relationships",false)};
}
