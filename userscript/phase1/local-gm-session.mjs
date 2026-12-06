// Local fixture only. This is an adapter to the isolated Userscripts GM API,
// with same-origin operation locks. Never substitute localStorage or page-world storage.
import {LocalMvpSession} from "./local-mvp-session.mjs";
const KEY="rh-ios-fixture-v1",DEVICE="rh-ios-fixture-device-v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=()=>Object.assign(new Error("STORAGE_RECOVERY_REQUIRED"),{code:"STORAGE_RECOVERY_REQUIRED"});
export async function createLocalGmSession({gm,fetchImpl,randomUUID,locks,clock=Date.now}){
 if(typeof gm?.getValue!=="function"||typeof gm?.setValue!=="function"||typeof fetchImpl!=="function"||typeof randomUUID!=="function"||typeof locks?.request!=="function")throw fail();
 // This lock coordinates cooperative same-origin tabs, not hostile page
 // scripts or unrelated origins. The native fixture is exact loopback only.
 // Never fall back to an unlocked operation if the platform lacks Web Locks.
 const runExclusive=fn=>locks.request("rh-ios-local-mvp-storage-v1",{mode:"exclusive",ifAvailable:true},lock=>{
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
 return new LocalMvpSession({deviceId,clock,verificationOrigin:"http://127.0.0.1:5173",storage,fetchImpl});
}
