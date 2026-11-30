// Native home locator only. No post extraction or network requests.
const one=(root,selector)=>{const rows=root.querySelectorAll(selector);return rows.length===1?rows[0]:null;};
const separate=(a,b)=>a&&b&&a!==b&&!a.contains(b)&&!b.contains(a);
const homePath=url=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['x.com','www.x.com','twitter.com','www.twitter.com'].includes(u.hostname)&&/^\/home\/?$/.test(u.pathname);}catch{return false;}};
function selected(tabs){return one(tabs,'[role="tab"][aria-selected="true"]');}
export function locateNativeHome(doc,url){
 if(!homePath(url))return null;
 const main=one(doc,'main');if(!main)return null;
 // Modern X may wrap the header and feed in additional containers. Require
 // unique native markers across main, not an exact parent/child depth.
 const headers=[...main.querySelectorAll('header[data-page-header]')].filter(h=>h.querySelector('[role="tablist"] [data-pinned-timeline="for-you"]')&&h.querySelector('[role="tablist"] [data-pinned-timeline="following"]'));if(headers.length>1)return null;
 const header=headers[0];
 if(header){
  const tabs=one(header,'[role="tablist"]'),timeline=one(main,'[id^="urt:home:"]');
  if(!tabs||!separate(header,timeline)||!one(tabs,'[role="tab"][data-pinned-timeline="for-you"]')||!one(tabs,'[role="tab"][data-pinned-timeline="following"]'))return null;
  const selection=selected(tabs);return selection?{tabs,timeline,selection,layout:'modern'}:null;
 }
 const column=one(main,'[data-testid="primaryColumn"]');if(!column)return null;
 const tabs=one(column,'nav [role="tablist"]');
 const sections=[...column.querySelectorAll('section')].filter(s=>s.querySelector(':scope > h1')&&s.querySelector(':scope > div[aria-label]'));
 const timeline=sections.length===1?one(sections[0],':scope > div[aria-label] > div'):null;
 if(!separate(tabs,timeline))return null;
 const labels=[...tabs.querySelectorAll('[role="tab"]')].map(e=>e.textContent.trim());
 if(!labels.some(v=>['For you','为你推荐','为您推荐','为你','推荐','おすすめ'].includes(v))||!labels.some(v=>['Following','正在关注','已关注','关注','フォロー中'].includes(v)))return null;
 const selection=selected(tabs);return selection?{tabs,timeline,selection,layout:'legacy'}:null;
}
// Observe wrapper replacement and selection after discovery. Do not observe
// arbitrary post mutations or wrap X history/network functions.
export function subscribeNativeHome(win,listener,{locate=()=>locateNativeHome(win.document,win.location.href)}={}){
 let stopped=false,scheduled=false,lastUrl='',last=null,fallback=null;
 let reconcile=false;
 const observer=new win.MutationObserver(records=>{
  // Reconcile injected UI even when X preserves both native anchors.
  if(last&&records.some(r=>(r.type==="childList"&&(r.target===last.tabs||r.target===last.timeline.parentElement))||(r.type==="attributes"&&r.target===last.timeline&&['class','id'].includes(r.attributeName))))reconcile=true;
  schedule();
 });
 function schedule(){if(stopped||scheduled)return;scheduled=true;win.queueMicrotask(()=>{scheduled=false;if(!stopped)sync();});}
 function sync(){
  const url=win.location.href,target=homePath(url)?locate():null;
  const changed=url!==lastUrl||target?.tabs!==last?.tabs||target?.timeline!==last?.timeline||target?.selection!==last?.selection;
  const repair=reconcile;reconcile=false;
  if(changed||repair){lastUrl=url;last=target;listener();}
  if(stopped)return;
  observer.disconnect();const body=win.document.body;if(!body||!homePath(url))return;
  const main=one(win.document,'main');
  if(!target){observer.observe(main??body,{childList:true,subtree:true,attributes:true,characterData:true,attributeFilter:['aria-selected','data-pinned-timeline','id','role','data-page-header','aria-label','data-testid']});if(main&&main!==body)for(let n=main.parentElement;n;n=n.parentElement)observer.observe(n,{childList:true});return;}
  observer.observe(target.tabs,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-selected','data-pinned-timeline','role']});
  observer.observe(target.timeline,{attributes:true,attributeFilter:['class','id']});
  const wrappers=new Set();for(const root of [target.tabs,target.timeline])for(let n=root.parentElement;n;n=n.parentElement)wrappers.add(n);
  for(const n of wrappers)if(n!==target.tabs)observer.observe(n,{childList:true});
 }
 function dispose(){
  if(stopped)return;stopped=true;observer.disconnect();
  if(fallback!==null)win.clearInterval(fallback);
  win.removeEventListener('popstate',schedule);win.removeEventListener('hashchange',schedule);win.navigation?.removeEventListener('currententrychange',schedule);
 }
 try{
  win.addEventListener('popstate',schedule);win.addEventListener('hashchange',schedule);win.navigation?.addEventListener('currententrychange',schedule);
  fallback=win.setInterval(()=>{if(win.location.href!==lastUrl)schedule();},500);
  sync();
 }catch(error){dispose();throw error;}
 return dispose;
}
