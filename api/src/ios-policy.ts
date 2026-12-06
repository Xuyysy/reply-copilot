import type { Env } from "./types";
import { ApiFailure } from "./types";

// Development-only explicit opt-in. A public page origin is not identity.
const ORIGINS=new Set(["https://x.com","http://127.0.0.1:18765"]);
const allowedOrigin=(request:Request)=>ORIGINS.has(request.headers.get("Origin")||"");
const UUID="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const routes: Record<string,{method:string;action:string}> = {
  "/v1/ios/device-code":{method:"POST",action:"issue"},
  "/v1/ios/exchange":{method:"POST",action:"exchange"},
  "/v1/ios/me":{method:"GET",action:"me"},
  "/v1/ios/entitlements":{method:"GET",action:"entitlements"},
  "/v1/ios/auth/logout":{method:"POST",action:"logout"},
  "/v1/ios/ai/generate":{method:"POST",action:"generate"},
  "/v1/ios/ai/requests/active":{method:"GET",action:"active"}
};
const requestRoute=new RegExp("^/v1/ios/ai/requests/("+UUID+")(/delivered|/abandon)?$","i");
export function isIosPath(request:Request):boolean {
  return new URL(request.url).pathname.startsWith("/v1/ios/");
}
export function iosRoute(request:Request,method=request.method):{action:string;id?:string}|null{
  const u=new URL(request.url);
  if(u.search||u.hash)return null;
  const item=Object.prototype.hasOwnProperty.call(routes,u.pathname)?routes[u.pathname]:null;
  if(item&&item.method===method)return {action:item.action};
  const m=u.pathname.match(requestRoute);
  if(!m||!u.pathname.startsWith("/v1/ios/ai/requests/"))return null;
  if(!m[2]&&method==="GET")return {action:"recover",id:m[1]};
  if(m[2]==="/delivered"&&method==="POST")return {action:"ack",id:m[1]};
  if(m[2]==="/abandon"&&method==="POST")return {action:"abandon",id:m[1]};
  return null;
}
function enabled(env:Env,request:Request):boolean{
  const u=new URL(request.url);
  return env.IOS_MVP_ENABLED==="1"&&env.ENVIRONMENT==="development"&&env.AI_MODE==="mock"&&
    (u.hostname==="127.0.0.1"||u.hostname==="localhost")&&u.origin===env.API_ORIGIN;
}
export function iosCors(request:Request,env:Env):Record<string,string>{
  if(enabled(env,request)&&allowedOrigin(request)&&iosRoute(request)){
    return {"Access-Control-Allow-Origin":request.headers.get("Origin")!,"Vary":"Origin"};
  }
  return {};
}
export function requireIosRequest(request:Request,env:Env,action?:string){
  if(!enabled(env,request))throw new ApiFailure(404,"NOT_FOUND","接口不存在。");
  const route=iosRoute(request);
  if(!route||action&&route.action!==action)throw new ApiFailure(404,"NOT_FOUND","接口不存在。");
  if(!allowedOrigin(request)||request.headers.has("Cookie"))
    throw new ApiFailure(403,"ORIGIN_DENIED","请求来源无效。");
  if((route.action==="issue"||route.action==="exchange")&&request.headers.has("Authorization"))
    throw new ApiFailure(403,"AUTH_DENIED","请求凭据无效。");
  return route;
}
export function iosOptions(request:Request,env:Env):Response{
  const method=request.headers.get("Access-Control-Request-Method")||"";
  const route=iosRoute(request,method);
  const headers=(request.headers.get("Access-Control-Request-Headers")||"").split(",").map(h=>h.trim().toLowerCase()).filter(Boolean);
  const allowed=new Set(["content-type","authorization","idempotency-key"]);
  if(!enabled(env,request)||!route||!allowedOrigin(request)||request.headers.has("Cookie")||
    !headers.every(h=>allowed.has(h)))return new Response(null,{status:403});
  return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":request.headers.get("Origin")!,"Access-Control-Allow-Methods":method,
    "Access-Control-Allow-Headers":"Content-Type, Authorization, Idempotency-Key","Vary":"Origin, Access-Control-Request-Method, Access-Control-Request-Headers","Cache-Control":"no-store"}});
}
