import type {Env} from "./types";

export const IOS_ORIGIN="https://x.com";
const API="https://api-staging.x-reply-helper.top";
const WEB="https://staging.x-reply-helper.top";
export function iosPath(request:Request):boolean{
 const p=new URL(request.url).pathname;
 return p==="/v1/ios"||p.startsWith("/v1/ios/");
}
export function iosMethod(path:string):"GET"|"POST"|null{
 if(["/v1/ios/device-code","/v1/ios/exchange","/v1/ios/logout","/v1/ios/ai/generate"].includes(path))return "POST";
 if(path==="/v1/ios/me")return "GET";
 if(/^\/v1\/ios\/ai\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(path))return "GET";
 if(/^\/v1\/ios\/ai\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/display-outcome$/i.test(path))return "POST";
 return null;
}
export function iosEnabled(request:Request,env:Env):boolean{
 const u=new URL(request.url);
 return env.ENVIRONMENT==="staging"&&env.IOS_STAGING_ENABLED==="1"&&env.AI_VISIBLE_DELIVERY_SCHEMA_READY==="1"&&
 env.API_ORIGIN===API&&env.WEB_ORIGIN===WEB&&u.origin===API&&!u.search&&!u.hash;
}
export function iosAllowed(request:Request,env:Env):boolean{
 const path=new URL(request.url).pathname,method=iosMethod(path);
 if(!iosEnabled(request,env)||!method||request.headers.get("Origin")!==IOS_ORIGIN||request.headers.has("Cookie"))return false;
 if(request.method==="OPTIONS"){
  const headers=(request.headers.get("Access-Control-Request-Headers")||"").toLowerCase().split(",").map(s=>s.trim()).filter(Boolean);
  return request.headers.get("Access-Control-Request-Method")===method&&headers.every(h=>["content-type","authorization","idempotency-key"].includes(h));
 }
 if(request.method!==method)return false;
 if(["/v1/ios/device-code","/v1/ios/exchange"].includes(path)&&request.headers.has("Authorization"))return false;
 return true;
}
