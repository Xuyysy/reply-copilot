import {createDiscoveryPreference,createDiscoveryLanguagePreference,createDiscoveryTopicsPreference} from "./preference.js";
import {buildSearchPlan} from "./query-plan.js";
import {mountDiscoveryHome} from "./home.js";
import {locateNativeHome,subscribeNativeHome} from "./native-home.js";
import {openDiscoveryRepository} from "./repository.js";
import {createDiscoveryController} from "./controller.js";
import {createDiscoveryProvider} from "./provider.js";
import {createAuthorizedWebSource} from "./web-source.js";
// Composition root for an explicitly accepted, trusted source. Not registered
// against X until that source exists; no page/storage-supplied readiness.
export async function mountDiscoveryRuntime({win,chromeApi,source,clock=Date.now,repositoryFactory=openDiscoveryRepository,onStatus=()=>{},preferences=null}={}){
 if(source?.accepted!==true)return ()=>{};
 if(!win?.document||!chromeApi||!["identify","connect","subscribeIdentity"].every(k=>typeof source[k]==="function"))throw Error("invalid_source_contract");
 let repository=null,opening=null,disposed=false;
 // Mount before touching IndexedDB. Share one lazy open, retry failures, and
 // close late success after disposal without starting work.
 async function getRepository(){
  if(disposed)throw Error("cancelled");
  if(repository)return repository;
  if(!opening)opening=Promise.resolve().then(()=>repositoryFactory(win.indexedDB,{clock})).catch(()=>{throw Error("storage_unavailable");}).then(value=>{
   if(disposed){value.close();throw Error("cancelled");}
   repository=value;return value;
  }).finally(()=>{opening=null;});
  return opening;
 }
 const tasks=new Set();
 const prefs=preferences??{enabled:createDiscoveryPreference(chromeApi),language:createDiscoveryLanguagePreference(chromeApi),topics:createDiscoveryTopicsPreference(chromeApi)};
 const disposeHome=mountDiscoveryHome({document:win.document,sourceReady:true,onStatus,preference:prefs.enabled,languagePreference:prefs.language,topicsPreference:prefs.topics,
  locateHome:()=>locateNativeHome(win.document,win.location.href),subscribeNavigation:listener=>subscribeNativeHome(win,listener),subscribeIdentity:listener=>source.subscribeIdentity(listener),
  getPlan:async({language})=>{const topics=await prefs.topics.read();return buildSearchPlan(topics,{language});},
  createController:async onState=>{
   const repository=await getRepository();
   const c=createDiscoveryController({repository,maxPages:Math.min(6,source.maxPages??6),identify:async options=>(await source.identify(options))?.ownerUserId,providerFactory:async({ownerUserId,signal})=>{
    const connection=await source.connect({ownerUserId,signal});
    if(signal.aborted||connection?.binding?.ownerUserId!==ownerUserId){connection?.close?.();throw Error(signal.aborted?"cancelled":"identity_changed");}
    let p;try{p=createDiscoveryProvider({transport:connection.transport,binding:connection.binding,verificationProfile:source.verificationProfile??"strict",maxPages:source.maxPages??12,clock});}catch(e){connection?.close?.();throw e;}
    let closed=false;
    return {identify:p.identify,readPage:p.readPage,close(){if(closed)return;closed=true;p.close();try{connection.close?.();}catch{}}};
   },clock,onState});
   return {refresh:(...args)=>{const task=c.refresh(...args);tasks.add(task);task.then(()=>tasks.delete(task),()=>tasks.delete(task));return task;},setEnabled:value=>{const task=c.setEnabled(value);tasks.add(task);task.then(()=>tasks.delete(task),()=>tasks.delete(task));return task;}};
  },clock});
 return async()=>{if(disposed)return;disposed=true;disposeHome();await Promise.allSettled([...tasks]);repository?.close();};
}

 // Entry for the reviewed, platform-approved composition. The caller supplies
 // the actual approved route, identity/session binding, and any authorized
 // request capability. No default live registration or credential handling.
export function mountAuthorizedWebDiscovery({win,chromeApi,approval,identify,subscribeIdentity,request,clock=Date.now,onStatus=()=>{},preferences=null}={}){
 const source=createAuthorizedWebSource({approval,identify,subscribeIdentity,request,getOrigin:()=>win.location.origin,clock});
 return mountDiscoveryRuntime({win,chromeApi,source,clock,onStatus,preferences});
}
