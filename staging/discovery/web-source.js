import {validId} from "./model.js";
import {createDiscoverySessionClient} from "./session-client.js";
// Read-only same-origin transport for a platform-approved web interface.
// The approval and identity adapter are trusted extension code, never page/storage input.
// No copied client tokens, cookie reads, request interception, route discovery or retry.
const origins=new Set(["https://x.com","https://twitter.com","https://www.x.com","https://www.twitter.com"]);
const fail=code=>{throw Error(code)};
const validKey=v=>typeof v==="string"&&/^[A-Za-z0-9._-]{1,128}$/.test(v);
function delay(ms,signal){
 if(signal?.aborted)return Promise.reject(Error("cancelled"));
 return new Promise((resolve,reject)=>{
  const cancel=()=>{clearTimeout(timer);signal?.removeEventListener("abort",cancel);reject(Error("cancelled"));};
  const timer=setTimeout(()=>{signal?.removeEventListener("abort",cancel);resolve();},ms);
  signal?.addEventListener("abort",cancel,{once:true});
 });
}
function validateApproval(a){
 if(a?.authorized!==true||!origins.has(a.origin)||typeof a.path!=="string"||!/^\/i\/api\/graphql\/[A-Za-z0-9_-]{8,100}\/SearchTimeline$/.test(a.path)||!Number.isInteger(a.minIntervalMs)||a.minIntervalMs<1800||a.minIntervalMs>90000||!Number.isInteger(a.maxPages)||a.maxPages<1||a.maxPages>12||a.requestTimeoutMs!==undefined&&(!Number.isInteger(a.requestTimeoutMs)||a.requestTimeoutMs<250||a.requestTimeoutMs>12000)||!["strict","x-blue-absent-type-v1"].includes(a.verificationProfile??"strict"))fail("source_unavailable");
 const features=a.features??{};
 if(typeof features!=="object"||Array.isArray(features)||features===null||Object.keys(features).length>100||Object.entries(features).some(([k,v])=>!/^[a-z][a-z0-9_]{0,99}$/.test(k)||typeof v!=="boolean"))fail("invalid_context");
 return Object.freeze({origin:a.origin,path:a.path,minIntervalMs:a.minIntervalMs,maxPages:a.maxPages,requestTimeoutMs:a.requestTimeoutMs??12000,verificationProfile:a.verificationProfile??"strict",features:Object.freeze({...features})});
}
export function createAuthorizedWebSource({approval,identify,subscribeIdentity,getOrigin,request=(url,options)=>globalThis.fetch(url,options),clock=Date.now,uuid=()=>globalThis.crypto.randomUUID(),wait=delay}={}){
 const spec=validateApproval(approval);
 if(![identify,subscribeIdentity,getOrigin,request,clock,uuid,wait].every(f=>typeof f==="function"))fail("invalid_context");
 let active=null,lastRequestAt=null;
 const client=createDiscoverySessionClient({origin:spec.origin,path:spec.path,request,clock,requestTimeoutMs:spec.requestTimeoutMs});
 function guard(signal){if(signal?.aborted)fail("cancelled");if(getOrigin()!==spec.origin)fail("identity_changed");}
 async function identity({signal}={}){
  guard(signal);const i=await identify({signal});guard(signal);
  if(!validId(i?.ownerUserId)||!validKey(i?.accountSessionId))fail("owner_unverified");
  return {ownerUserId:i.ownerUserId,accountSessionId:i.accountSessionId};
 }
 async function connect({ownerUserId,signal}={}){
  client.assertAvailable();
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
     client.assertAvailable();
     if(lastRequestAt!==null){const remaining=spec.minIntervalMs-(clock()-lastRequestAt);if(remaining>0)await wait(remaining,s);}
     await check(s);client.assertAvailable();
     const url=new URL(spec.path,spec.origin),variables={rawQuery:a.query,product:"Latest",querySource:"typed_query",count:20};
     if(a.cursor!==null)variables.cursor=a.cursor;
     url.searchParams.set("variables",JSON.stringify(variables));
     url.searchParams.set("features",JSON.stringify(spec.features));
     const context={...binding,query:a.query,cursor:a.cursor,sort:"latest"};
     lastRequestAt=clock();token.pages++;
     const result=await client.read(url.href,{signal:s,verify:()=>check(s)});
     await check(s);
     return {...context,...result};
    }catch(e){close();throw e;}finally{a?.signal?.removeEventListener("abort",abort);token.abort.signal.removeEventListener("abort",abort);token.busy=false;}
   }
   return Object.freeze({binding,transport:Object.freeze({identify:({signal:s}={})=>check(s??token.abort.signal),search}),close});
  }catch(e){close();throw e;}
 }
 return Object.freeze({accepted:true,verificationProfile:spec.verificationProfile,maxPages:spec.maxPages,identify:identity,connect,subscribeIdentity(listener){return subscribeIdentity(()=>{active?.close();listener();});}});
}
