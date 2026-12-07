// Fixed-environment iOS transport; never accepts an arbitrary URL or follows
// redirects. Local and Staging constructors have separate exact destinations.
const BASE="http://127.0.0.1:8787";
export const IOS_STAGING_API="https://api-staging.x-reply-helper.top";
export const IOS_STAGING_WEB="https://staging.x-reply-helper.top";
const UUID="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ID=new RegExp("^"+UUID+"$","i"),TOKEN=/^[a-f0-9]{64}$/;
const routes=new Map([
 ["/v1/extension/device-code",["POST","/v1/ios/device-code",false]],
 ["/v1/extension/exchange",["POST","/v1/ios/exchange",false]],
 ["/v1/me",["GET","/v1/ios/me",true]],
 ["/v1/auth/logout",["POST","/v1/ios/auth/logout",true]],
 ["/v1/ai/generate",["POST","/v1/ios/ai/generate",true]],
 ["/v1/ai/requests/active",["GET","/v1/ios/ai/requests/active",true]]
]);
const recover=new RegExp("^/v1/ai/requests/("+UUID+")(/display-outcome|/abandon)?$","i");
const fail=code=>Object.assign(new Error(code),{code});
function route(c){
 if(!c||typeof c.path!=="string")throw fail("INVALID_DESCRIPTOR");
 let r=routes.get(c.path);
 if(!r){
  const m=c.path.match(recover);
  if(m)r=[m[2]?"POST":"GET","/v1/ios/ai/requests/"+m[1]+(m[2]||""),true];
 }
 if(!r||c.method!==r[0]||(r[2]?!TOKEN.test(c.bearer||""):c.bearer!==undefined))throw fail("INVALID_DESCRIPTOR");
 if(c.idempotencyKey!==undefined&&(!ID.test(c.idempotencyKey)||c.body?.requestId!==c.idempotencyKey))throw fail("INVALID_DESCRIPTOR");
 if(c.method==="GET"&&c.body!==undefined)throw fail("INVALID_DESCRIPTOR");
 if(c.method==="POST"&&(!c.body||typeof c.body!=="object"||Array.isArray(c.body)))throw fail("INVALID_DESCRIPTOR");
 return r;
}
async function readJson(res){
 if(!res.headers.get("content-type")?.toLowerCase().startsWith("application/json")||!res.body)throw fail("TRANSPORT_UNCERTAIN");
 const reader=res.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let total=0,text="";
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>131072){await reader.cancel();throw fail("TRANSPORT_UNCERTAIN");}
   text+=decoder.decode(value,{stream:true});
  }
  text+=decoder.decode();
  const body=JSON.parse(text);
  if(!body||typeof body!=="object"||Array.isArray(body))throw fail("TRANSPORT_UNCERTAIN");
  return body;
 }finally{reader.releaseLock();}
}
export function createLocalIosTransport({origin=BASE,fetchImpl=globalThis.fetch}={}){
 if(origin!==BASE||typeof fetchImpl!=="function")throw fail("INVALID_FIXTURE_ORIGIN");
 return createTransport(BASE,fetchImpl,15000);
}
export function createStagingIosTransport({origin=IOS_STAGING_API,fetchImpl}={}){
 if(origin!==IOS_STAGING_API||typeof fetchImpl!=="function")throw fail("INVALID_STAGING_ORIGIN");
 // Model administration permits a 60s provider deadline. Allow bounded
 // overhead for admission, validation and settlement, but not unlimited I/O.
 return createTransport(IOS_STAGING_API,fetchImpl,75000);
}
function createTransport(base,fetchImpl,generateTimeout){
 return async command=>{
  const [,path,authenticated]=route(command),url=base+path;
  const headers=new Headers({Accept:"application/json"});
  if(authenticated)headers.set("Authorization","Bearer "+command.bearer);
  if(command.idempotencyKey)headers.set("Idempotency-Key",command.idempotencyKey);
  let body;
  if(command.method==="POST"){
   body=JSON.stringify(command.body);
   if(new TextEncoder().encode(body).length>24000)throw fail("INVALID_DESCRIPTOR");
   headers.set("Content-Type","application/json");
  }
  try{
   const response=await fetchImpl(url,{method:command.method,headers,body,mode:"cors",credentials:"omit",redirect:"error",
     referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(path==="/v1/ios/ai/generate"?generateTimeout:15000)});
   if(response.status!==200||response.redirected||response.url!==url)throw fail("TRANSPORT_UNCERTAIN");
   return await readJson(response);
  }catch{throw fail("TRANSPORT_UNCERTAIN");}
 };
}
