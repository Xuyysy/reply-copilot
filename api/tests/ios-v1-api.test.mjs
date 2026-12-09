import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {fixture,worker} from "./helpers/payment-v2.mjs";

// In-process Worker, memory SQLite and mock AI only. No external requests.
function setup(){
 const f=fixture();
 f.sql.exec(readFileSync(new URL("../sql-proposals/0033_ai_visible_delivery.sql",import.meta.url),"utf8"));
 Object.assign(f.env,{ENVIRONMENT:"staging",API_ORIGIN:"https://api-staging.x-reply-helper.top",WEB_ORIGIN:"https://staging.x-reply-helper.top",IOS_STAGING_ENABLED:"1",AI_VISIBLE_DELIVERY_SCHEMA_READY:"1",AI_MODE:"mock"});
 f.DB.batch=async statements=>{
  f.sql.exec("BEGIN");
  try{
   const results=statements.map(s=>{
    if(/\bRETURNING\b/i.test(s.query)){const rows=f.sql.prepare(s.query).all(...s.args);return {results:rows,meta:{changes:rows.length}};}
    return {results:[],meta:{changes:Number(f.sql.prepare(s.query).run(...s.args).changes)}};
   });
   f.sql.exec("COMMIT");return results;
  }catch(error){f.sql.exec("ROLLBACK");throw error;}
 };
 async function call(path,{method="POST",body={},token,origin="https://x.com",headers={}}={}){
  return worker.fetch(new Request(f.env.API_ORIGIN+path,{method,headers:{Origin:origin,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...headers},...(["GET","OPTIONS"].includes(method)?{}:{body:JSON.stringify(body)})}),f.env);
 }
 async function json(response,status=200){const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;}
 return {...f,call,json};
}
test("iOS API is disabled by default, limited to Staging and exact paths/origin without cookies",async()=>{
 const f=setup();try{
  const opts={method:"OPTIONS",headers:{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type"}};
  let r=await f.call("/v1/ios/ai/generate",opts);
  assert.equal(r.status,204);assert.equal(r.headers.get("Access-Control-Allow-Origin"),"https://x.com");assert.equal(r.headers.get("Access-Control-Allow-Credentials"),null);
  assert.equal((await f.call("/v1/ios/me",{method:"GET",origin:"https://example.invalid"})).status,403);
  assert.equal((await f.call("/v1/ios/me",{method:"GET",headers:{Cookie:"rc_session="+"b".repeat(64)}})).status,403);
  assert.equal((await f.call("/v1/ios/admin/users",{method:"GET"})).status,404);
  assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,401);
  f.env.IOS_STAGING_ENABLED="0";
  assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,404);
  f.env.IOS_STAGING_ENABLED="1";f.env.ENVIRONMENT="production";
  assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,404);
 }finally{f.sql.close();}
});
test("iOS binding shares the existing account and visible-v1 debit without legacy token reuse",async()=>{
 const f=setup();try{
  const issued=await f.json(await f.call("/v1/ios/device-code",{body:{deviceId:randomUUID()}}));
  const approved=await worker.fetch(new Request(f.env.API_ORIGIN+"/v1/extension/approve",{method:"POST",headers:{Origin:f.env.WEB_ORIGIN,Cookie:"rc_session="+"b".repeat(64),"Content-Type":"application/json","X-Reply-Copilot-Action":"1","X-CSRF-Token":await csrf()},body:JSON.stringify({deviceCode:issued.deviceCode})}),f.env);
  await f.json(approved);
  const linked=await f.json(await f.call("/v1/ios/exchange",{body:{deviceToken:issued.deviceToken}}));
  assert.equal(linked.status,"approved");const token=linked.accessToken;
  const me=await f.json(await f.call("/v1/ios/me",{method:"GET",token}));assert.equal(me.user.userId,"test-user");assert.equal(me.user.accountLabel,"v***@example.test");assert.equal(me.user.email,undefined);
  assert.equal((await f.call("/v1/me",{method:"GET",token,origin:f.env.EXTENSION_ORIGIN})).status,401);
  assert.equal((await f.call("/v1/extension/exchange",{body:{deviceToken:issued.deviceToken},origin:f.env.EXTENSION_ORIGIN})).status,400);
  const input={requestId:randomUUID(),post:{text:"Example post",url:"https://x.com/example/status/123"},outputSchemaVersion:2};
  assert.equal((await f.call("/v1/ios/ai/generate",{token,body:input})).status,400);
  const body={...input,deliveryProtocol:"visible-v1"};
  const result=await f.json(await f.call("/v1/ios/ai/generate",{token,body}));assert.equal(result.requestId,input.requestId);assert.equal(typeof result.raw,"string");
  const balance=()=>f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance;
  assert.equal(balance(),200);
  const receipt={requestId:input.requestId,eventType:"displayed",reason:"visible_candidate",surface:"inline"};
  const path="/v1/ios/ai/requests/"+input.requestId+"/display-outcome";
  for(let i=0;i<2;i++){const ack=await f.json(await f.call(path,{token,body:receipt}));assert.equal(ack.ok,true);assert.equal(ack.requestId,input.requestId);assert.equal(balance(),199);}
  await f.json(await f.call("/v1/ios/logout",{token}));
  assert.equal((await f.call("/v1/ios/me",{method:"GET",token})).status,401);
 }finally{f.sql.close();}
 async function csrf(){const {createHmac}=await import("node:crypto");return createHmac("sha256",f.env.AUTH_HASH_SECRET).update("csrf:"+"b".repeat(64)).digest("hex");}
});
