(() => {
 if(!["https://x.com","https://twitter.com"].includes(location.origin)||!chrome.runtime?.getURL)return;
 let generation=0,dispose=null,status="initializing";
 // Only the extension can ask for this fixed, anonymous diagnostic state.
 chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message?.type!=="XRH_DISCOVERY_ENTRY_STATUS_V1"||sender.id!==chrome.runtime.id)return;
  reply({status});
 });
 async function start(){
  const g=++generation;status="initializing";
  try{
   const mod=await import(chrome.runtime.getURL("staging/discovery/staging-entry.js"));
   if(g!==generation)return;
   const stop=await mod.mountStagingDiscovery({onStatus:value=>{if(g===generation)status=value;}});
   if(g!==generation){await stop();return;}
   dispose=stop;
  }catch{/* Preserve native X; never dump URLs, account information or exception bodies. */
   if(g===generation)status="initialization_failed";
   console.warn("[X Reply Helper] 发现新人入口初始化失败（discovery_bootstrap_failed）。");
  }
 }
 function stop(){generation++;status="inactive";const old=dispose;dispose=null;if(old)void Promise.resolve().then(old).catch(()=>{});}
 window.addEventListener("pagehide",stop);
 window.addEventListener("pageshow",event=>{if(event.persisted)void start()});
 void start();
})();
