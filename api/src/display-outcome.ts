import type {Env} from "./types";
import {ApiFailure} from "./types";
import {sessionFor,takeRate} from "./auth";
import {jsonBody,nowMs,shanghaiDay,uuid} from "./security";
import {response} from "./http";
import {acknowledgeDelivery,discardUnshownGeneration} from "./quota";
const choices:Record<string,Record<string,string[]>>={
 displayed:{visible_candidate:["inline"],verified_editor:["editor"],recovered_visible:["inline","sidepanel"]},
 not_displayed:{reply_closed:["none"],context_changed:["none"],panel_hidden:["none"],candidate_unavailable:["none"],render_timeout:["none"],user_cancelled:["none"],generation_error:["none"]},
 fill_failed:{fill_rejected:["editor"]},
 confirmation_failed:{confirmation_error:["inline","editor","sidepanel"]}
};
export async function reportDisplayOutcome(request:Request,env:Env,requestId:string):Promise<Response>{
 const {session}=await sessionFor(request,env);
 if(session.kind!=="extension")throw new ApiFailure(403,"FORBIDDEN","仅绑定插件可报告展示结果。");
 const body=await jsonBody(request,512);
 const event=body.eventType,reason=body.reason,surface=body.surface;
 if(body.requestId!==requestId||typeof event!=="string"||typeof reason!=="string"||typeof surface!=="string"||
  !Object.hasOwn(choices,event)||!Object.hasOwn(choices[event],reason)||!choices[event][reason].includes(surface))
  throw new ApiFailure(400,"INVALID_DISPLAY_OUTCOME","展示状态无效。");
 const now=nowMs(),userId=session.user_id;
 if(!await takeRate(env,"ai-display:"+userId,160,60000,now))throw new ApiFailure(429,"RATE_LIMITED","展示记录过于频繁。");
 const terminal=event==='not_displayed'&&['reply_closed','context_changed','user_cancelled','generation_error','render_timeout','candidate_unavailable'].includes(reason);
 // Cancellation can arrive before the delayed generation reservation. Reuse
 // the existing recovery tombstone contract, scoped to this authenticated
 // owner/request, and never overwrite a real request or its accounting.
 if(terminal){
  await env.DB.prepare(`INSERT INTO ai_requests(request_id,user_id,quota_date,reservation_nonce,status,consumed,request_hash,created_at,completed_at,generation_phase,delivery_protocol)
   VALUES(?,?,?,?,'upstream_failed',0,'',?,?,'unknown','visible-v1') ON CONFLICT(user_id,request_id) DO NOTHING`)
   .bind(requestId,userId,shanghaiDay(now),uuid(),now,now).run();
 }
 const row=await env.DB.prepare("SELECT status,generation_phase,response_expires_at,raw_response IS NOT NULL AS has_raw FROM ai_requests WHERE user_id=? AND request_id=?").bind(userId,requestId).first<{status:string;generation_phase:string;response_expires_at:number|null;has_raw:number}>();
 if(!row)throw new ApiFailure(404,"REQUEST_NOT_FOUND","生成记录不存在。");
 if(event==="displayed"&&row.status!=="succeeded"&&!(row.status==="reserved"&&row.generation_phase==="awaiting_delivery"&&row.has_raw===1&&row.response_expires_at!=null&&row.response_expires_at>=now))
  throw new ApiFailure(409,"DELIVERY_NOT_AVAILABLE","回复尚不可展示或已过期。");
 await env.DB.prepare(`INSERT INTO ai_display_events(id,user_id,request_id,event_type,reason,surface,quota_source,consumed_at_report,created_at)
 SELECT ?,r.user_id,r.request_id,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM subscription_ai_allocations a WHERE a.user_id=r.user_id AND a.request_id=r.request_id) THEN 'subscription' WHEN r.credit_source IN ('free','paid') THEN r.credit_source ELSE 'unknown' END,r.consumed,?
 FROM ai_requests r WHERE r.user_id=? AND r.request_id=?
 AND (?<>'displayed' OR r.status='succeeded' OR (r.status='reserved' AND r.generation_phase='awaiting_delivery' AND r.raw_response IS NOT NULL AND r.response_expires_at>=?))
 ON CONFLICT(user_id,request_id,event_type,reason,surface) DO NOTHING`).bind(uuid(),event,reason,surface,now,userId,requestId,event,now).run();
 if(event==="displayed")return acknowledgeDelivery(request,env,requestId);
 const released=terminal?await discardUnshownGeneration(env,userId,requestId,now):false;
 return response({ok:true,recorded:true,requestId,released},200,env,request);
}
