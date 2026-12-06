// Synthetic website session for the loopback iOS integration harness ONLY.
// Use Worker.fetch and the actual response contract, not the payment fixture's
// response wrapper or its pre-captured website credentials.
import {randomBytes,randomUUID,createHash,createHmac} from "node:crypto";
import {worker} from "./payment-v2.mjs";
export function localWebApproval(f){
 if(f.env.ENVIRONMENT!=="development"||f.env.API_ORIGIN!=="http://127.0.0.1:8787"||f.env.WEB_ORIGIN!=="http://127.0.0.1:5173"||f.env.AI_MODE!=="mock"||f.env.IOS_MVP_ENABLED!=="1")throw Error("Invalid local approval fixture");
 const token=randomBytes(32).toString("hex"),now=Date.now();
 f.sql.prepare("INSERT INTO sessions(id,token_hash,user_id,kind,created_at,expires_at) VALUES(?,?,'test-user','web',?,?)")
  .run(randomUUID(),createHash("sha256").update(token).digest("hex"),now,now+600000);
 const baseHeaders={"Content-Type":"application/json",Origin:f.env.WEB_ORIGIN,Cookie:"rc_session="+token,
  "X-Reply-Copilot-Action":"1","X-CSRF-Token":createHmac("sha256",f.env.AUTH_HASH_SECRET).update("csrf:"+token).digest("hex")};
 async function call(path,method,body,extra={}){
  const response=await worker.fetch(new Request(f.env.API_ORIGIN+path,{method,headers:{...baseHeaders,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}),f.env);
  return {status:response.status,payload:await response.json()};
 }
 async function identity(){
  const r=await call("/v1/me","GET",undefined);
  if(r.status!==200||r.payload?.user?.userId!=="test-user"||r.payload.user.status!=="active"||r.payload.user.emailVerified!==true)throw Error("Local website identity contract: "+r.status+" / "+(r.payload?.code||"unexpected-payload"));
  return r.payload.user;
 }
 return Object.freeze({
  identity,
  async approve(deviceCode){
   if(!/^[A-F0-9]{8}$/.test(deviceCode||""))throw Error("Invalid local approval code");
   const body={deviceCode};
   const anonymous=await call("/v1/extension/approve","POST",body,{Cookie:""});
   if(anonymous.status!==401)throw Error("Anonymous local approval was not rejected");
   const csrf=await call("/v1/extension/approve","POST",body,{"X-CSRF-Token":"invalid"});
   if(csrf.status!==403)throw Error("Invalid local approval CSRF was not rejected");
   const approved=await call("/v1/extension/approve","POST",body);
   if(approved.status!==200||approved.payload?.ok!==true)throw Error("Authenticated local approval: "+approved.status+" / "+(approved.payload?.code||"unexpected-payload"));
  }
 });
}
