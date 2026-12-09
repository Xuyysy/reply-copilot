import {parseAIOutput} from "../utils/output-parser.js";

// One user-opened reply editor, one attempt. These callbacks belong to the
// future authenticated Userscripts adapter; this module has no network or
// credential access and is not a standalone installable script.
export function createAutoReplyAttempt({requestId,post,ownerCurrent,editorCurrent,hasDraft,generate,reportOutcome,present,fill}){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId||"")||
    typeof post?.text!=="string"||!post.text.trim()||typeof post?.url!=="string")throw new TypeError("Invalid reply context");
 const input=Object.freeze({requestId,post:Object.freeze({text:post.text,url:post.url}),outputSchemaVersion:2,deliveryProtocol:"visible-v1"});
 let started=false;
 const eligible=()=>ownerCurrent()===true&&editorCurrent()===true&&hasDraft()===false;
 // Never send a terminal receipt under a changed account, and never infer a
 // refund from a timeout. The authenticated adapter owns durable recovery.
 async function notDisplayed(reason){
  if(ownerCurrent()!==true)return "uncertain";
  try{
   const r=await reportOutcome({requestId,eventType:"not_displayed",reason,surface:"none"});
   return r?.ok===true&&r.requestId===requestId&&r.released===true?"released":"uncertain";
  }catch{return "uncertain";}
 }
 return Object.freeze({async run(){
  if(started||!eligible())return "skipped";
  started=true;
  let response;
  try{response=await generate(input);}catch{return "uncertain";}
  if(response?.requestId!==requestId)return "uncertain";
  if(!eligible())return notDisplayed("context_changed");
  let candidate;
  try{candidate=parseAIOutput(response.raw);}catch{return notDisplayed("candidate_unavailable");}
  let shown=false;
  try{shown=await present(candidate,eligible)===true;}catch{}
  if(!shown||!eligible())return notDisplayed(shown?"context_changed":"render_timeout");
  // The existing shared visible-v1 receipt must be confirmed before filling.
  // Once dispatched, an uncertain receipt must never be followed by release.
  try{
   const ack=await reportOutcome({requestId,eventType:"displayed",reason:"visible_candidate",surface:"inline"});
   if(ack?.ok!==true||ack.requestId!==requestId)return "uncertain";
  }catch{return "uncertain";}
  if(candidate.recommendation!=="reply"||!eligible())return "presented";
  // The adapter performs the final synchronous guard and native readback.
  // Neither this core nor the adapter submits the reply.
  try{return fill(candidate.replies[candidate.defaultStyle],eligible)===true?"filled":"fill-failed";}catch{return "fill-failed";}
 }});
}
