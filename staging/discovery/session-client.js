// Independent, bounded read client for an explicitly configured authorized
// request capability. No token acquisition, private route discovery, retry,
// alternate origin, or bypass after denial. Never log URLs, bodies or headers.
// Error taxonomy inspired by Xplore (MIT, pinned 2e1d175), implemented here.
const fail=code=>{throw Error(code)};
const MAX_BYTES=2*1024*1024;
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

export function createDiscoverySessionClient({origin,path,request,clock=Date.now}={}){
 if(!["https://x.com","https://twitter.com","https://www.x.com","https://www.twitter.com"].includes(origin)||typeof path!=="string"||!/^\/i\/api\/graphql\/[A-Za-z0-9_-]{8,100}\/SearchTimeline$/.test(path)||typeof request!=="function"||typeof clock!=="function")fail("invalid_context");
 let blocked=null,limitedUntil=0;
 function assertAvailable(){if(blocked)fail(blocked);if(clock()<limitedUntil)fail("rate_limited");}
 function cooldown(headers){
  const retry=headers.get("retry-after"),seconds=retry!==null&&/^\d+$/.test(retry)?Number(retry)*1000:0,date=retry?Date.parse(retry):NaN;
  const reset=Number(headers.get("x-rate-limit-reset"))*1000;
  limitedUntil=Math.max(limitedUntil,clock()+60000,Number.isFinite(seconds)?clock()+seconds:Infinity,Number.isFinite(date)?date:0,Number.isFinite(reset)?reset:0);
 }
 async function read(raw,{signal,verify=()=>{}}={}){
  assertAvailable();if(!signal||signal.aborted)fail("cancelled");
  let url;try{url=new URL(raw);}catch{fail("invalid_context");}
  if(url.origin!==origin||url.pathname!==path||url.username||url.password||url.hash)fail("invalid_context");
  let response;
  try{response=await request(url.href,{method:"GET",credentials:"same-origin",redirect:"error",cache:"no-store",headers:{accept:"application/json"},signal});}
  catch{if(signal.aborted)fail("cancelled");fail("network_unavailable");}
  if(signal.aborted)fail("cancelled");
  if(!response||!Number.isInteger(response.status)||typeof response.headers?.get!=="function")fail("source_error");
  // Record terminal access status before identity verification so a stale
  // callback cannot erase a real denial. No reading the denied body.
  if(response.redirected||response.url&&new URL(response.url).origin!==origin||response.headers.get("cf-mitigated")==="challenge"){blocked="forbidden";fail(blocked);}
  if(response.status===401){blocked="unauthenticated";fail(blocked);}
  if(response.status===403){blocked="forbidden";fail(blocked);}
  if(response.status===404||response.status===410){blocked="operation_unavailable";fail(blocked);}
  if(response.status===429||response.headers.get("x-rate-limit-remaining")==="0")cooldown(response.headers);
  if(response.status===429)fail("rate_limited");
  if([502,503,504].includes(response.status))fail("service_unavailable");
  if(response.status!==200)fail("source_error");
  await verify();if(signal.aborted)fail("cancelled");
  const body=await readBody(response,signal);await verify();if(signal.aborted)fail("cancelled");
  // Xplore recognizes GraphQL code 88 as a rate limit even with HTTP 200.
  // Do not publish partial data if any GraphQL error is present.
  if(Array.isArray(body?.errors)&&body.errors.length){
   if(body.errors.some(error=>error?.code===88)){cooldown(response.headers);fail("rate_limited");}
   fail("schema_changed");
  }
  return {status:200,body};
 }
 return Object.freeze({assertAvailable,read});
}
