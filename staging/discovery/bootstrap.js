(() => {
 if(!["https://x.com","https://twitter.com"].includes(location.origin)||!chrome.runtime?.getURL)return;
 let generation=0,dispose=null;
 async function start(){
  const g=++generation;
  try{
   const mod=await import(chrome.runtime.getURL("staging/discovery/staging-entry.js"));
   if(g!==generation)return;
   const stop=await mod.mountStagingDiscovery();
   if(g!==generation){await stop();return;}
   dispose=stop;
  }catch{/* Preserve native X; never dump URLs, account information or exception bodies. */
   console.warn("[X Reply Helper] 发现新人入口初始化失败（discovery_bootstrap_failed）。");
  }
 }
 function stop(){generation++;const old=dispose;dispose=null;if(old)void Promise.resolve().then(old).catch(()=>{});}
 window.addEventListener("pagehide",stop);
 window.addEventListener("pageshow",event=>{if(event.persisted)void start()});
 void start();
})();
