// Offline MVP orchestration, not a shipped script or an API client.
// The only I/O is an injected trusted SYNTHETIC fixture callback. Do not expose
// the class/transport to page world or connect real accounts under this contract.
import {OfflineDeviceAuthorization} from "./offline-device-authorization.mjs";
import {OfflineDeliveryContract} from "./offline-delivery-contract.mjs";
const fail=code=>Object.assign(new Error(code),{code});
const terminal=new Set(["confirmed","released","delivered-without-result"]);
export class OfflineMvpClient {
  #auth;#send;#busy=false;#editor=null;#epoch=0;#delivery=null;#deliveryOwner=null;#usedIds=new Set();
  constructor({deviceId,clock=Date.now,sendFixture,verificationOrigin,recoverableExchange=false}){
    if(typeof sendFixture!=="function")throw fail("FIXTURE_REQUIRED");
    this.#auth=new OfflineDeviceAuthorization({deviceId,clock,verificationOrigin,recoverableExchange});
    this.#send=sendFixture;
  }
  #context(){
    const a=this.#auth.view();
    if(a.status!=="connected"||!this.#editor)return null;
    return {ownerId:a.ownerId,editorSessionId:this.#editor.session,postId:this.#editor.postId};
  }
  view(){
    // Expiry is checked on reads too: do not leave old candidates visible.
    let auth=this.#auth.view();
    if(auth.status==="connected"){
      try{this.#auth.authorize(auth.ownerId);}catch{auth=this.#auth.view();}
    }
    const ctx=this.#context();
    // Only expose an acknowledged result in the exact current editor and owner.
    const visible=ctx&&this.#delivery?.visibleResult(ctx);
    return Object.freeze({auth,busy:this.#busy,
      deliveryStatus:this.#deliveryOwner===auth.ownerId&&this.#delivery?this.#delivery.status:null,
      result:visible||null});
  }
  setEditor(postId){
    if(postId!==null&&(typeof postId!=="string"||!/^\d+$/.test(postId)))throw fail("INVALID_EDITOR");
    this.#editor=postId===null?null:{postId,session:"fixture-editor-"+(++this.#epoch)};
    return this.view();
  }
  #exclusive(action){
    if(this.#busy)throw fail("BUSY");
    this.#busy=true;
    return (async()=>{try{return await action();}finally{this.#busy=false;}})().then(()=>this.view());
  }
  async #authRequest(command,accept){
    let response;
    try{response=await this.#send(command);}
    catch{this.#auth.failed(command.op);throw fail("TRANSPORT_UNCERTAIN");}
    return accept(command.op,response);
  }
  beginBinding(){
    return this.#exclusive(()=>this.#authRequest(this.#auth.begin(),(op,r)=>this.#auth.acceptCode(op,r)));
  }
  pollBinding(){
    return this.#exclusive(async()=>{
      const identity=await this.#authRequest(this.#auth.poll(),(op,r)=>this.#auth.acceptExchange(op,r));
      if(identity)await this.#authRequest(identity,(op,r)=>this.#auth.acceptIdentity(op,r));
    });
  }
  retryExchange(){
    return this.#exclusive(async()=>{
      const identity=await this.#authRequest(this.#auth.retryExchange(),(op,r)=>this.#auth.acceptExchange(op,r));
      if(identity)await this.#authRequest(identity,(op,r)=>this.#auth.acceptIdentity(op,r));
    });
  }
  // Only the trusted fixture coordinator can read these private records.
  authCheckpoint(){
    if(this.#busy)throw fail("BUSY");
    return this.#auth.checkpoint();
  }
  restoreAuth(record){
    return this.#exclusive(async()=>{
      const identity=this.#auth.restore(record);
      if(identity)await this.#authRequest(identity,(op,r)=>this.#auth.acceptIdentity(op,r));
    });
  }
  confirmIdentity(ownerId){
    if(this.#busy)throw fail("BUSY");
    this.#auth.confirmIdentity(ownerId);
    return this.view();
  }
  cancelBinding(){
    if(this.#busy)throw fail("BUSY");
    this.#auth.cancel();return this.view();
  }
  logout(){
    return this.#exclusive(async()=>{
      this.setEditor(null);
      await this.#authRequest(this.#auth.revoke(),(op,r)=>this.#auth.acceptRevocation(op,r));
    });
  }
  #requireContext(){
    const ctx=this.#context();
    if(!ctx)throw fail("AUTH_OR_EDITOR_REQUIRED");
    this.#auth.authorize(ctx.ownerId);return ctx;
  }
  #same(ctx){
    const now=this.#context();
    return !!now&&now.ownerId===ctx.ownerId&&now.editorSessionId===ctx.editorSessionId&&now.postId===ctx.postId;
  }
  async #deliveryRequest(command,ctx,accept,settling=false){
    let response;
    try{
      const bearer=this.#auth.authorize(ctx.ownerId);
      response=await this.#send(Object.freeze({...command,bearer}));
      // Check session again before accepting or exposing any late response.
      this.#auth.authorize(ctx.ownerId);
      if(!settling&&!this.#same(ctx))throw fail("STALE_EDITOR");
    }catch(error){
      this.#delivery.uncertain(ctx);
      throw fail(error?.code==="STALE_EDITOR"?"STALE_EDITOR":"TRANSPORT_UNCERTAIN");
    }
    // Once an already-presented result's ACK is in flight, a later close
    // must not turn a known successful debit into an uncertain one. Accept
    // settlement for the same owner, never expose the stale editor's result.
    return accept(response,settling?(this.#context()||{ownerId:ctx.ownerId}):ctx);
  }
  async #presentThenAck(ack,ctx,present){
    try{
      if(!this.#same(ctx))throw fail("STALE_EDITOR");
      const candidate=this.#delivery.pendingPresentation(ctx);
      if(typeof present!=="function"||await present(candidate)!==true)throw fail("PRESENTATION_CANCELLED");
      if(!this.#same(ctx))throw fail("STALE_EDITOR");
      this.#auth.authorize(ctx.ownerId);
    }catch(error){
      this.#delivery.uncertain(ctx);
      if(error?.code==="STORAGE_RECOVERY_REQUIRED")throw error;
      throw fail(error?.code==="STALE_EDITOR"?"STALE_EDITOR":"PRESENTATION_CANCELLED");
    }
    // Dispatch only after the trusted presenter completed and context was
    // rechecked. Aborting a sent request is never a refund mechanism.
    await this.#deliveryRequest(ack,ctx,(r,c)=>this.#delivery.acceptAcknowledgement(r,c),true);
  }
  async #finish(command,ctx,accept,present){
    const ack=await this.#deliveryRequest(command,ctx,accept);
    if(ack)await this.#presentThenAck(ack,ctx,present);
  }
  generate(input,present){
    return this.#exclusive(async()=>{
      const ctx=this.#requireContext();
      if(this.#delivery&&!terminal.has(this.#delivery.status))throw fail("RECOVERY_REQUIRED");
      const next=new OfflineDeliveryContract(input,ctx);
      const key=JSON.stringify([ctx.ownerId,next.requestId.toLowerCase()]);
      if(this.#usedIds.has(key))throw fail("REQUEST_ID_REUSED");
      this.#usedIds.add(key);
      this.#delivery=next;this.#deliveryOwner=ctx.ownerId;
      await this.#finish(this.#delivery.begin(ctx),ctx,(r,c)=>this.#delivery.acceptGeneration(r,c),present);
    });
  }
  recover(present){
    return this.#exclusive(async()=>{
      // Settlement lookup is owner-bound, not editor-bound. Do not ACK a
      // result for an abandoned editor, even if the post is reopened.
      const auth=this.#auth.view();
      if(auth.status!=="connected"||!this.#delivery||this.#deliveryOwner!==auth.ownerId)throw fail("RECOVERY_REQUIRED");
      const owner={ownerId:auth.ownerId};
      const command=this.#delivery.recover(owner);
      let response;
      try{
        response=await this.#send(Object.freeze({...command,bearer:this.#auth.authorize(owner.ownerId)}));
        this.#auth.authorize(owner.ownerId);
      }catch{
        this.#delivery.uncertain(owner);throw fail("TRANSPORT_UNCERTAIN");
      }
      const ctx=this.#context()||owner;
      const ack=this.#delivery.acceptRecovery(response,ctx);
      if(ack)await this.#presentThenAck(ack,ctx,present);
    });
  }
  // Trusted settlement lookup only. This never acknowledges or replays a
  // draft, including when the old editor was closed. Preserve used IDs.
  discardSettled(ownerId,response){
    if(this.#busy)throw fail("BUSY");
    this.#auth.authorize(ownerId);
    if(!["delivered","released"].includes(response?.state))throw fail("RECOVERY_REQUIRED");
    if(!this.#delivery)return;
    if(this.#deliveryOwner!==ownerId||this.#delivery.requestId!==response.requestId)throw fail("RECOVERY_REQUIRED");
    this.#delivery=null;this.#deliveryOwner=null;
  }
  retryMissing(present){
    return this.#exclusive(async()=>{
      const ctx=this.#requireContext();
      if(!this.#delivery||this.#deliveryOwner!==ctx.ownerId)throw fail("RECOVERY_REQUIRED");
      await this.#finish(this.#delivery.retryMissing(ctx),ctx,(r,c)=>this.#delivery.acceptGeneration(r,c),present);
    });
  }
}
