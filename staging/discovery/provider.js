import {validId} from "./model.js";
import {decodeSearchPage} from "./search-response.js";

// This adapter consumes a trusted, separately authorized transport supplied by
// the extension composition root. It does not acquire authorization, discover
// endpoints, access credentials or implement any network request.
const errors=new Set(["source_unavailable","owner_unverified","identity_changed","forbidden","unauthenticated","rate_limited","schema_changed","cancelled","time_limit","page_limit","invalid_context","response_mismatch","invalid_pagination","page_capacity","conflicting_post_identity","source_error","operation_unavailable","service_unavailable","network_unavailable"]);
const fail=code=>{throw Error(code)};
const safeError=e=>Error(errors.has(e?.message)?e.message:"source_error");
const validSession=v=>typeof v==="string"&&/^[a-zA-Z0-9._-]{1,128}$/.test(v);
function bounded(work,signal,ms){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(Error("cancelled"));return;}
  const aborter=new AbortController();let done=false,timer;
  const settle=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener("abort",cancel);fn(value);};
  const cancel=()=>{settle(reject,Error("cancelled"));aborter.abort();};
  signal?.addEventListener("abort",cancel,{once:true});
  timer=setTimeout(()=>{settle(reject,Error("time_limit"));aborter.abort();},ms);
  Promise.resolve().then(()=>{if(aborter.signal.aborted)fail("cancelled");return work(aborter.signal);}).then(v=>settle(resolve,v),e=>settle(reject,safeError(e)));
 });
}
export function createDiscoveryProvider({transport,binding,verificationProfile="strict",clock=Date.now,requestTimeoutMs=12000,maxSessionMs=90000,maxPages=12}={}){
 if(!transport||typeof transport.identify!=="function"||typeof transport.search!=="function"||!validId(binding?.ownerUserId)||!validSession(binding?.sessionId))fail("source_unavailable");
 if(!["strict","x-blue-absent-type-v1"].includes(verificationProfile))fail("invalid_context");
 if(!Number.isInteger(requestTimeoutMs)||requestTimeoutMs<1||requestTimeoutMs>12000||!Number.isInteger(maxSessionMs)||maxSessionMs<1||maxSessionMs>90000||!Number.isInteger(maxPages)||maxPages<1||maxPages>12)fail("invalid_context");
 const owner=binding.ownerUserId,session=binding.sessionId,started=clock(),lifetime=new AbortController();
 let closed=false,busy=false,pages=0;
 function close(){closed=true;lifetime.abort();}
 function guard(signal){if(signal?.aborted||closed)fail("cancelled");const elapsed=clock()-started;if(!Number.isFinite(elapsed)||elapsed<0||elapsed>=maxSessionMs)fail("time_limit");}
 function matches(value){if(value?.ownerUserId!==owner||value.sessionId!==session)fail("identity_changed");}
 async function invoke(work,signal){
  guard(signal);
  const request=new AbortController(),cancel=()=>request.abort();
  signal?.addEventListener("abort",cancel,{once:true});lifetime.signal.addEventListener("abort",cancel,{once:true});
  try{
   if(signal?.aborted||lifetime.signal.aborted)cancel();
   const value=await bounded(work,request.signal,Math.min(requestTimeoutMs,maxSessionMs-(clock()-started)));
   guard(signal);return value;
  }finally{signal?.removeEventListener("abort",cancel);lifetime.signal.removeEventListener("abort",cancel);}
 }
 async function verify(signal){const identity=await invoke(s=>transport.identify({signal:s}),signal);matches(identity);return owner;}
 async function operation(work){if(busy)fail("source_error");busy=true;try{return await work();}catch(e){close();throw safeError(e);}finally{busy=false;}}
 async function identify({signal}={}){return operation(()=>verify(signal));}
 async function readPage({ownerUserId,query,cursor=null,sort,signal}={}){
  return operation(async()=>{
   guard(signal);if(ownerUserId!==owner||typeof query!=="string"||!query.length||query.length>400||sort!=="latest"||!(cursor===null||typeof cursor==="string"&&cursor.length>0&&cursor.length<=2048))fail("invalid_context");
   if(pages>=maxPages)fail("page_limit");
   await verify(signal);
   const response=await invoke(s=>transport.search({ownerUserId:owner,sessionId:session,query,cursor,sort,signal:s}),signal);
   matches(response);
   if(response.query!==query||response.cursor!==cursor||response.sort!==sort)fail("response_mismatch");
   if(response.status===401)fail("unauthenticated");if(response.status===403||response.challenge===true)fail("forbidden");if(response.status===429)fail("rate_limited");if(response.status!==200)fail("source_error");
   await verify(signal);guard(signal);
   const result=decodeSearchPage(response.body,{ownerUserId:owner,query,cursor,observedAt:clock(),individualWithoutType:verificationProfile==="x-blue-absent-type-v1"});
   pages++;return result;
  });
 }
 return Object.freeze({identify,readPage,close});
}
