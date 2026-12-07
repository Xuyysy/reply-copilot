import type { Env } from "./types";
import { uuid } from "./security";
import { subscriptionsEnabled } from "./subscription-account";

// Only the authenticated iOS recovery route calls this. Never refund a
// confirmed debit. A unique release event is the per-transaction claim;
// all quota mutations and the invariant assertion commit together.
// Preserve provider-cost accounting already settled by finishGeneration.
const ready = "status='reserved' AND generation_phase='awaiting_delivery' AND consumed=0 AND raw_response IS NOT NULL AND response_expires_at IS NOT NULL AND delivery_confirmation_id IS NULL AND delivery_confirmed_at IS NULL";

export async function releaseIosUndisplayed(env:Env,userId:string,requestId:string,now:number):Promise<void>{
 const allocation=await env.DB.prepare("SELECT x.id,x.credit_batch_id,b.bucket FROM ai_credit_allocations x JOIN credit_batches b ON b.id=x.credit_batch_id WHERE x.user_id=? AND x.request_id=? AND x.state='reserved' AND b.user_id=x.user_id").bind(userId,requestId).first<{id:string;credit_batch_id:string;bucket:"free"|"paid"}>();
 const claim=uuid();
 if(allocation){
  const gate="EXISTS(SELECT 1 FROM credit_ledger WHERE id=? AND kind='generation_release')";
  const {id,credit_batch_id:batch,bucket}=allocation;
  const reference=userId+":"+requestId;
  await env.DB.batch([
   env.DB.prepare("INSERT INTO credit_ledger(id,user_id,kind,free_delta,paid_delta,reference_id,reason,created_at) SELECT ?,?,'generation_release',0,0,?,'iOS 未展示，释放额度预占',? WHERE EXISTS(SELECT 1 FROM ai_requests WHERE user_id=? AND request_id=? AND "+ready+") AND EXISTS(SELECT 1 FROM ai_credit_allocations WHERE id=? AND user_id=? AND request_id=? AND state='reserved') AND NOT EXISTS(SELECT 1 FROM subscription_ai_allocations WHERE user_id=? AND request_id=?) ON CONFLICT(kind,reference_id) DO NOTHING").bind(claim,userId,reference,now,userId,requestId,id,userId,requestId,userId,requestId),
   env.DB.prepare("UPDATE ai_requests SET status='upstream_failed',generation_phase='unknown',raw_response=NULL,response_expires_at=NULL,completed_at=?,refunded_at=? WHERE user_id=? AND request_id=? AND "+ready+" AND "+gate).bind(now,now,userId,requestId,claim),
   env.DB.prepare("UPDATE ai_credit_allocations SET state='released',released_at=? WHERE id=? AND state='reserved' AND "+gate).bind(now,id,claim),
   env.DB.prepare("UPDATE credit_batches SET generation_reserved_credits=generation_reserved_credits-1 WHERE id=? AND user_id=? AND generation_reserved_credits>0 AND "+gate).bind(batch,userId,claim),
   env.DB.prepare("UPDATE credit_accounts SET free_generation_reserved=free_generation_reserved-?,paid_generation_reserved=paid_generation_reserved-?,version=version+1,updated_at=? WHERE user_id=? AND "+gate).bind(bucket==="free"?1:0,bucket==="paid"?1:0,now,userId,claim),
   env.DB.prepare("INSERT INTO credit_operation_assertions(operation_id,ok) SELECT ?,CASE WHEN NOT "+gate+" OR EXISTS(SELECT 1 FROM ai_requests r JOIN ai_credit_allocations x ON x.user_id=r.user_id AND x.request_id=r.request_id JOIN credit_batches b ON b.id=x.credit_batch_id JOIN credit_accounts a ON a.user_id=r.user_id WHERE r.user_id=? AND r.request_id=? AND r.status='upstream_failed' AND r.consumed=0 AND r.raw_response IS NULL AND r.delivery_confirmation_id IS NULL AND x.id=? AND x.state='released' AND b.id=? AND b.generation_reserved_credits=(SELECT COALESCE(SUM(credits),0) FROM ai_credit_allocations WHERE credit_batch_id=b.id AND state='reserved') AND a.free_balance=(SELECT COALESCE(SUM(remaining_credits),0) FROM credit_batches WHERE user_id=a.user_id AND bucket='free') AND a.paid_balance=(SELECT COALESCE(SUM(remaining_credits),0) FROM credit_batches WHERE user_id=a.user_id AND bucket='paid') AND a.free_generation_reserved=(SELECT COALESCE(SUM(generation_reserved_credits),0) FROM credit_batches WHERE user_id=a.user_id AND bucket='free') AND a.paid_generation_reserved=(SELECT COALESCE(SUM(generation_reserved_credits),0) FROM credit_batches WHERE user_id=a.user_id AND bucket='paid') AND a.paid_reserved_for_refunds=(SELECT COALESCE(SUM(refund_reserved_credits),0) FROM credit_batches WHERE user_id=a.user_id AND bucket='paid') AND NOT EXISTS(SELECT 1 FROM credit_ledger WHERE user_id=r.user_id AND kind='generation_debit' AND reference_id=?)) THEN 1 ELSE 0 END").bind(claim,claim,userId,requestId,id,batch,reference),
   env.DB.prepare("DELETE FROM credit_operation_assertions WHERE operation_id=?").bind(claim)
  ]);
  return;
 }
 if(!subscriptionsEnabled(env))return;
 const sub=await env.DB.prepare("SELECT id,period_id,day_index FROM subscription_ai_allocations WHERE user_id=? AND request_id=? AND state='reserved'").bind(userId,requestId).first<{id:string;period_id:string;day_index:number}>();
 if(!sub)return;
 const gate="EXISTS(SELECT 1 FROM subscription_usage_events WHERE id=? AND event_type='release')";
 await env.DB.batch([
  env.DB.prepare("INSERT INTO subscription_usage_events(id,user_id,period_id,request_id,day_index,event_type,created_at) SELECT ?,user_id,period_id,request_id,day_index,'release',? FROM subscription_ai_allocations WHERE id=? AND user_id=? AND request_id=? AND state='reserved' AND EXISTS(SELECT 1 FROM ai_requests WHERE user_id=? AND request_id=? AND "+ready+") AND NOT EXISTS(SELECT 1 FROM ai_credit_allocations WHERE user_id=? AND request_id=?) ON CONFLICT(user_id,request_id,event_type) DO NOTHING").bind(claim,now,sub.id,userId,requestId,userId,requestId,userId,requestId),
  env.DB.prepare("UPDATE ai_requests SET status='upstream_failed',generation_phase='unknown',raw_response=NULL,response_expires_at=NULL,completed_at=?,refunded_at=? WHERE user_id=? AND request_id=? AND "+ready+" AND "+gate).bind(now,now,userId,requestId,claim),
  env.DB.prepare("UPDATE subscription_ai_allocations SET state='released',released_at=?,finalization_ref=? WHERE id=? AND state='reserved' AND "+gate).bind(now,claim,sub.id,claim),
  env.DB.prepare("UPDATE subscription_daily_usage SET reserved=reserved-1,version=version+1,last_finalization_ref=?,updated_at=? WHERE period_id=? AND day_index=? AND reserved>0 AND "+gate).bind(claim,now,sub.period_id,sub.day_index,claim),
  env.DB.prepare("INSERT INTO credit_operation_assertions(operation_id,ok) SELECT ?,CASE WHEN NOT "+gate+" OR EXISTS(SELECT 1 FROM ai_requests r JOIN subscription_ai_allocations a ON a.user_id=r.user_id AND a.request_id=r.request_id JOIN subscription_daily_usage d ON d.period_id=a.period_id AND d.day_index=a.day_index JOIN subscription_periods p ON p.id=d.period_id WHERE r.user_id=? AND r.request_id=? AND r.status='upstream_failed' AND r.consumed=0 AND r.raw_response IS NULL AND r.delivery_confirmation_id IS NULL AND a.id=? AND a.state='released' AND a.finalization_ref=? AND d.last_finalization_ref=? AND d.used+d.reserved<=p.daily_limit AND NOT EXISTS(SELECT 1 FROM subscription_usage_events WHERE user_id=r.user_id AND request_id=r.request_id AND event_type='consume')) THEN 1 ELSE 0 END").bind(claim,claim,userId,requestId,sub.id,claim,claim),
  env.DB.prepare("DELETE FROM credit_operation_assertions WHERE operation_id=?").bind(claim)
 ]);
}
