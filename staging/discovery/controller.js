import {validId} from "./model.js";
import {collectDiscovery} from "./collect.js";
// Trusted extension caller injects verified identity, authorized provider and repository.
// No implicit data access, timer, UI registration or background fetch.
export function createDiscoveryController({repository,identify,provider,providerFactory=null,maxPages=6,clock=Date.now,onState=()=>{}}){
 let generation=0,active=null,enabled=false;
 const emit=(g,state)=>{if(g===generation)onState(Object.freeze(state));};
 async function retire(old){if(old){old.abort.abort();try{old.provider?.close?.();}catch{}if(old.session)try{await repository.end(old.session);}catch{}}}
 async function stop(){const g=++generation,old=active;active=null;emit(g,{status:enabled?"idle":"disabled",posts:[]});await retire(old);}
 async function setEnabled(value){if(typeof value!=="boolean")throw Error("invalid_preference");if(enabled===value)return;enabled=value;await stop();}
 async function refresh(plan,filterOptions={}){
  if(!enabled){emit(generation,{status:"disabled",posts:[]});return null;}
  const g=++generation,old=active,abort=new AbortController(),run={abort,session:null,provider:null};active=run;
  emit(g,{status:"loading",posts:[]});
  try{
   await retire(old);
   if(!enabled||g!==generation||abort.signal.aborted)throw Error("cancelled");
   if(!provider&&typeof providerFactory!=="function")throw Error("source_unavailable");
   const owner=await identify({signal:abort.signal});if(!validId(owner))throw Error("owner_unverified");
   const check=async()=>{if(!enabled||g!==generation||abort.signal.aborted)throw Error("cancelled");if(await identify({signal:abort.signal})!==owner)throw Error("identity_changed");if(!enabled||g!==generation||abort.signal.aborted)throw Error("cancelled");};
   await check();
   if(providerFactory){run.provider=await providerFactory({ownerUserId:owner,signal:abort.signal});await check();}
   const source=run.provider??provider;if(!source)throw Error("source_unavailable");
   run.session=await repository.begin(owner);await check();
   // Replace rather than merge: a failed or contradictory refresh never displays old results.
   await repository.clear(run.session);await check();
   const result=await collectDiscovery({provider:source,ownerUserId:owner,plan,clock,maxPages,signal:abort.signal,filterOptions});await check();
   await repository.replace(run.session,result,{signal:abort.signal});await check();
   const view=await repository.read(run.session,filterOptions);await check();
   emit(g,{status:"ready",ownerUserId:owner,posts:view?.posts??[],reason:result.reason,capturedAt:view?.capturedAt??null});return view;
  }catch(e){
   const known=["source_unavailable","owner_unverified","identity_changed","forbidden","unauthenticated","rate_limited","schema_changed","cancelled","stale_session","invalid_pagination","time_limit","page_limit","response_mismatch","page_capacity","conflicting_post_identity","operation_unavailable","service_unavailable","network_unavailable"];
   if(run.session)try{await repository.clear(run.session);}catch{}
   emit(g,{status:"blocked",posts:[],reason:known.includes(e?.message)?e.message:"source_error"});return null;
  }finally{try{run.provider?.close?.();}catch{}if(run.session)try{await repository.end(run.session);}catch{}if(active===run)active=null;}
 }
 return {refresh,stop,setEnabled,isEnabled:()=>enabled};
}
