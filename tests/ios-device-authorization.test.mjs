import test from "node:test";
import assert from "node:assert/strict";
import {OfflineDeviceAuthorization} from "../userscript/phase1/offline-device-authorization.mjs";
const DEVICE="12345678-1234-4123-8123-123456789abc";
const CODE="ABCDEF12",DEV_TOKEN="a".repeat(64),SESSION="b".repeat(64);
function fixture(){
  let now=1700000000000;
  const c=new OfflineDeviceAuthorization({deviceId:DEVICE,clock:()=>now});
  const code=()=>({deviceCode:CODE,deviceToken:DEV_TOKEN,verificationUrl:"https://fixture.invalid/account?device_code="+CODE,expiresAt:new Date(now+600000).toISOString(),intervalSeconds:3});
  const approved=()=>({status:"approved",accessToken:SESSION,expiresAt:new Date(now+86400000).toISOString()});
  const tick=ms=>{now+=ms;};
  const start=()=>{const op=c.begin();c.acceptCode(op.op,code());tick(3000);return c.poll();};
  const review=()=>{const exchange=start();const id=c.acceptExchange(exchange.op,approved());c.acceptIdentity(id.op,{user:{userId:"fixture-user",status:"active",emailVerified:true}});};
  return {c,code,approved,tick,start,review};
}
test("device flow uses exact fixture descriptors and never exposes secrets in view",()=>{
  const {c,code,tick,approved}=fixture();const req=c.begin();
  assert.deepEqual(req.body,{deviceId:DEVICE});assert.equal(req.path,"/v1/extension/device-code");
  const view=c.acceptCode(req.op,code());assert.equal(view.deviceCode,CODE);assert.equal(view.verificationUrl,code().verificationUrl);
  assert.ok(!JSON.stringify(view).includes(DEV_TOKEN));assert.throws(()=>c.poll(),{code:"POLL_TOO_EARLY"});tick(3000);
  const poll=c.poll();assert.equal(poll.body.deviceToken,DEV_TOKEN);assert.throws(()=>c.poll(),{code:"NO_PENDING_BINDING"});
  const identity=c.acceptExchange(poll.op,approved());assert.equal(identity.path,"/v1/me");assert.equal(identity.bearer,SESSION);
  const review=c.acceptIdentity(identity.op,{user:{userId:"fixture-user",status:"active",emailVerified:true}});
  assert.equal(review.status,"identity-review");assert.ok(!JSON.stringify(review).includes(SESSION));assert.equal(c.confirmIdentity("fixture-user").status,"connected");
});
test("reject foreign or manipulated verification link",()=>{
  for(const verificationUrl of ["https://evil.invalid/account?device_code="+CODE,"https://fixture.invalid/account?device_code="+CODE+"&extra=1","https://fixture.invalid/account?device_token="+DEV_TOKEN]){
    const {c,code}=fixture();const req=c.begin();assert.throws(()=>c.acceptCode(req.op,{...code(),verificationUrl}),{code:"INVALID_VERIFICATION_URL"});
  }
});
test("reject invalid code, token, expiry and interval",()=>{
  for(const change of [{deviceCode:"invalid"},{deviceToken:"bad"},{expiresAt:"invalid"},{intervalSeconds:1}]){
    const {c,code}=fixture();const req=c.begin();assert.throws(()=>c.acceptCode(req.op,{...code(),...change}));
  }
});
test("poll backoff and expiration",()=>{
  const {c,start,tick}=fixture();const p=start();assert.equal(c.acceptExchange(p.op,{status:"pending"}),null);
  assert.throws(()=>c.poll(),{code:"POLL_TOO_EARLY"});tick(600000);
  assert.throws(()=>c.poll(),{code:"DEVICE_CODE_EXPIRED"});assert.equal(c.view().status,"expired");
});
test("cancel pending and ignore obsolete response",()=>{
  const {c,code}=fixture();const p=c.begin();c.cancel();assert.throws(()=>c.acceptCode(p.op,code()),{code:"STALE_OPERATION"});
  const next=c.begin();assert.notEqual(next.op,p.op);assert.equal(c.acceptCode(next.op,code()).status,"pending");
});
test("cancel in-flight exchange preserves uncertain outcome and blocks new binding",()=>{
  const {c,start,approved}=fixture();const p=start();assert.equal(c.cancel().status,"exchange-outcome-unknown");
  assert.throws(()=>c.acceptExchange(p.op,approved()),{code:"STALE_OPERATION"});assert.throws(()=>c.begin(),{code:"BINDING_NOT_IDLE"});
});
test("lost exchange does not start a fresh device request",()=>{
  const {c,start}=fixture();const p=start();c.failed(p.op);assert.equal(c.view().status,"exchange-outcome-unknown");assert.throws(()=>c.begin());
});
test("malformed approved response leaves uncertain exchange",()=>{
  const {c,start,approved}=fixture();const p=start();assert.throws(()=>c.acceptExchange(p.op,{...approved(),accessToken:"bad"}));
  assert.equal(c.view().status,"exchange-outcome-unknown");
});
test("identity must be active and verified, wrong owner cannot confirm",()=>{
  const {c,review}=fixture();review();assert.throws(()=>c.confirmIdentity("other"),{code:"IDENTITY_MISMATCH"});
  const other=fixture();const p=other.start();const id=other.c.acceptExchange(p.op,other.approved());
  assert.throws(()=>other.c.acceptIdentity(id.op,{user:{userId:"u",status:"disabled",emailVerified:true}}));assert.equal(other.c.view().status,"revocation-required");
});
test("cancel after approval requires explicit revocation, no false logout",()=>{
  const {c,review}=fixture();review();assert.equal(c.cancel().status,"revocation-required");assert.throws(()=>c.begin());
  const rev=c.revoke();assert.equal(rev.path,"/v1/auth/logout");assert.equal(rev.bearer,SESSION);
  assert.throws(()=>c.acceptRevocation(rev.op,{ok:false}),{code:"REVOCATION_UNCONFIRMED"});assert.equal(c.view().status,"revocation-required");
  const again=c.revoke();assert.equal(c.acceptRevocation(again.op,{ok:true}).status,"idle");
});
test("identity response after cancellation cannot connect account",()=>{
  const {c,start,approved}=fixture();const p=start();const id=c.acceptExchange(p.op,approved());c.cancel();
  assert.throws(()=>c.acceptIdentity(id.op,{user:{userId:"fixture-user",status:"active",emailVerified:true}}),{code:"STALE_OPERATION"});assert.equal(c.view().status,"revocation-required");
});
test("expired session cannot be confirmed",()=>{
  const {c,review,tick}=fixture();review();tick(86400000);assert.throws(()=>c.confirmIdentity("fixture-user"),{code:"SESSION_EXPIRED"});assert.equal(c.view().status,"revocation-required");
});

