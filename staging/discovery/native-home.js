// Native home locator only. No post extraction or network requests.
const one=(root,selector)=>{const rows=root.querySelectorAll(selector);return rows.length===1?rows[0]:null;};
const separate=(a,b)=>a&&b&&a!==b&&!a.contains(b)&&!b.contains(a);
const homePath=url=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['x.com','www.x.com','twitter.com','www.twitter.com'].includes(u.hostname)&&/^\/home\/?$/.test(u.pathname);}catch{return false;}};
// Only native tabs participate in selection evidence. Ignore the independent
// disclosure button and unrelated nested tablists.
const ownTabs=tabs=>[...tabs.querySelectorAll('[role="tab"]')].filter(t=>t.closest('[role="tablist"]')===tabs);
const selected=tabs=>{const rows=ownTabs(tabs).filter(t=>t.getAttribute("aria-selected")==="true");return rows.length===1?rows[0]:null;};
const nativeMarker=(tabs,key)=>ownTabs(tabs).filter(t=>t.getAttribute("data-pinned-timeline")===key).length===1;
const label=t=>t.textContent.normalize("NFKC").replace(/\s+/g," ").trim();
const forYou=new Set(["For you","为你推荐","为您推荐","为你","推薦","推荐","おすすめ"]);
const following=new Set(["Following","正在关注","已关注","关注","正在關注","已關注","關注","フォロー中"]);
const explicitHidden=node=>Boolean(node.closest('[hidden],[aria-hidden="true"],[inert]'));
function visibleUnique(rows){const candidates=rows.filter(node=>!explicitHidden(node));return candidates.length===1?candidates[0]:null;}
function result(tabs,timeline,layout){
 if(!separate(tabs,timeline))return null;
 const selection=selected(tabs);return selection?{tabs,timeline,selection,layout}:null;
}
// Modern X: semantic pinned markers, no fixed container depth. A visible
// duplicate is ambiguous; only explicitly hidden alternatives may be ignored.
export function locateModernHome(main){
 const headers=[...main.querySelectorAll('header[data-page-header]')].filter(h=>!explicitHidden(h)&&h.querySelector('[role="tablist"] [data-pinned-timeline]'));
 if(!headers.length)return undefined;
 if(headers.length!==1)return null;
 const tabs=visibleUnique([...headers[0].querySelectorAll('[role="tablist"]')].filter(t=>nativeMarker(t,"for-you")&&nativeMarker(t,"following")));
 const timeline=visibleUnique([...main.querySelectorAll('[id^="urt:home:"]')]);
 return result(tabs,timeline,"modern");
}
// Legacy X: require two uniquely identified native tabs in primaryColumn.
// Allow a heading/labelled feed wrapper at any depth inside its own section.
export function locateLegacyHome(main){
 const column=visibleUnique([...main.querySelectorAll('[data-testid="primaryColumn"]')]);if(!column)return null;
 const tabs=visibleUnique([...column.querySelectorAll('nav [role="tablist"]')].filter(t=>{
  const native=ownTabs(t);return native.filter(x=>forYou.has(label(x))).length===1&&native.filter(x=>following.has(label(x))).length===1;
 }));
 const sections=[...column.querySelectorAll('section')].filter(s=>!explicitHidden(s)&&[...s.querySelectorAll('h1')].some(h=>h.closest('section')===s)&&[...s.querySelectorAll('div[aria-label]')].some(d=>d.closest('section')===s&&!explicitHidden(d)));
 if(sections.length!==1)return null;
 const section=sections[0],wrappers=[...section.querySelectorAll('div[aria-label]')].filter(d=>d.closest('section')===section&&!explicitHidden(d));
 // Never use labelled containers nested inside the candidate feed as alternatives.
 const outer=wrappers.filter(d=>!wrappers.some(other=>other!==d&&other.contains(d)));
 const wrapper=visibleUnique(outer),timeline=wrapper?visibleUnique([...wrapper.children].filter(d=>d.tagName==="DIV")):null;
 return result(tabs,timeline,"legacy");
}
export function locateNativeHome(doc,url){
 if(!homePath(url))return null;
 const main=visibleUnique([...doc.querySelectorAll('main')]);if(!main)return null;
 const modern=locateModernHome(main);return modern===undefined?locateLegacyHome(main):modern;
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
  if(!target){observer.observe(main??body,{childList:true,subtree:true,attributes:true,characterData:true,attributeFilter:['aria-selected','data-pinned-timeline','id','role','data-page-header','aria-label','data-testid','hidden','aria-hidden','inert']});if(main&&main!==body)for(let n=main.parentElement;n;n=n.parentElement)observer.observe(n,{childList:true});return;}
  observer.observe(target.tabs,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-selected','data-pinned-timeline','role','hidden','aria-hidden','inert']});
  observer.observe(target.timeline,{attributes:true,attributeFilter:['class','id','hidden','aria-hidden','inert']});
  const wrappers=new Set();for(const root of [target.tabs,target.timeline])for(let n=root.parentElement;n;n=n.parentElement)wrappers.add(n);
  for(const n of wrappers)if(n!==target.tabs)observer.observe(n,{childList:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert','data-page-header','role','data-testid','aria-label']});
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
