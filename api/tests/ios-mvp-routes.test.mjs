import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture, worker } from "./helpers/payment-v2.mjs";

function setup(){
 const f=fixture();Object.assign(f.env,{ENVIRONMENT:"development",API_ORIGIN:"http://127.0.0.1:8787",IOS_MVP_ENABLED:"1",AI_MODE:"mock"});
 f.DB.batch=async statements=>{f.sql.exec("BEGIN");try{const out=statements.map(s=>{
  if(/\bRETURNING\b/i.test(s.query)){const rows=f.sql.prepare(s.query).all(...s.args);return {results:rows,meta:{changes:rows.length}};}
  return {results:[],meta:{changes:Number(f.sql.prepare(s.query).run(...s.args).changes)}};
 });f.sql.exec("COMMIT");return out;}catch(e){f.sql.exec("ROLLBACK");throw e;}};
 const call=(path,{method="POST",body={},headers={},origin="https://x.com"}={})=>worker.fetch(new Request(f.env.API_ORIGIN+path,{method,headers:{Origin:origin,"Content-Type":"application/json",...headers},...(["GET","OPTIONS"].includes(method)?{}:{body:JSON.stringify(body)})}),f.env);
 const json=async(r,status=200)=>{const b=await r.json();assert.equal(r.status,status,JSON.stringify(b));return b;};
 const issue=async()=>json(await call("/v1/ios/device-code",{body:{deviceId:randomUUID()}}));
 const approve=async code=>{const r=await f.call("/v1/extension/approve",{body:{deviceCode:code}});assert.equal(r.status,200,JSON.stringify(r.body));};
 const exchange=async deviceToken=>json(await call("/v1/ios/exchange",{body:{deviceToken}}));
 const link=async()=>{const b=await issue();await approve(b.deviceCode);return exchange(b.deviceToken);};
 return {...f,call,json,issue,approve,exchange,link};
}
test("iOS routes opt-in, exact path/method/origin preflight and no cookie auth",async()=>{
 const f=setup();try{
  const pre=await f.call("/v1/ios/ai/generate",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type, idempotency-key"}});
  assert.equal(pre.status,204);assert.equal(pre.headers.get("Access-Control-Allow-Origin"),"https://x.com");assert.equal(pre.headers.get("Access-Control-Allow-Credentials"),null);
  for(const [path,opts,status] of [
    ["/v1/ios/device-code",{origin:"https://evil.invalid",body:{deviceId:randomUUID()}},403],
    ["/v1/ios/device-code",{headers:{Cookie:"rc_session="+"b".repeat(64)},body:{deviceId:randomUUID()}},403],
    ["/v1/ios/me",{method:"GET",headers:{Cookie:"rc_session="+"b".repeat(64)}},403],
    ["/v1/ios/me",{method:"GET"},401],
    ["/v1/ios/admin/users",{method:"GET"},404],
    ["/v1/ios/me?x=1",{method:"GET"},404],
    ["/v1/ios/me",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"GET","Access-Control-Request-Headers":"x-csrf-token"}},403],
    ["/v1/extension/device-code",{body:{deviceId:randomUUID()}},403]
  ])assert.equal((await f.call(path,opts)).status,status,path);
  f.env.IOS_MVP_ENABLED="0";assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,404);
  f.env.IOS_MVP_ENABLED="1";f.env.ENVIRONMENT="staging";f.env.API_ORIGIN="https://api-staging.example.test";assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,404);
 }finally{f.sql.close();}
});
test("iOS approved exchange is recoverable once and isolated from legacy credentials",async()=>{
 const f=setup();try{
  const b=await f.issue();
  assert.equal((await f.exchange(b.deviceToken)).status,"pending");
  await f.approve(b.deviceCode);
  const s=await f.exchange(b.deviceToken);assert.equal(s.status,"approved");
  assert.deepEqual(await f.exchange(b.deviceToken),s);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM sessions WHERE kind='extension'").get().n,1);
  const headers={Authorization:"Bearer "+s.accessToken};
  const me=await f.json(await f.call("/v1/ios/me",{method:"GET",headers}));assert.equal(me.user.userId,"test-user");
  assert.equal((await f.call("/v1/me",{method:"GET",headers})).status,401);
  const legacy=await f.json(await f.call("/v1/extension/device-code",{origin:f.env.EXTENSION_ORIGIN,body:{deviceId:randomUUID()}}));await f.approve(legacy.deviceCode);
  assert.equal((await f.call("/v1/ios/exchange",{body:{deviceToken:legacy.deviceToken}})).status,400);
  const chrome=await f.json(await f.call("/v1/extension/exchange",{origin:f.env.EXTENSION_ORIGIN,body:{deviceToken:legacy.deviceToken}}));
  assert.equal((await f.call("/v1/ios/me",{method:"GET",headers:{Authorization:"Bearer "+chrome.accessToken}})).status,401);
  assert.equal((await f.call("/v1/extension/exchange",{origin:f.env.EXTENSION_ORIGIN,body:{deviceToken:b.deviceToken}})).status,400);
  await f.json(await f.call("/v1/ios/auth/logout",{headers}));
  assert.equal((await f.call("/v1/ios/me",{method:"GET",headers})).status,401);
  assert.equal((await f.call("/v1/ios/exchange",{body:{deviceToken:b.deviceToken}})).status,400);
 }finally{f.sql.close();}
});
test("iOS local mock AI uses existing quota and delivery idempotency",async()=>{
 const f=setup();try{
  const s=await f.link(),headers={Authorization:"Bearer "+s.accessToken};
  const requestId=randomUUID(),body={requestId,post:{text:"Synthetic fixture",url:"https://x.com/example/status/123"},outputSchemaVersion:2};
  const before=f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance;
  const r=await f.json(await f.call("/v1/ios/ai/generate",{headers:{...headers,"Idempotency-Key":requestId},body}));
  assert.equal(r.requestId,requestId);assert.equal(typeof r.raw,"string");
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,before);
  const ack="/v1/ios/ai/requests/"+requestId+"/delivered";
  assert.equal((await f.json(await f.call(ack,{headers,body:{requestId}}))).alreadyConfirmed,false);
  assert.equal((await f.json(await f.call(ack,{headers,body:{requestId}}))).alreadyConfirmed,true);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,before-1);
 }finally{f.sql.close();}
});
