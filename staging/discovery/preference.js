import {buildSearchPlan} from "./query-plan.js";
export const DISCOVERY_ENABLED_KEY="xrh.discovery.enabled.v1";
export const DISCOVERY_LANGUAGE_KEY="xrh.discovery.language.v1";
export const DISCOVERY_LANGUAGES=Object.freeze(["all","zh","en"]);
export function normalizeDiscoveryLanguage(value){return DISCOVERY_LANGUAGES.includes(value)?value:"all";}
function createLocalPreference(chromeApi,key,decode,valid,fallback){
 const local=chromeApi.storage.local,changes=chromeApi.storage.onChanged;
 async function read(){const values=await local.get(key);return decode(values[key]);}
 async function write(value){if(!valid(value))throw Error("invalid_preference");await local.set({[key]:value});return value;}
 function subscribe(listener){
  let live=true,revision=0;
  const notify=v=>{if(live)listener(v)};
  const handler=(delta,area)=>{if(area==="local"&&Object.hasOwn(delta,key)){revision++;notify(decode(delta[key]?.newValue));}};
  changes.addListener(handler);
  const initial=revision;read().then(v=>{if(revision===initial)notify(v)},()=>{if(revision===initial)notify(fallback)});
  return ()=>{live=false;changes.removeListener(handler)};
 }
 return {read,write,subscribe};
}
export function createDiscoveryPreference(chromeApi){return createLocalPreference(chromeApi,DISCOVERY_ENABLED_KEY,v=>v===true,v=>typeof v==="boolean",false);}
export function createDiscoveryLanguagePreference(chromeApi){return createLocalPreference(chromeApi,DISCOVERY_LANGUAGE_KEY,normalizeDiscoveryLanguage,v=>DISCOVERY_LANGUAGES.includes(v),"all");}

export const DISCOVERY_TOPICS_KEY="xrh.discovery.topics.v1";
// Each non-empty line represents an OR group; separate terms with commas.
export function parseDiscoveryTopics(text){
 if(typeof text!=="string"||text.length>1500)throw Error("invalid_topic");
 const groups=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>line.split(/[,，]/).map(word=>word.trim().normalize("NFKC")));
 if(groups.length)buildSearchPlan(groups);
 return groups;
}
function validTopics(value){try{if(!Array.isArray(value))return false;if(value.length)buildSearchPlan(value);return true;}catch{return false;}}
export const normalizeDiscoveryTopics=v=>validTopics(v)?v.map(g=>g.slice()):[];
export function createDiscoveryTopicsPreference(chromeApi){return createLocalPreference(chromeApi,DISCOVERY_TOPICS_KEY,normalizeDiscoveryTopics,validTopics,[]);}

export const RELATIONSHIP_ENABLED_KEY="xrh.relationship.enabled.v1";
export function createRelationshipPreference(chromeApi){return createLocalPreference(chromeApi,RELATIONSHIP_ENABLED_KEY,v=>v!==false,v=>typeof v==="boolean",true);}
