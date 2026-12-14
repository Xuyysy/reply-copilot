// Extension-owned IndexedDB. The content script never opens it or receives its history.
import {cleanObservation,FIELDS,HISTORY_KEY,HISTORY_REVISION,observationStats,cohort} from "./history.js";
const DAY=86400000,RETENTION=365*DAY;
const validOwner=v=>typeof v==="string"&&/^[a-z0-9_]{1,15}$/.test(v);
const validId=v=>typeof v==="string"&&/^\d{1,25}$/.test(v);
const same=(a,b)=>FIELDS.every(k=>JSON.stringify(a[k])===JSON.stringify(b[k]));
export function snapshotSlot(at,createdAt){
 const age=createdAt==null?0:Math.max(0,at-createdAt);
 const interval=age<DAY?300000:age<7*DAY?1800000:age<30*DAY?7200000:DAY;
 return interval+":"+Math.floor(at/interval);
}
const wrapPoint=(owner,id,createdAt,point,slot=snapshotSlot(point.at,createdAt))=>({owner,id,slot,at:point.at,age:createdAt!=null&&point.at>=createdAt?point.at-createdAt:null,point});
const metadata=(owner,id,createdAt,point,slot)=>({owner,id,createdAt,lastAt:point.at,lastPoint:point,lastSlot:slot});

