// Isolated Userscripts GM adapter with same-origin operation locks.
// Local and Staging have independent keys; no Production or arbitrary profile.
import {LocalMvpSession,STAGING_KEY} from "./local-mvp-session.mjs";
import {IOS_STAGING_WEB} from "./local-ios-transport.mjs";
const LOCAL=Object.freeze({key:"rh-ios-fixture-v1",device:"rh-ios-fixture-device-v1",lock:"rh-ios-local-mvp-storage-v1",web:"http://127.0.0.1:5173",profile:"local"});
const STAGING=Object.freeze({key:STAGING_KEY,device:"rh-ios-staging-device-v1",lock:"rh-ios-staging-storage-v1",web:IOS_STAGING_WEB,profile:"staging"});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=()=>Object.assign(new Error("STORAGE_RECOVERY_REQUIRED"),{code:"STORAGE_RECOVERY_REQUIRED"});
export function createLocalGmSession(options){return createGmSession(options,LOCAL);}
export function createStagingGmSession(options){return createGmSession(options,STAGING);}
async function createGmSession({gm,fetchImpl,randomUUID,locks,clock=Date.now},config){
 const {key:KEY,device:DEVICE}=config;
 if(typeof gm?.getValue!=="function"||typeof gm?.setValue!=="function"||typeof fetchImpl!=="function"||typeof randomUUID!=="function"||typeof locks?.request!=="function")throw fail();
 // This lock coordinates cooperative same-origin tabs, not hostile page
 // scripts or unrelated origins. Both profiles are separately scoped.
 // Never fall back to an unlocked operation if the platform lacks Web Locks.
 const runExclusive=fn=>locks.request(config.lock,{mode:"exclusive",ifAvailable:true},lock=>{
  if(!lock)throw Object.assign(new Error("BUSY"),{code:"BUSY"});
  return fn();
 });
 const get=key=>gm.getValue(key,null);
 const set=async(key,value)=>{await gm.setValue(key,value);if(await get(key)!==value)throw fail();};
 const deviceId=await runExclusive(async()=>{
  let id=await get(DEVICE);
  if(id===null){id=randomUUID();if(!UUID.test(id))throw fail();await set(DEVICE,id);}
  if(typeof id!=="string"||!UUID.test(id))throw fail();
  return id;
 });
 const storage={runExclusive,
  async get(key){if(key!==KEY)throw fail();return get(KEY);},
  async set(key,value){if(key!==KEY||typeof value!=="string"||value.length>8192)throw fail();await set(KEY,value);}
 };
 return new LocalMvpSession({deviceId,clock,verificationOrigin:config.web,storage,fetchImpl,profile:config.profile});
}
