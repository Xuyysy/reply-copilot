export const DISCOVERY_ENABLED_KEY="xrh.discovery.enabled.v1";
export function createDiscoveryPreference(chromeApi){
 const local=chromeApi.storage.local,changes=chromeApi.storage.onChanged;
 async function read(){const values=await local.get(DISCOVERY_ENABLED_KEY);return values[DISCOVERY_ENABLED_KEY]===true;}
 async function write(enabled){if(typeof enabled!=="boolean")throw Error("invalid_preference");await local.set({[DISCOVERY_ENABLED_KEY]:enabled});return enabled;}
 function subscribe(listener){
  let live=true,revision=0;
  const notify=v=>{if(live)listener(v)};
  const handler=(delta,area)=>{if(area==="local"&&Object.hasOwn(delta,DISCOVERY_ENABLED_KEY)){revision++;notify(delta[DISCOVERY_ENABLED_KEY]?.newValue===true);}};
  changes.addListener(handler);
  const initial=revision;read().then(v=>{if(revision===initial)notify(v)},()=>{if(revision===initial)notify(false)});
  return ()=>{live=false;changes.removeListener(handler)};
 }
 return {read,write,subscribe};
}
