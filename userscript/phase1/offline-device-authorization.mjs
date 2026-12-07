// Offline fixture protocol only; not bundled or wired to the real API.
// Descriptors containing fixture secrets are for trusted test transport, never UI.
// Existing endpoint shapes are modeled, not an approved Safari origin policy.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[A-F0-9]{8}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const fail=code=>Object.assign(new Error(code),{code});
import {IOS_STAGING_WEB} from "./local-ios-transport.mjs";
const fixtureSites=new Set(["https://fixture.invalid","https://staging.example.test","http://127.0.0.1:5173",IOS_STAGING_WEB]);
// Allow small positive server clock skew, but never extend the local maximum
// lifetime or accept an expired response. The server remains authoritative.
const expiry=(value,now,max)=>{const ms=typeof value==="string"?Date.parse(value):NaN;if(!Number.isFinite(ms)||ms<=now||ms-now>max+5000)throw fail("INVALID_EXPIRY");return Math.min(ms,now+max);};
export class OfflineDeviceAuthorization {
  #device;#clock;#status="idle";#seq=0;#op=null;#pending=null;#session=null;#next=0;#identity=null;#site;#recoverable;#expectedOwner=null;#accountLabel=null;
  constructor({deviceId,clock=Date.now,verificationOrigin="https://fixture.invalid",recoverableExchange=false}){
    if(!UUID.test(deviceId||"")||typeof clock!=="function")throw fail("INVALID_DEVICE");
    if(!fixtureSites.has(verificationOrigin))throw fail("INVALID_FIXTURE_ORIGIN");
    this.#device=deviceId;this.#clock=clock;this.#site=verificationOrigin;this.#recoverable=recoverableExchange===true;
  }
  view(){
    return Object.freeze({status:this.#status,
      ...((this.#status==="pending"||(this.#recoverable&&this.#status==="exchange-outcome-unknown"))&&this.#pending?{deviceCode:this.#pending.code,verificationUrl:this.#pending.url,expiresAt:this.#pending.expiresAt,nextPollAt:this.#next}:{}),
      ...(["identity-review","connected"].includes(this.#status)&&this.#identity?{ownerId:this.#identity,...(this.#accountLabel?{accountLabel:this.#accountLabel}:{})}:{}),
    });
  }
  #command(kind,method,path,body,bearer){
    const op=++this.#seq;this.#op={kind,op};
    return Object.freeze({op,method,path,...(body?{body:Object.freeze({...body})}:{}),...(bearer?{bearer}:{})});
  }
  #require(op,kind){if(this.#op?.op!==op||this.#op.kind!==kind)throw fail("STALE_OPERATION");}
  begin(){
    if(!["idle","expired","cancelled"].includes(this.#status))throw fail("BINDING_NOT_IDLE");
    this.#status="requesting";
    return this.#command("code","POST","/v1/extension/device-code",{deviceId:this.#device});
  }
  acceptCode(op,response){
    this.#require(op,"code");
    this.#op=null;
    try{
      const now=this.#clock();
      if(!CODE.test(response?.deviceCode||"")||!TOKEN.test(response?.deviceToken||""))throw fail("INVALID_BINDING_RESPONSE");
      const expiresAt=expiry(response.expiresAt,now,600000);
      const interval=response.intervalSeconds;
      if(!Number.isInteger(interval)||interval<3||interval>60)throw fail("INVALID_POLL_INTERVAL");
      const url=this.#site+"/account?device_code="+response.deviceCode;
      if(response.verificationUrl!==url)throw fail("INVALID_VERIFICATION_URL");
      this.#pending={code:response.deviceCode,token:response.deviceToken,expiresAt,interval:interval*1000,url};
      this.#next=now+this.#pending.interval;this.#status="pending";return this.view();
    }catch(error){this.#status="idle";this.#pending=null;throw error;}
  }
  poll(){
    if(this.#status!=="pending"||!this.#pending)throw fail("NO_PENDING_BINDING");
    const now=this.#clock();
    if(now>=this.#pending.expiresAt){this.#pending=null;this.#status="expired";throw fail("DEVICE_CODE_EXPIRED");}
    if(now<this.#next)throw fail("POLL_TOO_EARLY");
    this.#status="exchanging";
    return this.#command("exchange","POST","/v1/extension/exchange",{deviceToken:this.#pending.token});
  }
  acceptExchange(op,response){
    this.#require(op,"exchange");this.#op=null;
    const now=this.#clock();
    if(response?.status==="pending"){
      if(now>=this.#pending.expiresAt){this.#pending=null;this.#status="expired";return null;}
      this.#next=now+this.#pending.interval;this.#status="pending";return null;
    }
    // A malformed or lost response may already have redeemed the code.
    // Never initiate another binding automatically in that uncertain state.
    try{
      if(response?.status!=="approved"||!TOKEN.test(response.accessToken||""))throw fail("INVALID_EXCHANGE_RESPONSE");
      const expiresAt=expiry(response.expiresAt,now,90*86400000);
      this.#session={token:response.accessToken,expiresAt};
      this.#pending=null;this.#status="verifying-identity";
      return this.#command("identity","GET","/v1/me",null,this.#session.token);
    }catch(error){if(!this.#recoverable)this.#pending=null;this.#next=now+(this.#pending?.interval||3000);this.#status="exchange-outcome-unknown";throw error;}
  }
  retryExchange(){
    if(!this.#recoverable||this.#status!=="exchange-outcome-unknown"||!this.#pending)throw fail("RECOVERY_REQUIRED");
    const now=this.#clock();
    if(now>=this.#pending.expiresAt){this.#pending=null;this.#status="expired";throw fail("DEVICE_CODE_EXPIRED");}
    if(now<this.#next)throw fail("POLL_TOO_EARLY");
    this.#status="exchanging";
    return this.#command("exchange","POST","/v1/extension/exchange",{deviceToken:this.#pending.token});
  }
  // Trusted fixture storage only. Neither checkpoint nor token is a UI value.
  checkpoint(){
    if(!this.#recoverable)throw fail("FIXTURE_REQUIRED");
    if(this.#pending&&["pending","exchanging","exchange-outcome-unknown"].includes(this.#status))
      return Object.freeze({version:1,kind:"pending",deviceId:this.#device,...this.#pending,next:this.#next});
    if(this.#session&&this.#status==="connected"&&this.#identity)
      return Object.freeze({version:1,kind:"session",deviceId:this.#device,ownerId:this.#identity,...this.#session});
    return null;
  }
  restore(record){
    if(!this.#recoverable||this.#status!=="idle"||record?.version!==1||record.deviceId!==this.#device)throw fail("INVALID_CHECKPOINT");
    const now=this.#clock();
    if(record.kind==="pending"){
      if(!CODE.test(record.code||"")||!TOKEN.test(record.token||"")||
        record.url!==this.#site+"/account?device_code="+record.code||
        !Number.isFinite(record.expiresAt)||record.expiresAt<=0||record.expiresAt-now>600000||
        !Number.isInteger(record.interval)||record.interval<3000||record.interval>60000||
        !Number.isFinite(record.next)||record.next>now+60000)throw fail("INVALID_CHECKPOINT");
      // An expired, structurally valid pending code is no longer usable.
      // Match the existing in-memory expiry transition; do not restore a
      // session or assume any earlier uncertain exchange was revoked.
      if(record.expiresAt<=now){this.#status="expired";return null;}
      this.#pending={code:record.code,token:record.token,expiresAt:record.expiresAt,interval:record.interval,url:record.url};
      this.#next=Math.max(now,record.next);this.#status="exchange-outcome-unknown";return null;
    }
    if(record.kind!=="session"||!TOKEN.test(record.token||"")||typeof record.ownerId!=="string"||!record.ownerId||
      !Number.isFinite(record.expiresAt)||record.expiresAt<=0||record.expiresAt-now>90*86400000)throw fail("INVALID_CHECKPOINT");
    // A valid but expired checkpoint is not corrupted storage. No identity
    // request, token restoration or assertion of remote revocation.
    if(record.expiresAt<=now){this.#status="expired";return null;}
    this.#session={token:record.token,expiresAt:record.expiresAt};this.#expectedOwner=record.ownerId;
    this.#status="verifying-identity";
    return this.#command("identity","GET","/v1/me",null,this.#session.token);
  }
  acceptIdentity(op,response){
    this.#require(op,"identity");this.#op=null;
    const owner=response?.user?.userId;
    if(!this.#session||this.#clock()>=this.#session.expiresAt||typeof owner!=="string"||!owner||response.user.status!=="active"||response.user.emailVerified!==true||(this.#expectedOwner!==null&&owner!==this.#expectedOwner)){
      this.#status="revocation-required";throw fail("IDENTITY_NOT_VERIFIED");
    }
    this.#expectedOwner=null;this.#identity=owner;
    const hint=response.user.accountLabel;
    this.#accountLabel=typeof hint==="string"&&/^[A-Za-z0-9*]\*{3}@[A-Za-z0-9.*-]{1,253}$/.test(hint)?hint:null;
    this.#status="identity-review";return this.view();
  }
  confirmIdentity(ownerId){
    if(this.#status!=="identity-review"||ownerId!==this.#identity)throw fail("IDENTITY_MISMATCH");
    if(this.#clock()>=this.#session.expiresAt){this.#status="revocation-required";throw fail("SESSION_EXPIRED");}
    this.#status="connected";return this.view();
  }
  // Trusted fixture coordinator only. Never return this from a UI view.
  authorize(ownerId){
    if(this.#status!=="connected"||!this.#session||ownerId!==this.#identity)throw fail("AUTH_REQUIRED");
    if(this.#clock()>=this.#session.expiresAt){
      this.#identity=null;this.#status="revocation-required";throw fail("SESSION_EXPIRED");
    }
    return this.#session.token;
  }
  failed(op){
    if(this.#op?.op!==op)throw fail("STALE_OPERATION");
    const kind=this.#op.kind;this.#op=null;
    if(kind==="code"){this.#status="idle";return;}
    if(kind==="exchange"){if(!this.#recoverable)this.#pending=null;this.#next=this.#clock()+(this.#pending?.interval||3000);this.#status="exchange-outcome-unknown";return;}
    if(kind==="identity"||kind==="revoke"){this.#status="revocation-required";return;}
    throw fail("INVALID_TRANSITION");
  }
  cancel(){
    // In-flight exchange can consume a binding even after its UI is closed.
    const kind=this.#op?.kind;
    this.#op=null;this.#pending=null;this.#identity=null;
    if(kind==="exchange"||this.#status==="exchange-outcome-unknown")this.#status="exchange-outcome-unknown";
    else if(this.#session)this.#status="revocation-required";
    else this.#status="cancelled";
    return this.view();
  }
  revoke(){
    if(!this.#session||!["connected","identity-review","revocation-required"].includes(this.#status))throw fail("NO_VERIFIED_SESSION");
    this.#identity=null;this.#status="revoking";
    return this.#command("revoke","POST","/v1/auth/logout",{},this.#session.token);
  }
  acceptRevocation(op,response){
    this.#require(op,"revoke");this.#op=null;
    if(response?.ok!==true){this.#status="revocation-required";throw fail("REVOCATION_UNCONFIRMED");}
    this.#session=null;this.#identity=null;this.#accountLabel=null;this.#status="idle";return this.view();
  }
}
