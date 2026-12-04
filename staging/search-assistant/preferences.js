import {normalizeConfig,ORIGINS} from "./core.js";
const KEY="xrh.search-assistant.v1",GET="XRH_SEARCH_GET_V1",CHANGE="XRH_SEARCH_CHANGE_V1",UPDATE="XRH_SEARCH_UPDATE_V1";
export function registerSearchPreferences(api){
 let queue=Promise.resolve();
 const read=async()=>normalizeConfig((await api.storage.local.get(KEY))[KEY]);
 const listener=(m,s,reply)=>{
  if(![GET,UPDATE].includes(m?.type))return false;
  let origin;try{origin=new URL(s.url).origin;}catch{}
  if(s?.id!==api.runtime.id||s.frameId!==0||!Number.isInteger(s.tab?.id)||!ORIGINS.has(origin)){reply({ok:false});return false;}
  const job=async()=>{
   let config=await read();
   if(m.type===UPDATE){
    const a=m.action;
    if(a?.kind==="prefs")config=normalizeConfig({...config,...Object.fromEntries(["collapsed","blue","language"].filter(k=>Object.hasOwn(a,k)).map(k=>[k,a[k]]))});
    else if(a?.kind==="save"){
     const n=normalizeConfig({saved:[a.item]}).saved[0];if(!n)throw Error("Invalid preset");
     const i=config.saved.findIndex(p=>p.id===n.id);
     if(i<0){if(config.saved.length>=50)throw Error("Limit");config.saved.push(n);}else config.saved[i]=n;
    }else if(a?.kind==="delete")config.saved=config.saved.filter(p=>p.id!==a.id);
    else if(a?.kind==="move"){
     const i=config.saved.findIndex(p=>p.id===a.id),j=i+(a.direction===-1?-1:1);
     if(i>=0&&j>=0&&j<config.saved.length)[config.saved[i],config.saved[j]]=[config.saved[j],config.saved[i]];
    }else throw Error("Invalid action");
    await api.storage.local.set({[KEY]:config});
   }
   reply({ok:true,config});
  };
  queue=queue.then(job).catch(()=>reply({ok:false}));return true;
 };
 const changes=(c,area)=>{if(area==="local"&&Object.hasOwn(c,KEY))void api.tabs.query({}).then(ts=>Promise.allSettled(ts.filter(t=>Number.isInteger(t.id)).map(t=>api.tabs.sendMessage(t.id,{type:CHANGE},{frameId:0})))).catch(()=>{});};
 api.runtime.onMessage.addListener(listener);api.storage.onChanged.addListener(changes);
 return ()=>{api.runtime.onMessage.removeListener(listener);api.storage.onChanged.removeListener(changes);};
}
export async function getConfig(api){const r=await api.runtime.sendMessage({type:GET});if(!r?.ok)throw Error("Preferences unavailable");return normalizeConfig(r.config);}
export async function updateConfig(api,action){const r=await api.runtime.sendMessage({type:UPDATE,action});if(!r?.ok)throw Error("Preferences unavailable");return normalizeConfig(r.config);}
export function watchConfig(api,callback){const fn=(m,s)=>{if(m?.type===CHANGE&&s.id===api.runtime.id&&!s.tab)callback();};api.runtime.onMessage.addListener(fn);return()=>api.runtime.onMessage.removeListener(fn);}
