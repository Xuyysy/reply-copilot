import test from "node:test";
import assert from "node:assert/strict";
import {OfflineDeliveryContract} from "../userscript/phase1/offline-delivery-contract.mjs";

const context={ownerId:"fixture-owner",editorSessionId:"fixture-editor",postId:"123"};
const other={...context,ownerId:"another-fixture-owner"};
const stale={...context,editorSessionId:"different-editor"};
const id="12345678-1234-4123-8123-123456789abc";
const input=()=>({requestId:id,sourceText:"Synthetic post",sourceUrl:"https://x.com/example/status/123?s=20",voiceProfile:{tone:"neutral"},recentHistory:[{reply:"Synthetic old reply"}],replyStyle:"natural-friendly"});
const raw=(recommendation="reply")=>JSON.stringify({recommendation,defaultStyle:"natural",language:"en",replies:{natural:"Synthetic natural",light_humor:"Synthetic humor",thoughtful:"Synthetic thoughtful"},reason:"Synthetic reason",quoteCandidate:recommendation==="quote"?"Synthetic quote":null});
const generate=(recommendation="reply")=>({requestId:id,raw:raw(recommendation)});
const ack=(alreadyConfirmed=false)=>({ok:true,requestId:id,alreadyConfirmed});
const fresh=()=>new OfflineDeliveryContract(input(),context);
const begin=()=>{const c=fresh();c.begin(context);return c;};
const awaiting=()=>{const c=begin();c.acceptGeneration(generate(),context);return c;};

test("offline envelope follows hosted schema and freezes exact replay payload",()=>{
  const original=input(),c=new OfflineDeliveryContract(original,context);
  const first=c.begin(context);
  assert.equal(first.method,"POST");assert.equal(first.path,"/v1/ai/generate");
  assert.equal(first.idempotencyKey,id);assert.equal(first.body.outputSchemaVersion,2);assert.equal(first.body.deliveryProtocol,"visible-v1");
  assert.equal(first.body.post.url,"https://x.com/example/status/123");
  assert.ok(Object.isFrozen(first.body.voiceProfile));
  original.voiceProfile.tone="mutated";original.recentHistory[0].reply="mutated";
  c.uncertain(context);assert.deepEqual(c.recover(context),{method:"GET",path:"/v1/ai/requests/"+id});
  c.acceptRecovery({requestId:id,state:"missing"},context);
  assert.deepEqual(c.retryMissing(context),first);
});
test("reject mismatched source target, missing URL, invalid id",()=>{
  for(const change of [{sourceUrl:"https://x.com/example/status/999"},{sourceUrl:""},{requestId:"bad"}]){
    assert.throws(()=>new OfflineDeliveryContract({...input(),...change},context));
  }
});
test("no result before exact delivery confirmation",()=>{
  const c=begin();assert.equal(c.visibleResult(context),null);
  assert.deepEqual(c.acceptGeneration(generate(),context),{method:"POST",path:"/v1/ai/requests/"+id+"/display-outcome",body:{requestId:id,eventType:"displayed",reason:"visible_candidate",surface:"inline"},idempotencyKey:id});
  assert.equal(c.visibleResult(context),null);
  const visible=c.acceptAcknowledgement(ack(),context);
  assert.equal(visible.result.replies.natural,"Synthetic natural");
  assert.equal(visible.replyEligible,true);
  assert.equal(c.status,"confirmed");assert.ok(Object.isFrozen(visible.result.replies));
});
test("unreadable generation or wrong response id never emits ACK",()=>{
  for(const response of [{requestId:id,raw:"not json"},{...generate(),requestId:"wrong"},{requestId:id,raw:JSON.stringify({recommendation:"reply"})}]){
    const c=begin();assert.throws(()=>c.acceptGeneration(response,context));
    assert.equal(c.status,"recovery-required");assert.equal(c.visibleResult(context),null);
  }
});
test("account switch and stale editor cannot receive generation",()=>{
  for(const ctx of [other,stale]){
    const c=begin();assert.throws(()=>c.acceptGeneration(generate(),ctx));assert.equal(c.visibleResult(ctx),null);
  }
});
test("stale editor after ACK cannot expose result even after returning",()=>{
  const c=awaiting();assert.equal(c.acceptAcknowledgement(ack(),stale),null);
  assert.equal(c.status,"confirmed");assert.equal(c.visibleResult(context),null);
});
test("wrong account cannot acknowledge or read result",()=>{
  const c=awaiting();assert.throws(()=>c.acceptAcknowledgement(ack(),other));
  assert.equal(c.visibleResult(other),null);assert.equal(c.visibleResult(context),null);
});
test("malformed ACK requires recovery and never exposes draft",()=>{
  for(const response of [{ok:true,requestId:"wrong",alreadyConfirmed:false},{ok:true,requestId:id},{ok:false,requestId:id,alreadyConfirmed:false}]){
    const c=awaiting();assert.throws(()=>c.acceptAcknowledgement(response,context));
    assert.equal(c.status,"recovery-required");assert.equal(c.visibleResult(context),null);
  }
});
test("lost ACK recovered with same id and already confirmed response",()=>{
  const c=awaiting();c.uncertain(context);c.recover(context);
  const delivery=c.acceptRecovery({state:"delivered",...generate()},context);
  assert.equal(delivery.body.requestId,id);
  assert.equal(c.acceptAcknowledgement(ack(true),context).result.replies.natural,"Synthetic natural");
});
test("running or expired recovery is not proof of release",()=>{
  for(const state of ["running","expired"]){
    const c=begin();c.uncertain(context);c.recover(context);
    assert.equal(c.acceptRecovery({state,requestId:id},context),null);
    assert.equal(c.status,"recovery-required");assert.throws(()=>c.retryMissing(context));assert.throws(()=>c.begin(context));
  }
});
test("released or delivered without payload cannot silently regenerate",()=>{
  for(const state of ["released","delivered"]){
    const c=begin();c.uncertain(context);c.recover(context);c.acceptRecovery({state,requestId:id},context);
    assert.equal(c.visibleResult(context),null);assert.throws(()=>c.retryMissing(context));assert.throws(()=>c.begin(context));
  }
});
test("quote and skip candidates remain non-autofill recommendations",()=>{
  for(const recommendation of ["quote","skip"]){
    const c=begin();c.acceptGeneration(generate(recommendation),context);
    assert.equal(c.acceptAcknowledgement(ack(),context).replyEligible,false);
  }
});
test("duplicate start or ACK cannot create another delivery",()=>{
  const c=begin();assert.throws(()=>c.begin(context));c.acceptGeneration(generate(),context);c.acceptAcknowledgement(ack(),context);
  assert.throws(()=>c.acceptAcknowledgement(ack(),context));assert.throws(()=>c.begin(context));
});
