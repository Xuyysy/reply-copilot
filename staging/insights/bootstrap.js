(()=>{if(globalThis.__xrhInsightsV1||!["https://x.com","https://twitter.com"].includes(location.origin))return;globalThis.__xrhInsightsV1=true;
 let generation=0,dispose=null,status="initializing";
 // Local extension-only fixed state; never report raw exceptions or page data.
 chrome.runtime.onMessage.addListener((message,sender,reply)=>{if(message?.type==="XRH_INSIGHTS_STATUS_V1"&&sender.id===chrome.runtime.id&&!sender.tab)reply({status});});
 async function start(){const g=++generation;status="initializing";try{const mod=await import(chrome.runtime.getURL("staging/insights/runtime.js"));if(g!==generation)return;status="mounted";const stop=mod.mountInsights({win:window,api:chrome,onStatus:value=>{if(g===generation)status=value;}});if(g!==generation)stop();else dispose=stop;}catch{if(g===generation)status="initialization_failed";}}
 window.addEventListener("pagehide",()=>{generation++;status="inactive";dispose?.();dispose=null;});
 window.addEventListener("pageshow",event=>{if(event.persisted)void start();});
 void start();
})();
