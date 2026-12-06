// Local fixture only. This is an adapter to the isolated Userscripts GM API,
// not a cross-tab lock. Never substitute localStorage or page-world storage.
import {LocalMvpSession} from "./local-mvp-session.mjs";
const KEY="rh-ios-fixture-v1",DEVICE="rh-ios-fixture-device-v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=()=>Object.assign(new Error("STORAGE_RECOVERY_REQUIRED"),{code:"STORAGE_RECOVERY_REQUIRED"});
export async function createLocalGmSession({gm,fetchImpl,randomUUID,clock=Date.now}){
 if(typeof gm?.getValue!=="function"||typeof gm?.setValue!=="function"||typeof fetchImpl!=="function"||typeof randomUUID!=="function")throw fail();
 const get=key=>gm.getValue(key,null);
 const set=async(key,value)=>{await gm.setValue(key,value);if(await get(key)!==value)throw fail();};
 let deviceId=await get(DEVICE);
 if(deviceId===null){deviceId=randomUUID();if(!UUID.test(deviceId))throw fail();await set(DEVICE,deviceId);}
 if(typeof deviceId!=="string"||!UUID.test(deviceId))throw fail();
 const storage={
  async get(key){if(key!==KEY)throw fail();return get(KEY);},
  async set(key,value){if(key!==KEY||typeof value!=="string"||value.length>8192)throw fail();await set(KEY,value);}
 };
 return new LocalMvpSession({deviceId,clock,verificationOrigin:"http://127.0.0.1:5173",storage,fetchImpl});
}
