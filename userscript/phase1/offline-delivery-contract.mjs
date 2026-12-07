// Offline protocol preparation only. Not imported by the shipped mock bundle.
// No I/O, token, headers, API origin, storage, timers, GM calls or UI mutation.
import {normalizeAiInput} from "../../api/src/ai-input.js";
import {parseAIOutput} from "../../utils/output-parser.js";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(code)=>Object.assign(new Error(code),{code});
const clone=value=>JSON.parse(JSON.stringify(value));
const freeze=value=>{
  if(value&&typeof value==="object"&&!Object.isFrozen(value)){
    for(const child of Object.values(value))freeze(child);
    Object.freeze(value);
  }
  return value;
};
const snapshot=value=>freeze(clone(value));
function contextOf(value){
  if(!value||typeof value.ownerId!=="string"||!value.ownerId||
     typeof value.editorSessionId!=="string"||!value.editorSessionId||
     typeof value.postId!=="string"||!/^\d+$/.test(value.postId))throw fail("INVALID_CONTEXT");
  return snapshot({ownerId:value.ownerId,editorSessionId:value.editorSessionId,postId:value.postId});
}
const sameContext=(a,b)=>Boolean(b&&a.ownerId===b.ownerId&&a.editorSessionId===b.editorSessionId&&a.postId===b.postId);
function descriptor(method,path,body){
  return snapshot({method,path,...(body?{body,idempotencyKey:body.requestId}:{})});
}
function envelope(input,context){
  if(!UUID.test(input?.requestId||""))throw fail("INVALID_REQUEST_ID");
  const body={
    requestId:input.requestId,post:{text:input.sourceText,url:input.sourceUrl},
    voiceProfile:input.voiceProfile,recentHistory:input.recentHistory,
    styleStats:input.styleStats,replyStyle:input.replyStyle,outputSchemaVersion:2,deliveryProtocol:"visible-v1"
  };
  const normal=normalizeAiInput(body);
  if(!normal.post.url||normal.post.url.split("/").at(-1)!==context.postId)throw fail("TARGET_MISMATCH");
  // Snapshot the actual wire envelope before any asynchronous transport.
  // Keep it byte-equivalent on a same-ID replay, not re-read settings/history.
  return snapshot({...body,post:normal.post});
}

export class OfflineDeliveryContract {
  #context;#body;#status="new";#candidate=null;
  constructor(input,context){
    this.#context=contextOf(context);
    this.#body=envelope(input,this.#context);
  }
  get status(){return this.#status;}
  get requestId(){return this.#body.requestId;}
  #requireOwner(context){
    if(!context||context.ownerId!==this.#context.ownerId)throw fail("AUTH_REQUIRED");
  }
  #requireCurrent(context){
    this.#requireOwner(context);
    if(!sameContext(this.#context,context))throw fail("STALE_EDITOR");
  }
  #generation(){
    this.#status="generating";
    return descriptor("POST","/v1/ai/generate",this.#body);
  }
  begin(context){
    this.#requireCurrent(context);
    if(this.#status!=="new")throw fail("RECOVERY_REQUIRED");
    return this.#generation();
  }
  #validateResponse(response){
    if(response?.requestId!==this.requestId||typeof response.raw!=="string")throw fail("INVALID_GENERATION_RESPONSE");
    return snapshot(parseAIOutput(response.raw));
  }
  #stageCandidate(response,context){
    // A response in a different account is never accepted or acknowledged.
    this.#requireOwner(context);
    try{this.#candidate=this.#validateResponse(response);}
    catch(error){this.#candidate=null;this.#status="recovery-required";throw error;}
    if(!sameContext(this.#context,context)){
      this.#candidate=null;this.#status="recovery-required";throw fail("STALE_EDITOR");
    }
    this.#status="acknowledging";
    return descriptor("POST","/v1/ai/requests/"+this.requestId+"/display-outcome",{requestId:this.requestId,eventType:"displayed",reason:"visible_candidate",surface:"inline"});
  }
  // Private coordinator only: a validated candidate may be presented before
  // ACK, but is not selectable/copyable through visibleResult until confirmed.
  pendingPresentation(context){
    this.#requireCurrent(context);
    if(this.#status!=="acknowledging"||!this.#candidate)throw fail("INVALID_TRANSITION");
    return this.#candidate;
  }
  acceptGeneration(response,context){
    if(this.#status!=="generating")throw fail("INVALID_TRANSITION");
    return this.#stageCandidate(response,context);
  }
  uncertain(context){
    this.#requireOwner(context);
    if(!["generating","acknowledging","recovering"].includes(this.#status))throw fail("INVALID_TRANSITION");
    this.#candidate=null;this.#status="recovery-required";
  }
  recover(context){
    this.#requireOwner(context);
    if(this.#status!=="recovery-required")throw fail("INVALID_TRANSITION");
    this.#status="recovering";
    return descriptor("GET","/v1/ai/requests/"+this.requestId);
  }
  acceptRecovery(response,context){
    this.#requireOwner(context);
    if(this.#status!=="recovering")throw fail("INVALID_TRANSITION");
    if(response?.requestId!==this.requestId){this.#status="recovery-required";throw fail("INVALID_RECOVERY_RESPONSE");}
    switch(response.state){
      case "running":
      case "expired":
        // Expired raw output does not prove the reservation was released.
        this.#status="recovery-required";return null;
      case "missing":this.#status="missing";return null;
      case "released":this.#status="released";return null;
      case "delivered":
        // Server already confirmed settlement. Never ACK or expose an old
        // editor's candidate just to unblock the current editor.
        if(response.raw===undefined||!sameContext(this.#context,context)){
          this.#candidate=null;this.#status="delivered-without-result";return null;
        }
        return this.#stageCandidate(response,context);
      case "ready":return this.#stageCandidate(response,context);
      default:this.#status="recovery-required";throw fail("INVALID_RECOVERY_RESPONSE");
    }
  }
  retryMissing(context){
    this.#requireCurrent(context);
    if(this.#status!=="missing")throw fail("RECOVERY_REQUIRED");
    return this.#generation(); // explicit action, exact old ID and payload
  }
  acceptAcknowledgement(response,context){
    this.#requireOwner(context);
    if(this.#status!=="acknowledging"||!this.#candidate)throw fail("INVALID_TRANSITION");
    if(response?.requestId!==this.requestId||response.ok!==true||typeof response.alreadyConfirmed!=="boolean"){
      this.#candidate=null;this.#status="recovery-required";throw fail("DELIVERY_CONFIRMATION_PENDING");
    }
    this.#status="confirmed";
    if(!sameContext(this.#context,context))this.#candidate=null;
    return this.visibleResult(context);
  }
  visibleResult(context){
    if(this.#status!=="confirmed"||!this.#candidate||!sameContext(this.#context,context))return null;
    // This is only recommendation eligibility. The actual editor/draft/media/
    // focus/native-send gates remain mandatory before any real auto-fill.
    return snapshot({result:this.#candidate,replyEligible:this.#candidate.recommendation==="reply"});
  }
}
