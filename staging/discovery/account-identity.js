import {validId} from "./model.js";
// Only the non-secret numeric account identifier is requested through the
// named Cookie Store API. Never read document.cookie or authentication cookies.
// Require one visible self-profile link in the native navigation as well.
export function createStagingIdentity({win,store=win?.cookieStore,intervalMs=1000}={}){
 const doc=win?.document;
 if(!doc)throw Error("invalid_context");
 async function identify({signal}={}){
  if(signal?.aborted)throw Error("cancelled");
  if(typeof store?.getAll!=="function")throw Error("owner_unverified");
  const cookies=await store.getAll({name:"twid"});
  if(signal?.aborted)throw Error("cancelled");
  if(!Array.isArray(cookies)||cookies.length!==1||cookies[0].name!=="twid")throw Error("owner_unverified");
  let value;try{value=decodeURIComponent(cookies[0].value).replace(/^"|"$/g,"")}catch{throw Error("owner_unverified")}
  const ownerUserId=/^u=([1-9]\d{0,19})$/.exec(value)?.[1];
  const handles=new Set([...doc.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]')].filter(a=>a.getClientRects().length&&!a.closest('[hidden],[aria-hidden="true"]')).map(a=>{try{const u=new URL(a.href,win.location.origin);return u.origin===win.location.origin&&!u.search&&!u.hash?/^\/([A-Za-z0-9_]{1,15})\/?$/.exec(u.pathname)?.[1]?.toLowerCase():null}catch{return null}}).filter(Boolean));
  if(!validId(ownerUserId)||handles.size!==1)throw Error("owner_unverified");
  return {ownerUserId,accountSessionId:"account-"+ownerUserId+"-"+[...handles][0]};
 }
 function subscribeIdentity(listener){
  let disposed=false,busy=false,previous;
  async function sample(){if(disposed||busy)return;busy=true;let current=null;try{current=(await identify()).accountSessionId}catch{}finally{busy=false}
   if(disposed)return;const changed=previous!==undefined&&previous!==current;previous=current;if(changed)listener();}
  const tick=()=>{void sample()};
  const cookieChange=event=>{if([...event.changed??[],...event.deleted??[]].some(c=>c.name==="twid"))tick()};
  store?.addEventListener?.("change",cookieChange);win.addEventListener("focus",tick);doc.addEventListener("visibilitychange",tick);
  const timer=win.setInterval(tick,intervalMs);tick();
  return ()=>{disposed=true;win.clearInterval(timer);store?.removeEventListener?.("change",cookieChange);win.removeEventListener("focus",tick);doc.removeEventListener("visibilitychange",tick)};
 }
 return {identify,subscribeIdentity};
}
