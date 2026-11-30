import {validId,revalidateCandidate,selectFeed} from "./model.js";
export function snapshotFromResult(result,owner,now){
 if(!validId(owner)||result?.ownerUserId!==owner||!Number.isSafeInteger(now)||now<=0||!["page_limit","source_exhausted"].includes(result.reason)||!Number.isSafeInteger(result.pages)||result.pages<1||result.pages>12||!Array.isArray(result.candidates)||result.candidates.length>100||!Number.isSafeInteger(result.unknownOrRejected)||result.unknownOrRejected<0||result.unknownOrRejected>1200)throw Error("invalid_snapshot");
 const rows=[],ids=new Set();
 for(const c of result.candidates){const v=revalidateCandidate(c,owner,now);if(!v||ids.has(v.postId))throw Error("invalid_candidate");ids.add(v.postId);rows.push(v);}
 return {ownerUserId:owner,capturedAt:now,reason:result.reason,pages:result.pages,unknownOrRejected:result.unknownOrRejected,candidates:rows};
}

export function viewSnapshot(snapshot,owner,now,options={}){
 if(!snapshot||snapshot.ownerUserId!==owner||!validId(owner)||!Number.isSafeInteger(now)||!Number.isSafeInteger(snapshot.capturedAt)||snapshot.capturedAt>now||now-snapshot.capturedAt>900000||!Array.isArray(snapshot.candidates)||snapshot.candidates.length>100||!["page_limit","source_exhausted"].includes(snapshot.reason))return null;
 const candidates=snapshot.candidates.map(c=>revalidateCandidate(c,owner,now)).filter(Boolean);
 return {ownerUserId:owner,capturedAt:snapshot.capturedAt,reason:snapshot.reason,posts:selectFeed(candidates,now,options),expired:candidates.length!==snapshot.candidates.length};
}

const DB_NAME="xrh-discovery-v1";
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error("storage_error"));});
function done(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error??Error("transaction_aborted"));});}
async function transaction(db,mode,work){
 const tx=db.transaction(["session","snapshots"],mode),finished=done(tx);finished.catch(()=>{});
 try{const result=await work(tx);await finished;return result;}catch(e){try{tx.abort();}catch{}await finished.catch(()=>{});throw e;}
}
async function assertSession(tx,session){
 const active=await req(tx.objectStore("session").get("active"));
 if(!active||!validId(session?.ownerUserId)||active.ownerUserId!==session.ownerUserId||active.token!==session.token)throw Error("stale_session");
}
export async function openDiscoveryRepository(factory=globalThis.indexedDB,{clock=Date.now,uuid=()=>globalThis.crypto.randomUUID()}={}){
 if(!factory)throw Error("storage_unavailable");
 const r=factory.open(DB_NAME,1);r.onupgradeneeded=()=>{r.result.createObjectStore("session",{keyPath:"key"});r.result.createObjectStore("snapshots",{keyPath:"ownerUserId"});};
 const db=await new Promise((resolve,reject)=>{
  let settled=false;
  const finish=(error,value)=>{if(settled){value?.close();return;}settled=true;clearTimeout(timer);if(error)reject(error);else resolve(value);};
  const timer=setTimeout(()=>finish(Error("storage_unavailable")),5000);
  r.onsuccess=()=>finish(null,r.result);
  r.onerror=()=>finish(Error("storage_unavailable"));
  r.onblocked=()=>finish(Error("storage_unavailable"));
 });db.onversionchange=()=>db.close();
 async function begin(ownerUserId){
  if(!validId(ownerUserId))throw Error("owner_unverified");
  const session={key:"active",ownerUserId,token:uuid()};
  await transaction(db,"readwrite",async tx=>{
   const store=tx.objectStore("snapshots"),all=await req(store.getAll()),now=clock();
   const fresh=all.filter(x=>Number.isSafeInteger(x.capturedAt)&&x.capturedAt<=now&&now-x.capturedAt<=900000).sort((a,b)=>b.capturedAt-a.capturedAt);
   const keep=new Set(fresh.slice(0,7).map(x=>x.ownerUserId));for(const row of all)if(!keep.has(row.ownerUserId))await req(store.delete(row.ownerUserId));
   await req(tx.objectStore("session").put(session));
  });return Object.freeze(session);
 }
 async function replace(session,result,{signal}={}){
  if(signal?.aborted)throw Error("cancelled");
  const snap=snapshotFromResult(result,session?.ownerUserId,clock());
  return transaction(db,"readwrite",async tx=>{await assertSession(tx,session);if(signal?.aborted)throw Error("cancelled");const store=tx.objectStore("snapshots");await req(store.put(snap));if(signal?.aborted)throw Error("cancelled");return snap.candidates.length;});
 }
 async function read(session,options={}){return transaction(db,"readonly",async tx=>{await assertSession(tx,session);const snap=await req(tx.objectStore("snapshots").get(session.ownerUserId));return viewSnapshot(snap,session.ownerUserId,clock(),options);});}
 async function clear(session){return transaction(db,"readwrite",async tx=>{await assertSession(tx,session);await req(tx.objectStore("snapshots").delete(session.ownerUserId));});}
 async function end(session){return transaction(db,"readwrite",async tx=>{const store=tx.objectStore("session"),active=await req(store.get("active"));if(active?.token===session?.token&&active.ownerUserId===session.ownerUserId)await req(store.delete("active"));});}
 return {begin,replace,read,clear,end,close:()=>db.close()};
}