export function createCreatorStore(Dexie,api,{name="xrh-creator-history-v2"}={}){
 const db=new Dexie(name);
 db.version(1).stores({
  posts:"[owner+id],owner,lastAt,[owner+createdAt]",
  points:"[owner+id+slot],[owner+id+at],[owner+age],at",
  meta:"key"
 });
 let initialization=null;
 function initialize(){
  if(initialization)return initialization;
  initialization=(async()=>{
   const legacy=(await api.storage.local.get(HISTORY_KEY))[HISTORY_KEY];
   await db.transaction("rw",db.posts,db.points,db.meta,async()=>{
    if(await db.meta.get("legacy-imported"))return;
    const points=[],posts=new Map();
    if(Array.isArray(legacy))for(const row of legacy){
     if(!validOwner(row?.owner)||!validId(row?.id)||!Array.isArray(row.points))continue;
     for(const old of row.points){
      if(!Number.isSafeInteger(old?.at)||old.at<1142899200000||old.at>Date.now()+60000)continue;
      const v=cleanObservation({id:row.id,createdAt:row.createdAt,...Object.fromEntries(FIELDS.map(k=>[k,old[k]]))},old.at);if(!v)continue;
      // Legacy timestamps are preserved, including snapshots outside today's coarser buckets.
      const slot="legacy:"+v.point.at,key=row.owner+":"+row.id;
      points.push(wrapPoint(row.owner,row.id,v.createdAt,v.point,slot));
      const prev=posts.get(key);if(!prev||prev.lastAt<v.point.at)posts.set(key,metadata(row.owner,row.id,v.createdAt,v.point,slot));
     }
    }
    if(points.length)await db.points.bulkPut(points);
    if(posts.size)await db.posts.bulkPut([...posts.values()]);
    await db.meta.put({key:"legacy-imported",value:true});
   });
   // The old copy is removed only after the IndexedDB transaction committed.
   if(legacy!==undefined)await api.storage.local.remove(HISTORY_KEY);
  })().catch(e=>{initialization=null;throw e;});
  return initialization;
 }
 async function revise(){await api.storage.local.set({[HISTORY_REVISION]:crypto.randomUUID()});}
 async function observe(owner,rows,now=Date.now()){
  if(!validOwner(owner))throw Error("Invalid owner");
  await initialize();
  let changed=false;
  const valid=rows.slice(0,100).map(r=>cleanObservation(r,now)).filter(Boolean),ids=[...new Set(valid.map(r=>r.id))];
  await db.transaction("rw",db.posts,db.points,db.meta,async()=>{
   const prune=await db.meta.get("last-prune");
   if(!prune||now-prune.value>=DAY){
    const droppedPoints=await db.points.where("at").below(now-RETENTION).delete();
    const droppedPosts=await db.posts.where("lastAt").below(now-RETENTION).delete();
    await db.meta.put({key:"last-prune",value:now});changed=!!(droppedPoints||droppedPosts);
   }
   const existing=await db.posts.bulkGet(ids.map(id=>[owner,id])),byId=new Map(existing.filter(Boolean).map(r=>[r.id,r]));
   const pointWrites=new Map(),postWrites=new Map();
   for(const v of valid){
    const prior=byId.get(v.id);if(prior&&prior.lastAt>now)continue;
    const createdAt=v.createdAt??prior?.createdAt??null,slot=snapshotSlot(now,createdAt);
    if(prior?.lastSlot===slot&&prior.createdAt===createdAt&&same(prior.lastPoint,v.point))continue;
    const next=metadata(owner,v.id,createdAt,v.point,slot);
    pointWrites.set(v.id,wrapPoint(owner,v.id,createdAt,v.point,slot));postWrites.set(v.id,next);byId.set(v.id,next);
   }
   if(pointWrites.size){await db.points.bulkPut([...pointWrites.values()]);await db.posts.bulkPut([...postWrites.values()]);changed=true;}
  });
  if(changed)await revise();
  const stats={};
  // Only the last few points are needed on the inline card. Full history is read on demand.
  await Promise.all(ids.map(async id=>{
   const points=await db.points.where("[owner+id+at]").between([owner,id,Dexie.minKey],[owner,id,Dexie.maxKey],true,true).reverse().limit(12).toArray();
   if(points.length)stats[id]=observationStats(points.reverse().map(p=>p.point));
  }));
  return stats;
 }
 async function read(owner,id,live=null){
  if(!validOwner(owner)||!validId(id))throw Error("Invalid selection");
  await initialize();
  return db.transaction("r",db.posts,db.points,async()=>{
   const posts=await db.posts.where("owner").equals(owner).toArray(),meta=posts.find(r=>r.id===id);
   if(!meta&&!live)return null;
   const saved=await db.points.where("[owner+id+at]").between([owner,id,Dexie.minKey],[owner,id,Dexie.maxKey],true,true).toArray();
   const points=saved.map(p=>p.point);
   if(live?.point&&(!points.length||(FIELDS.slice(0,-1).some(k=>live.point[k])&&live.point.at>points.at(-1).at)))points.push(live.point);
   const selected={owner,id,createdAt:meta?.createdAt??live?.createdAt??null,points};
   const rows=posts.map(p=>({owner:p.owner,id:p.id,createdAt:p.createdAt,points:[p.lastPoint]}));
   const current=points.at(-1),age=selected.createdAt!=null&&current?current.at-selected.createdAt:0;
   let comparison=null;
   if(age>=300000&&current.views&&!current.views.approx){
    const postsById=new Map(posts.map(p=>[p.id,p])),closest=new Map();
    await db.points.where("[owner+age]").between([owner,age*.8],[owner,age*1.25],true,true).each(p=>{
     if(p.id===id||!p.point.views||p.point.views.approx)return;
     const m=postsById.get(p.id);if(!m?.createdAt)return;
     const distance=Math.abs(p.at-m.createdAt-age),old=closest.get(p.id);
     if(!old||distance<old.distance)closest.set(p.id,{distance,row:{owner,id:p.id,createdAt:m.createdAt,points:[p.point]}});
    });
    comparison=cohort([...closest.values()].map(v=>v.row),selected,current);
   }
   return {rows,selected,comparison};
  });
 }
 async function clear(){
  // Remove the legacy copy first so a later migration cannot restore deleted data.
  await api.storage.local.remove(HISTORY_KEY);
  await db.transaction("rw",db.posts,db.points,db.meta,async()=>{
   await db.posts.clear();await db.points.clear();await db.meta.clear();await db.meta.put({key:"legacy-imported",value:true});
  });
  await revise();
 }
 return {observe,read,clear,initialize,close:()=>db.close()};
}
