(()=>{if(globalThis.__xrhSearchAssistantV1||window.top!==window||!["https://x.com","https://twitter.com"].includes(location.origin))return;globalThis.__xrhSearchAssistantV1=true;
 let generation=0,stop=null;
 async function start(){const g=++generation;try{const m=await import(chrome.runtime.getURL("staging/search-assistant/runtime.js"));if(g!==generation)return;const dispose=m.mountSearchAssistant({win:window,api:chrome});if(g!==generation)dispose();else stop=dispose;}catch{}}
 window.addEventListener("pagehide",()=>{generation++;stop?.();stop=null;});window.addEventListener("pageshow",e=>{if(e.persisted)void start();});void start();
})();