test("small positive server skew clamps expiry without accepting expired or oversized response",()=>{
 for(const delta of [1,4999]){
  const {c,code}=fixture(),p=c.begin(),response=code(),server=Date.parse(response.expiresAt);
  const view=c.acceptCode(p.op,{...response,expiresAt:new Date(server+delta).toISOString()});
  assert.equal(view.expiresAt,server);
 }
 for(const delta of [5001,-600000,-600001]){
  const {c,code}=fixture(),p=c.begin(),response=code();
  assert.throws(()=>c.acceptCode(p.op,{...response,expiresAt:new Date(Date.parse(response.expiresAt)+delta).toISOString()}),{code:"INVALID_EXPIRY"});
 }
});

test("reopening valid expired pending checkpoint permits explicit new binding but no exchange",()=>{
 let now=1700000000000;
 const make=()=>new OfflineDeviceAuthorization({deviceId:DEVICE,clock:()=>now,recoverableExchange:true});
 const first=make(),req=first.begin();
 first.acceptCode(req.op,{deviceCode:CODE,deviceToken:DEV_TOKEN,verificationUrl:"https://fixture.invalid/account?device_code="+CODE,expiresAt:new Date(now+600000).toISOString(),intervalSeconds:3});
 const record=first.checkpoint();now+=600000;
 const next=make();
 assert.equal(next.restore(record),null);
 assert.equal(next.view().status,"expired");
 assert.equal(next.checkpoint(),null);
 assert.throws(()=>next.retryExchange(),{code:"RECOVERY_REQUIRED"});
 assert.equal(next.begin().path,"/v1/extension/device-code");
 const corrupted=make();
 assert.throws(()=>corrupted.restore({...record,token:"bad"}),{code:"INVALID_CHECKPOINT"});
});
