// Offline MVP orchestration, not a shipped script or an API client.
// The only I/O is an injected trusted SYNTHETIC fixture callback. Do not expose
// the class/transport to page world or connect real accounts under this contract.
import {OfflineDeviceAuthorization} from "./offline-device-authorization.mjs";
import {OfflineDeliveryContract} from "./offline-delivery-contract.mjs";
const fail=code=>Object.assign(new Error(code),{code});
const terminal=new Set(["confirmed","released","delivered-without-result"]);
export class OfflineMvpClient {
  #auth;#send;#busy=false;#editor=null;#epoch=0;#delivery=null;#deliveryOwner=null;
  constructor({deviceId,clock=Date.now,sendFixture}){
    if(typeof sendFixture!=="function")throw fail("FIXTURE_REQUIRED");
    this.#auth=new OfflineDeviceAuthorization({deviceId,clock});
    this.#send=sendFixture;
  }
  #context(){
    const a=this.#auth.view();
    if(a.status!=="connected"||!this.#editor)return null;
    return {ownerId:a.ownerId,editorSessionId:this.#editor.session,postId:this.#editor.postId};
  }
  view(){
    const auth=this.#auth.view(),ctx=this.#context();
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
  async #deliveryRequest(command,ctx,accept){
    let response;
    try{
      const bearer=this.#auth.authorize(ctx.ownerId);
      response=await this.#send(Object.freeze({...command,bearer}));
      // Check session again before accepting or exposing any late response.
      this.#auth.authorize(ctx.ownerId);
      if(!this.#same(ctx))throw fail("STALE_EDITOR");
    }catch(error){
      this.#delivery.uncertain(ctx);
      throw fail(error?.code==="STALE_EDITOR"?"STALE_EDITOR":"TRANSPORT_UNCERTAIN");
    }
    return accept(response,ctx);
  }
  async #finish(command,ctx,accept){
    const ack=await this.#deliveryRequest(command,ctx,accept);
    if(ack)await this.#deliveryRequest(ack,ctx,(r,c)=>this.#delivery.acceptAcknowledgement(r,c));
  }
  generate(input){
    return this.#exclusive(async()=>{
      const ctx=this.#requireContext();
      if(this.#delivery&&!terminal.has(this.#delivery.status))throw fail("RECOVERY_REQUIRED");
      this.#delivery=new OfflineDeliveryContract(input,ctx);this.#deliveryOwner=ctx.ownerId;
      await this.#finish(this.#delivery.begin(ctx),ctx,(r,c)=>this.#delivery.acceptGeneration(r,c));
    });
  }
  recover(){
    return this.#exclusive(async()=>{
      const ctx=this.#requireContext();
      if(!this.#delivery||this.#deliveryOwner!==ctx.ownerId)throw fail("RECOVERY_REQUIRED");
      await this.#finish(this.#delivery.recover(ctx),ctx,(r,c)=>this.#delivery.acceptRecovery(r,c));
    });
  }
  retryMissing(){
    return this.#exclusive(async()=>{
      const ctx=this.#requireContext();
      if(!this.#delivery||this.#deliveryOwner!==ctx.ownerId)throw fail("RECOVERY_REQUIRED");
      await this.#finish(this.#delivery.retryMissing(ctx),ctx,(r,c)=>this.#delivery.acceptGeneration(r,c));
    });
  }
}
