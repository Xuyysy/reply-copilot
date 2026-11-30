import {validId} from "./model.js";
// Read-only same-origin transport for a platform-approved web interface.
// The approval and identity adapter are trusted extension code, never page/storage input.
// No copied client tokens, cookie reads, request interception, route discovery or retry.
const origins=new Set(["https://x.com","https://twitter.com","https://www.x.com","https://www.twitter.com"]);
const fail=code=>{throw Error(code)};
const validKey=v=>typeof v==="string"&&/^[A-Za-z0-9._-]{1,128}$/.test(v);
const MAX_BYTES=2*1024*1024;
function delay(ms,signal){
 if(signal?.aborted)return Promise.reject(Error("cancelled"));
 return new Promise((resolve,reject)=>{
  const cancel=()=>{clearTimeout(timer);signal?.removeEventListener("abort",cancel);reject(Error("cancelled"));};
  const timer=setTimeout(()=>{signal?.removeEventListener("abort",cancel);resolve();},ms);
  signal?.addEventListener("abort",cancel,{once:true});
 });
}
function validateApproval(a){
 if(a?.authorized!==true||!origins.has(a.origin)||typeof a.path!=="string"||!/^\/i\/api\/graphql\/[A-Za-z0-9_-]{8,100}\/SearchTimeline$/.test(a.path)||!Number.isInteger(a.minIntervalMs)||a.minIntervalMs<1800||a.minIntervalMs>90000||!Number.isInteger(a.maxPages)||a.maxPages<1||a.maxPages>12||!["strict","x-blue-absent-type-v1"].includes(a.verificationProfile??"strict"))fail("source_unavailable");
 const features=a.features??{};
 if(typeof features!=="object"||Array.isArray(features)||features===null||Object.keys(features).length>100||Object.entries(features).some(([k,v])=>!/^[a-z][a-z0-9_]{0,99}$/.test(k)||typeof v!=="boolean"))fail("invalid_context");
 return Object.freeze({origin:a.origin,path:a.path,minIntervalMs:a.minIntervalMs,maxPages:a.maxPages,verificationProfile:a.verificationProfile??"strict",features:Object.freeze({...features})});
}
async function readBody(response,signal){
 const type=response.headers.get("content-type")??"";
 if(!/^application\/(?:json|[^;\s]+\+json)(?:\s*;|$)/i.test(type))fail("schema_changed");
 const declared=response.headers.get("content-length");
 if(declared!==null&&Number(declared)>MAX_BYTES)fail("page_capacity");
 const reader=response.body?.getReader();if(!reader)fail("schema_changed");
 let size=0;const chunks=[];
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener("abort",cancel,{once:true});
 try{
  for(;;){if(signal.aborted)fail("cancelled");const {done,value}=await reader.read();if(signal.aborted)fail("cancelled");if(done)break;size+=value.byteLength;if(size>MAX_BYTES){cancel();fail("page_capacity");}chunks.push(value);}
 }finally{signal.removeEventListener("abort",cancel);reader.releaseLock();}
 const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
 try{return JSON.parse(new TextDecoder().decode(all));}catch{fail("schema_changed");}
}
export function createAuthorizedWebSource({approval,identify,subscribeIdentity,getOrigin,request=(url,options)=>globalThis.fetch(url,options),clock=Date.now,uuid=()=>globalThis.crypto.randomUUID(),wait=delay}={}){
 const spec=validateApproval(approval);
 if(![identify,subscribeIdentity,getOrigin,request,clock,uuid,wait].every(f=>typeof f==="function"))fail("invalid_context");
 let active=null,lastRequestAt=null,limitedUntil=0,accessBlocked=false;
 function guard(signal){if(signal?.aborted)fail("cancelled");if(getOrigin()!==spec.origin)fail("identity_changed");}
 async function identity({signal}={}){
  guard(signal);const i=await identify({signal});guard(signal);
  if(!validId(i?.ownerUserId)||!validKey(i?.accountSessionId))fail("owner_unverified");
  return {ownerUserId:i.ownerUserId,accountSessionId:i.accountSessionId};
 }
 async function connect({ownerUserId,signal}={}){
  if(accessBlocked)fail("forbidden");
  if(clock()<limitedUntil)fail("rate_limited");
  if(active)fail("source_error");
  const token={abort:new AbortController(),closed:false,pages:0,busy:false};active=token;
  function close(){if(token.closed)return;token.closed=true;token.abort.abort();signal?.removeEventListener("abort",close);if(active===token)active=null;}
  token.close=close;signal?.addEventListener("abort",close,{once:true});
  try{
   if(signal?.aborted)fail("cancelled");
   const initial=await identity({signal:token.abort.signal});if(initial.ownerUserId!==ownerUserId)fail("identity_changed");
   const binding=Object.freeze({ownerUserId,sessionId:uuid()});if(!validKey(binding.sessionId))fail("invalid_context");
   async function check(s){
    if(token.closed||token.abort.signal.aborted||active!==token||s?.aborted)fail("cancelled");
    const current=await identity({signal:s});
    if(token.closed||token.abort.signal.aborted||active!==token||s?.aborted)fail("cancelled");
    if(current.ownerUserId!==initial.ownerUserId||current.accountSessionId!==initial.accountSessionId)fail("identity_changed");
    return binding;
   }
   async function search(a){
    if(token.busy)fail("source_error");token.busy=true;
    const controller=new AbortController(),abort=()=>controller.abort(),s=controller.signal;
    a?.signal?.addEventListener("abort",abort,{once:true});token.abort.signal.addEventListener("abort",abort,{once:true});
    try{
     if(a?.signal?.aborted||token.abort.signal.aborted)abort();
     await check(s);
     if(a.ownerUserId!==binding.ownerUserId||a.sessionId!==binding.sessionId||a.sort!=="latest"||typeof a.query!=="string"||!a.query.trim()||a.query.length>400||!(a.cursor===null||typeof a.cursor==="string"&&a.cursor.length>0&&a.cursor.length<=2048))fail("invalid_context");
     if(token.pages>=spec.maxPages)fail("page_limit");
     if(accessBlocked)fail("forbidden");if(clock()<limitedUntil)fail("rate_limited");
     if(lastRequestAt!==null){const remaining=spec.minIntervalMs-(clock()-lastRequestAt);if(remaining>0)await wait(remaining,s);}
     await check(s);if(accessBlocked)fail("forbidden");if(clock()<limitedUntil)fail("rate_limited");
     const url=new URL(spec.path,spec.origin),variables={rawQuery:a.query,product:"Latest",querySource:"typed_query",count:20};
     if(a.cursor!==null)variables.cursor=a.cursor;
     url.searchParams.set("variables",JSON.stringify(variables));
     url.searchParams.set("features",JSON.stringify(spec.features));
     const context={...binding,query:a.query,cursor:a.cursor,sort:"latest"};
     lastRequestAt=clock();token.pages++;
     const response=await request(url.href,{method:"GET",credentials:"same-origin",redirect:"error",cache:"no-store",headers:{accept:"application/json"},signal:s});
     await check(s);
     if(!response||!Number.isInteger(response.status)||typeof response.headers?.get!=="function")fail("source_error");
     if(response.redirected||response.url&&new URL(response.url).origin!==spec.origin){accessBlocked=true;fail("forbidden");}
     if(response.headers.get("cf-mitigated")==="challenge"){accessBlocked=true;return {...context,status:403,challenge:true};}
     if(response.status===401||response.status===403)accessBlocked=true;
     if(response.status===429||response.headers.get("x-rate-limit-remaining")==="0"){
      const retry=response.headers.get("retry-after"),seconds=retry!==null&&/^\d+$/.test(retry)?Number(retry)*1000:0,date=retry?Date.parse(retry):NaN;
      const reset=Number(response.headers.get("x-rate-limit-reset"))*1000;
      limitedUntil=Math.max(limitedUntil,clock()+60000,Number.isFinite(seconds)?clock()+seconds:Infinity,Number.isFinite(date)?date:0,Number.isFinite(reset)?reset:0);
     }
     if(response.status!==200)return {...context,status:response.status};
     const body=await readBody(response,s);await check(s);
     return {...context,status:200,body};
    }catch(e){close();throw e;}finally{a?.signal?.removeEventListener("abort",abort);token.abort.signal.removeEventListener("abort",abort);token.busy=false;}
   }
   return Object.freeze({binding,transport:Object.freeze({identify:({signal:s}={})=>check(s??token.abort.signal),search}),close});
  }catch(e){close();throw e;}
 }
 return Object.freeze({accepted:true,verificationProfile:spec.verificationProfile,maxPages:spec.maxPages,identify:identity,connect,subscribeIdentity(listener){return subscribeIdentity(()=>{active?.close();listener();});}});
}
