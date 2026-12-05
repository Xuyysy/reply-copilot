import {normalizeConfig,normalizeFilters,buildQuery,searchUrl,ORIGINS} from "./core.js";
const KEY="xrh.search-assistant.v1",GET="XRH_SEARCH_GET_V1",CHANGE="XRH_SEARCH_CHANGE_V1",UPDATE="XRH_SEARCH_UPDATE_V1";
export function registerSearchPreferences(api){
 let queue=Promise.resolve();
 const activeKey=tab=>"xrh.search.active.v1."+tab;
 const validOwner=v=>typeof v==="string"&&/^[a-z0-9_]{1,15}$/.test(v);
 const activeTypes=["XRH_SEARCH_START_V1","XRH_SEARCH_ACTIVE_V1"];
 const read=async()=>normalizeConfig((await api.storage.local.get(KEY))[KEY]);
 const listener=(m,s,reply)=>{
  if(![GET,UPDATE,...activeTypes].includes(m?.type))return false;
  let origin;try{origin=new URL(s.url).origin;}catch{}
  if(s?.id!==api.runtime.id||s.frameId!==0||!Number.isInteger(s.tab?.id)||!ORIGINS.has(origin)){reply({ok:false});return false;}
  const job=async()=>{
   const key=activeKey(s.tab.id);
   if(m.type==="XRH_SEARCH_START_V1"){
    const f=normalizeFilters(m.filters),url=searchUrl(f,origin);
    if(f.relationship!=="all"&&!validOwner(m.owner))throw Error("Viewer unknown");
    if(validOwner(m.owner)){
     await api.storage.session.set({[key]:{owner:m.owner,origin,query:buildQuery(f),filters:f,at:Date.now()}});
    }else await api.storage.session.remove(key);
    reply({ok:true,url});return;
   }
   if(m.type==="XRH_SEARCH_ACTIVE_V1"){
    const v=(await api.storage.session.get(key))[key];let active=null;
    const u=new URL(s.url);
    const now=Date.now(),sort=u.searchParams.get("f");
    if(v&&validOwner(m.owner)&&v.owner===m.owner&&v.origin===origin&&Number.isFinite(v.at)&&now>=v.at&&now-v.at<1800000&&u.pathname==="/search"&&u.searchParams.get("q")===v.query&&(v.filters?.sort==="latest"?sort==="live":sort===null||sort==="top"))active={owner:v.owner,query:v.query,filters:normalizeFilters(v.filters),expiresAt:v.at+1800000};
    else if(v)await api.storage.session.remove(key);
    reply({ok:true,active});return;
   }
   let config=await read();
   if(m.type===UPDATE){
    const a=m.action;
    if(a?.kind==="prefs")config=normalizeConfig({...config,...Object.fromEntries(["collapsed","blue","language","uiLanguage","creatorFocus"].filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]))});
    else if(a?.kind==="save"){
     const n=normalizeConfig({saved:[a.item]}).saved[0];if(!n||!buildQuery(n.filters)||!["create","edit"].includes(a.mode)){reply({ok:false,code:"invalid"});return;}
     const i=config.saved.findIndex(p=>p.id===n.id);
     // An edit must never recreate a template deleted in another tab.
     // A lost create response may be retried with the exact same stable ID.
     if(a.mode==="edit"){
      if(i<0){reply({ok:false,code:"conflict"});return;}
      config.saved[i]=n;
     }else if(i>=0){
      if(JSON.stringify(config.saved[i])!==JSON.stringify(n)){reply({ok:false,code:"conflict"});return;}
      reply({ok:true,config});return;
     }else{
      if(config.saved.length>=50){reply({ok:false,code:"limit"});return;}
      config.saved.push(n);
     }
    }else if(a?.kind==="delete")config.saved=config.saved.filter(p=>p.id!==a.id);
    else if(a?.kind==="move"){
     if(![-1,1].includes(a.direction)){reply({ok:false,code:"invalid"});return;}
     const i=config.saved.findIndex(p=>p.id===a.id),j=i+a.direction;
     if(i>=0&&j>=0&&j<config.saved.length)[config.saved[i],config.saved[j]]=[config.saved[j],config.saved[i]];
    }else throw Error("Invalid action");
    await api.storage.local.set({[KEY]:config});
   }
   reply({ok:true,config});
  };
  queue=queue.then(job).catch(()=>reply({ok:false,code:"storage"}));return true;
 };
 const changes=(c,area)=>{if(area==="local"&&Object.hasOwn(c,KEY))void api.tabs.query({}).then(ts=>Promise.allSettled(ts.filter(t=>Number.isInteger(t.id)).map(t=>api.tabs.sendMessage(t.id,{type:CHANGE},{frameId:0})))).catch(()=>{});};
 const removed=tab=>{void api.storage.session.remove(activeKey(tab)).catch(()=>{});};
 api.tabs.onRemoved.addListener(removed);
 api.runtime.onMessage.addListener(listener);api.storage.onChanged.addListener(changes);
 return ()=>{api.runtime.onMessage.removeListener(listener);api.storage.onChanged.removeListener(changes);api.tabs.onRemoved.removeListener(removed);};
}
export async function getConfig(api){const r=await api.runtime.sendMessage({type:GET});if(!r?.ok)throw Error("Preferences unavailable");return normalizeConfig(r.config);}
export async function updateConfig(api,action){const r=await api.runtime.sendMessage({type:UPDATE,action});if(!r?.ok){const e=Error("Preferences unavailable");e.code=["limit","conflict","invalid"].includes(r?.code)?r.code:"storage";throw e;}return normalizeConfig(r.config);}
export function watchConfig(api,callback){const fn=(m,s)=>{if(m?.type===CHANGE&&s.id===api.runtime.id&&!s.tab)callback();};api.runtime.onMessage.addListener(fn);return()=>api.runtime.onMessage.removeListener(fn);}

export async function startSearch(api,filters,owner){const r=await api.runtime.sendMessage({type:"XRH_SEARCH_START_V1",filters,owner});if(!r?.ok||typeof r.url!=="string")throw Error("Search unavailable");return r.url;}
export async function getActiveSearch(api,owner){const r=await api.runtime.sendMessage({type:"XRH_SEARCH_ACTIVE_V1",owner});return r?.ok?r.active:null;}
