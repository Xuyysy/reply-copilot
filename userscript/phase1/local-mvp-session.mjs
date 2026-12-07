// Single-writer local fixture session. Storage must be injected by the trusted
// isolated harness; this module never uses page storage or writes to DOM.
// Local or explicitly selected Staging candidate; no Production profile.
// The GM adapter requires same-origin Web Locks.
import {OfflineMvpClient} from "./offline-mvp-client.mjs";
import {createLocalIosTransport,createStagingIosTransport,IOS_STAGING_WEB} from "./local-ios-transport.mjs";
const fail=code=>Object.assign(new Error(code),{code});
const KEY="rh-ios-fixture-v1";
export const STAGING_KEY="rh-ios-staging-v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const terminal=new Set(["confirmed","released","delivered-without-result"]);
export class LocalMvpSession {
 #client;#send;#storage;#device;#busy=false;#loaded=false;#blocked=false;#record=null;#journal=null;#editorEpoch=0;#snapshot=null;#key;
 constructor({deviceId,clock=Date.now,verificationOrigin="https://fixture.invalid",storage,fetchImpl,profile="local"}){
  if(!UUID.test(deviceId||"")||typeof storage?.get!=="function"||typeof storage?.set!=="function")throw fail("INVALID_FIXTURE_STORAGE");
  if(!["local","staging"].includes(profile)||(profile==="staging"?verificationOrigin!==IOS_STAGING_WEB:verificationOrigin===IOS_STAGING_WEB))throw fail("INVALID_FIXTURE_ORIGIN");
  this.#device=deviceId;this.#storage=storage;this.#key=profile==="staging"?STAGING_KEY:KEY;
  this.#send=profile==="staging"?createStagingIosTransport({fetchImpl}):createLocalIosTransport({fetchImpl});
  this.#client=new OfflineMvpClient({deviceId,clock,verificationOrigin,recoverableExchange:true,sendFixture:this.#send});
 }
 view(){
  const v=this.#client.view();
  return Object.freeze({...v,busy:this.#busy||v.busy,blocked:this.#blocked,
   recoveryRequired:!!this.#journal,result:this.#blocked||this.#busy||this.#journal?null:v.result});
 }
 #exclusive(fn,initial=false){
  if(this.#busy)throw fail("BUSY");
  if(this.#blocked||(!initial&&!this.#loaded))throw fail("STORAGE_RECOVERY_REQUIRED");
  this.#busy=true;
  return (async()=>{
   try{
    const work=async()=>{
     if(!initial){
      let raw;
      try{raw=(await this.#storage.get(this.#key))??null;}
      catch{this.#blocked=true;throw fail("STORAGE_RECOVERY_REQUIRED");}
      if(raw!==this.#snapshot){this.#blocked=true;throw fail("STORAGE_RECOVERY_REQUIRED");}
     }
     await fn();
    };
    if(this.#storage.runExclusive)await this.#storage.runExclusive(work);
    else await work(); // explicit single-writer synthetic Node fixtures only
   }finally{this.#busy=false;}
  })().then(()=>this.view());
 }
 async #write(){
  try{
   const raw=JSON.stringify({version:1,deviceId:this.#device,auth:this.#record,journal:this.#journal});
   await this.#storage.set(this.#key,raw);
   this.#snapshot=raw;
  }
  catch{this.#blocked=true;throw fail("STORAGE_RECOVERY_REQUIRED");}
 }
 async initialize(){
  return this.#exclusive(async()=>{
   if(this.#loaded)throw fail("ALREADY_INITIALIZED");
   try{
    const raw=(await this.#storage.get(this.#key))??null;
    this.#snapshot=raw;
    if(raw!==null&&raw!==undefined){
     if(typeof raw!=="string"||raw.length>8192)throw fail("INVALID_CHECKPOINT");
     const r=JSON.parse(raw);
     if(r?.version!==1||r.deviceId!==this.#device)throw fail("INVALID_CHECKPOINT");
     if(r.journal!==null&&(!r.journal||!UUID.test(r.journal.requestId||"")||typeof r.journal.ownerId!=="string"||!r.journal.ownerId||(r.journal.ackMayHaveBeenSent!==undefined&&typeof r.journal.ackMayHaveBeenSent!=="boolean")))throw fail("INVALID_CHECKPOINT");
     this.#record=r.auth;this.#journal=r.journal;
     if(this.#journal&&(!r.auth||r.auth.kind!=="session"||r.auth.ownerId!==this.#journal.ownerId))throw fail("INVALID_CHECKPOINT");
     if(r.auth){
      await this.#client.restoreAuth(r.auth);
      // Expired, structurally valid credentials may be cleared only if
      // no unsettled generation exists. Preserve the exact old record on
      // recovery-required failure; never infer a debit/refund or revocation.
      if(this.#client.view().auth.status==="expired"){
       if(this.#journal)throw fail("RECOVERY_REQUIRED");
       this.#record=null;await this.#write();
      }
     }
    }
    this.#loaded=true;
   }catch{this.#blocked=true;throw fail("STORAGE_RECOVERY_REQUIRED");}
  },true);
 }
 setEditor(id){this.#editorEpoch++;this.#client.setEditor(id);return this.view();}
 beginBinding(){
  return this.#exclusive(async()=>{
   if(this.#journal)throw fail("RECOVERY_REQUIRED");
   await this.#client.beginBinding();this.#record=this.#client.authCheckpoint();await this.#write();
  });
 }
 #exchange(retry){
  return this.#exclusive(async()=>{
   // The issued pending credential is already durably stored before exchange.
   if(this.#record?.kind!=="pending")throw fail("STORAGE_RECOVERY_REQUIRED");
   try{if(retry)await this.#client.retryExchange();else await this.#client.pollBinding();}
   finally{
    const checkpoint=this.#client.authCheckpoint();
    // Until explicit identity confirmation, keep the pending credential for
    // safe same-secret exchange recovery after process loss.
    if(checkpoint){this.#record=checkpoint;await this.#write();}
    else if(this.#client.view().auth.status==="expired"){
     this.#record=null;await this.#write();
    }
   }
  });
 }
 pollBinding(){return this.#exchange(false);}
 retryExchange(){return this.#exchange(true);}
 confirmIdentity(ownerId){
  return this.#exclusive(async()=>{
   this.#client.confirmIdentity(ownerId);this.#record=this.#client.authCheckpoint();await this.#write();
   // After process loss, no original presentation remains. Resolve only a
   // journal that durably proves ACK was never eligible to dispatch.
   if(this.#journal?.ackMayHaveBeenSent===false){
    try{await this.#settle({abandon:true});}catch(error){if(this.#blocked)throw error;}
   }
  });
 }
 generate(input,present){
  return this.#exclusive(async()=>{
   const auth=this.#client.view().auth;
   if(auth.status!=="connected"||this.#record?.kind!=="session"||this.#record.ownerId!==auth.ownerId)throw fail("AUTH_REQUIRED");
   if(this.#journal)throw fail("RECOVERY_REQUIRED");
   if(!UUID.test(input?.requestId||""))throw fail("INVALID_REQUEST_ID");
   const epoch=this.#editorEpoch;
   this.#journal={ownerId:auth.ownerId,requestId:input.requestId,ackMayHaveBeenSent:false};await this.#write();
   // A closed/reopened editor during asynchronous storage must not trigger
   // generation in the newly opened editor, even if its post ID is identical.
   if(this.#editorEpoch!==epoch){this.#journal=null;await this.#write();throw fail("STALE_EDITOR");}
   try{
    await this.#client.generate(input,async candidate=>{
     if(this.#editorEpoch!==epoch||typeof present!=="function"||await present(candidate)!==true||this.#editorEpoch!==epoch)return false;
     // Persist the conservative dispatch marker BEFORE ACK is allowed.
     this.#journal={...this.#journal,ackMayHaveBeenSent:true};await this.#write();
     return this.#editorEpoch===epoch;
    });
   }catch(error){
    if(!this.#blocked&&this.#journal&&["PRESENTATION_CANCELLED","STALE_EDITOR"].includes(error?.code)){
     // These errors can only arise BEFORE dispatch. If the final editor
     // check failed after the marker write, correct it durably now.
     let settlement;
     try{
      if(this.#journal.ackMayHaveBeenSent!==false){
       this.#journal={...this.#journal,ackMayHaveBeenSent:false};await this.#write();
      }
      settlement=await this.#settle({abandon:true});
     }catch{}
     if(settlement==="released")throw fail("PRESENTATION_RELEASED");
     if(settlement==="delivered")throw fail("DELIVERY_ALREADY_CONFIRMED");
    }
    throw error;
   }
   if(terminal.has(this.#client.view().deliveryStatus)){this.#journal=null;await this.#write();}
  });
 }
 // After reload there is intentionally no old editor or old candidate.
 // Only look up server settlement. Never ACK or replay a discarded draft.
 recoverSettlement(options={}){
  return this.#exclusive(()=>this.#settle(options));
 }
 async #settle({abandon=false}={}){
   const auth=this.#client.view().auth;
   if(!this.#journal||auth.status!=="connected"||this.#record?.kind!=="session"||auth.ownerId!==this.#journal.ownerId)throw fail("RECOVERY_REQUIRED");
   const requestId=this.#journal.requestId;
   const path="/v1/ai/requests/"+requestId;
   const owner=auth.ownerId,token=this.#record.token;
   let r=await this.#send({method:"GET",path,bearer:token});
   if(r.requestId!==requestId)throw fail("TRANSPORT_UNCERTAIN");
   // Explicit abandon may create a server-side tombstone for a missing
   // request or release an eligible expired reservation. Never silently
   // clear an uncertain journal and never ACK a discarded ready result.
   if(abandon===true&&this.#journal.ackMayHaveBeenSent===false&&["missing","running","ready"].includes(r.state)){
    // Use the SAME visible-v1 event and release protocol as desktop.
    // A response with released=false may mean a competing display won;
    // the subsequent owned recovery read is the authoritative terminal state.
    const outcome=await this.#send({method:"POST",path:path+"/display-outcome",body:{requestId,eventType:"not_displayed",reason:"context_changed",surface:"none"},idempotencyKey:requestId,bearer:token});
    if(outcome?.ok!==true||outcome.requestId!==requestId)throw fail("TRANSPORT_UNCERTAIN");
    r=await this.#send({method:"GET",path,bearer:token});
   }else if(abandon===true&&["missing","expired","running"].includes(r.state)){
    r=await this.#send({method:"POST",path:path+"/abandon",body:{},bearer:token});
   }
   if(r.requestId!==requestId||this.#client.view().auth.ownerId!==owner||
      this.#client.view().auth.status!=="connected")throw fail("TRANSPORT_UNCERTAIN");
   if(r.state==="delivered"||r.state==="released"){
    this.#client.discardSettled(auth.ownerId,r);this.#journal=null;await this.#write();
    return r.state;
   }
   throw fail("RECOVERY_REQUIRED");
 }
 // Hold the same storage lease while choosing/copying a candidate. A
 // stale tab cannot use a result after another tab changes the checkpoint.
 useCandidate(choose){
  return this.#exclusive(async()=>{
   const v=this.#client.view();
   if(this.#journal||!v.result?.replyEligible||typeof choose!=="function")throw fail("RECOVERY_REQUIRED");
   await choose(v.result.result);
  });
 }
 logout(){
  return this.#exclusive(async()=>{
   if(this.#journal)throw fail("RECOVERY_REQUIRED");
   // A lost revocation response must not leave a restorable session.
   this.#record=null;await this.#write();
   await this.#client.logout();
  });
 }
}
