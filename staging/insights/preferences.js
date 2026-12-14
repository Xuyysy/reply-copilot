import {registerCreatorHistory} from "./history.js";
const KEY="xrh.insights.settings.v1",GET="XRH_INSIGHTS_GET_V1",CHANGE="XRH_INSIGHTS_CHANGED_V1",HELP="XRH_INSIGHTS_HELP_V1";
export const RELATION_TOPICS=Object.freeze({"↔":"mutual","←":"incoming","→":"outgoing","–":"neither","?":"unknown","→?":"outgoing-partial","?←":"incoming-partial","–?":"not-outgoing-partial","?–":"not-incoming-partial"});
export const METRIC_TOPICS=Object.freeze(["followers","pace","priority","relative","breakout","reach","propagation","interaction-breakdown","approx","more","account","ratio","engagement","views-replies","recent"]);
const allowedTopics=new Set(["overview",...Object.values(RELATION_TOPICS),...METRIC_TOPICS]);
export const validHelpTopic=topic=>typeof topic==="string"&&allowedTopics.has(topic);
export function openInsightHelp(api,topic){if(!validHelpTopic(topic))return;try{void api.runtime.sendMessage({type:HELP,topic}).catch(()=>{});}catch{}}

export const defaults=Object.freeze({relationships:true,accounts:true,posts:true,history:true});
export function normalize(v){return Object.fromEntries(Object.keys(defaults).map(k=>[k,typeof v?.[k]==="boolean"?v[k]:defaults[k]]));}
function xOrigin(url){try{const u=new URL(url);return ["https://x.com","https://twitter.com"].includes(u.origin)&&!u.username&&!u.password;}catch{return false;}}
export function registerInsightsPreferences(api,store){
 const onMessage=(m,s,reply)=>{if(m?.type!==GET&&m?.type!==HELP)return false;if(s?.id!==api.runtime.id||s.frameId!==0||!Number.isInteger(s.tab?.id)||!xOrigin(s.url)){reply({ok:false});return false;}
  if(m.type===HELP){if(!validHelpTopic(m.topic)){reply({ok:false});return false;}const url=api.runtime.getURL("options/options.html")+"#xrh-insight-help-"+m.topic;void api.tabs.create({url,active:true}).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;}
  void api.storage.local.get(KEY).then(v=>reply({ok:true,settings:normalize(v[KEY])}),()=>reply({ok:false}));return true;};
 const onChange=(changes,area)=>{if(area!=="local"||!Object.hasOwn(changes,KEY))return;void api.tabs.query({}).then(tabs=>Promise.allSettled(tabs.filter(t=>Number.isInteger(t.id)&&(!t.url||xOrigin(t.url))).map(t=>api.tabs.sendMessage(t.id,{type:CHANGE},{frameId:0})))).catch(()=>{});};
 const stopHistory=registerCreatorHistory(api,{store,settings:()=>readSettings(api),path:new URL("./analytics.html",import.meta.url).pathname.replace(/^\//,"")});
 api.runtime.onMessage.addListener(onMessage);api.storage.onChanged.addListener(onChange);return ()=>{stopHistory();api.runtime.onMessage.removeListener(onMessage);api.storage.onChanged.removeListener(onChange);};
}
export async function readSettings(api){return normalize((await api.storage.local.get(KEY))[KEY]);}
export async function writeSettings(api,value){const n=normalize(value);await api.storage.local.set({[KEY]:n});return n;}
export function subscribeSettings(api,onChange){
 let alive=true,seq=0;const disabled={relationships:false,accounts:false,posts:false,history:false};
 const refresh=async()=>{const rev=++seq;let value=disabled,ok=false;try{const r=await api.runtime.sendMessage({type:GET});if(r?.ok===true){value=normalize(r.settings);ok=true;}}catch{}if(alive&&rev===seq)onChange(value,{ok});};
 const listener=(m,s)=>{if(m?.type===CHANGE&&s?.id===api.runtime.id&&!s.tab)void refresh();};
 api.runtime.onMessage.addListener(listener);void refresh();return ()=>{alive=false;seq++;api.runtime.onMessage.removeListener(listener);};
}
