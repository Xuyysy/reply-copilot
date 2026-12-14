// Bounded extension-local observations. No page-world relay payloads enter this store.
export const HISTORY_KEY="xrh.creator.history.v1",SESSION_KEY="xrh.creator.sessions.v1";
export const HISTORY_OBSERVE="XRH_CREATOR_OBSERVE_V1",HISTORY_OPEN="XRH_CREATOR_OPEN_V1",HISTORY_CLEAR="XRH_CREATOR_CLEAR_V1";
export const FIELDS=["views","likes","replies","reposts","bookmarks","quotes","followers"];
const DAY=86400000,BUCKET=300000,MAX_POSTS=250,MAX_POINTS=48;
const handle=v=>typeof v==="string"&&/^[a-z0-9_]{1,15}$/.test(v);
const id=v=>typeof v==="string"&&/^\d{1,25}$/.test(v);
const valid=n=>n&&Number.isSafeInteger(n.value)&&n.value>=0&&typeof n.approx==="boolean";
export function cleanObservation(raw,now=Date.now()){
 if(!raw||!id(raw.id))return null;
 const point={at:now};
 for(const k of FIELDS)point[k]=valid(raw[k])?{value:raw[k].value,approx:raw[k].approx}:null;
 if(!FIELDS.slice(0,-1).some(k=>point[k]))return null;
 const createdAt=Number.isSafeInteger(raw.createdAt)&&raw.createdAt>=1142899200000&&raw.createdAt<=now+60000?raw.createdAt:null;
 return {id:raw.id,createdAt,point};
}
export function addObservations(old,owner,rows,now=Date.now()){
 const input=Array.isArray(old)?old:[];
 const all=input.filter(r=>r&&handle(r.owner)&&id(r.id)&&Array.isArray(r.points)&&r.points.length&&r.points.at(-1).at>=now-30*DAY).map(r=>({...r,points:r.points.filter(p=>p.at>=now-30*DAY).slice(-MAX_POINTS)}));
 const map=new Map(all.map(r=>[r.owner+":"+r.id,r]));
 let changed=all.length!==input.length||all.some(r=>r.points.length!==input.find(p=>p.owner===r.owner&&p.id===r.id)?.points.length);
 for(const raw of rows.slice(0,100)){
  const v=cleanObservation(raw,now);if(!v)continue;
  const key=owner+":"+v.id,prior=map.get(key);
  const points=(prior?.points??[]).filter(p=>p.at>=now-30*DAY);
  const last=points.at(-1);
  if(last&&Math.floor(last.at/BUCKET)===Math.floor(now/BUCKET)){
   // A new snapshot replaces the bucket as one observation; never merge
   // missing fields from different times into a fake simultaneous measurement.
   if(FIELDS.every(k=>JSON.stringify(last[k])===JSON.stringify(v.point[k]))&&(!v.createdAt||v.createdAt===prior?.createdAt))continue;
   points.pop();
  }
  points.push(v.point);map.set(key,{owner,id:v.id,createdAt:v.createdAt??prior?.createdAt??null,points:points.slice(-MAX_POINTS)});changed=true;
 }
 const result=[...map.values()].sort((a,b)=>b.points.at(-1).at-a.points.at(-1).at).slice(0,MAX_POSTS);
 return {rows:result,changed:changed||result.length!==all.length};
}
export function observationStats(points){
 const exact=points.filter(p=>valid(p.views)&&!p.views.approx).sort((a,b)=>a.at-b.at);
 const speeds=[];for(let i=1;i<exact.length;i++){
  const a=exact[i-1],b=exact[i],minutes=(b.at-a.at)/60000;
  if(minutes>=2&&minutes<=30&&b.views.value>=a.views.value)speeds.push({at:b.at,from:a.at,value:(b.views.value-a.views.value)/minutes,delta:b.views.value-a.views.value});
 }
 const last=exact.at(-1),recent=speeds.at(-1);
 const current=recent&&recent.at===last?.at&&last.at===points.at(-1)?.at?recent:null,prev=speeds.at(-2);
 return {recent:current?.value??null,delta:current?.delta??null,minutes:current?(current.at-current.from)/60000:null,peak:speeds.length?Math.max(...speeds.map(s=>s.value)):null,acceleration:current&&prev&&prev.at===current.from?(current.value-prev.value)/(((current.at+current.from)-(prev.at+prev.from))/120000):null,series:exact.slice(-12).map(p=>({at:p.at,value:p.views.value}))};
}
export function cohort(rows,selected,point){
 if(!selected?.createdAt||!point?.views||point.views.approx)return null;
 const age=point.at-selected.createdAt;if(age<300000)return null;
 const values=[];
 for(const r of rows){if(r.id===selected.id||r.owner!==selected.owner||!r.createdAt)continue;
  const match=r.points.filter(p=>p.views&&!p.views.approx&&(p.at-r.createdAt)/age>=0.8&&(p.at-r.createdAt)/age<=1.25).sort((a,b)=>Math.abs(a.at-r.createdAt-age)-Math.abs(b.at-r.createdAt-age))[0];if(match)values.push(match.views.value);
 }
 if(values.length<5)return null;
 values.sort((a,b)=>a-b);const n=values.length,median=(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2;
 return {samples:n,rank:1+values.filter(x=>x>point.views.value).length,total:n+1,median};
}
export function registerCreatorHistory(api,{settings,path}){
 let queue=Promise.resolve();
 const own=(s,owner)=>{try{const u=new URL(s.url);return s.id===api.runtime.id&&s.frameId===0&&Number.isInteger(s.tab?.id)&&["https://x.com","https://twitter.com"].includes(u.origin)&&!u.username&&!u.password&&handle(owner)&&u.pathname.replace(/\/$/,"").toLowerCase()==="/"+owner;}catch{return false;}};
 const extension=(s)=>{try{const u=new URL(s.url);return s.id===api.runtime.id&&s.frameId===0&&u.protocol==="chrome-extension:"&&u.host===api.runtime.id&&[new URL(api.runtime.getURL(path)).pathname,"/options/options.html"].includes(u.pathname);}catch{return false;}};
 const handler=(m,s,reply)=>{
  if(![HISTORY_OBSERVE,HISTORY_OPEN,HISTORY_CLEAR].includes(m?.type))return false;
  if(m.type===HISTORY_CLEAR?!extension(s):!own(s,m.owner)){reply({ok:false});return false;}
  if(m.type===HISTORY_OBSERVE&&(!Array.isArray(m.rows)||m.rows.length>100)){reply({ok:false});return false;}
  if(m.type===HISTORY_OPEN&&!cleanObservation(m.row)){reply({ok:false});return false;}
  const work=async()=>{
   if(m.type===HISTORY_CLEAR){await api.storage.local.remove(HISTORY_KEY);await api.storage.session.remove(SESSION_KEY);return {ok:true};}
   const pref=await settings();
   if(!pref.posts)return {ok:false};
   const now=Date.now(),enabled=pref.history===true;
   const old=enabled?(await api.storage.local.get(HISTORY_KEY))[HISTORY_KEY]??[]:[];
   const input=m.type===HISTORY_OPEN?[m.row]:m.rows;
   const result=enabled?addObservations(old,m.owner,input,now):{rows:[],changed:false};
   if(enabled&&result.changed)await api.storage.local.set({[HISTORY_KEY]:result.rows});
   if(m.type===HISTORY_OBSERVE){
    const visible=new Set(input.map(r=>r?.id));
    const stats=Object.fromEntries(result.rows.filter(r=>r.owner===m.owner&&visible.has(r.id)).map(r=>[r.id,observationStats(r.points)]));
    return {ok:true,stats};
   }
   const row=cleanObservation(m.row,now),token=globalThis.crypto.randomUUID(),sessions=(await api.storage.session.get(SESSION_KEY))[SESSION_KEY]??{};
   const next=Object.fromEntries(Object.entries(sessions).filter(([,v])=>v?.expires>now).slice(-7));
   next[token]={owner:m.owner,id:row.id,row,expires:now+30*60000};
   await api.storage.session.set({[SESSION_KEY]:next});
   await api.tabs.create({url:api.runtime.getURL(path)+"#"+token,active:true});
   return {ok:true};
  };
  const task=queue.then(work);queue=task.catch(()=>{});void task.then(reply,()=>reply({ok:false}));return true;
 };
 api.runtime.onMessage.addListener(handler);return ()=>api.runtime.onMessage.removeListener(handler);
}
