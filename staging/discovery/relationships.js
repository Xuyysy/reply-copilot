// Native visible evidence only. No requests, interception, account visits,
// relationship archive or changes to X. Inspired by Not Brother (MIT, 457cea8).
const NAME='[data-testid="User-Name"],[data-testid="UserName"],[data-testid="User-Names"]';
const CARD='article,[data-testid="UserCell"],[data-testid="HoverCard"],[data-base-ui-portal] [role="presentation"] > [data-base-ui-focusable][data-open]:not([role]):has(.x-avatar):has(a[href])';
const SKIP='[data-testid="tweetText"],[data-testid="UserDescription"],[data-testid="quoteTweet"],[data-testid^="card."],[data-testid="birdwatch-pivot"],[data-testid="socialContext"],[role="menu"],[data-testid^="AccountSwitcher_"],.xrh-relationship-badge-v1';
const MARK="xrh-relationship-badge-v1";
const norm=v=>(v??"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const reserved=new Set(["home","search","explore","notifications","messages","settings","compose","i","login","logout","signup","account","bookmarks","communities","premium","lists","jobs","grok","about","privacy","tos","help"]);
function handleOf(raw){try{const u=new URL(raw,"https://x.com");if(!["https://x.com","https://twitter.com"].includes(u.origin)||u.username||u.password||!/^\/[A-Za-z0-9_]{1,15}\/?$/.test(u.pathname))return null;const h=u.pathname.split("/")[1].toLowerCase();return reserved.has(h)?null:h;}catch{return null;}}
function usable(n){return n&&!n.closest(SKIP)&&!n.closest('[hidden],[aria-hidden="true"],[inert]');}
function local(surface,n){return usable(n)&&(!n.closest(CARD)||n.closest(CARD)===surface);}
function oneHandle(name){const handles=new Set([...name.querySelectorAll("a[href]")].filter(usable).map(a=>handleOf(a.getAttribute("href"))).filter(Boolean));return handles.size===1?[...handles][0]:null;}
export function visibleViewerHandle(doc){
 const handles=new Set([...doc.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]')].filter(usable).map(a=>handleOf(a.getAttribute("href"))).filter(Boolean));return handles.size===1?[...handles][0]:null;
}
const follow=new Set(["follow","关注","關注","フォロー","follow back","回关","回關","フォローバック","フォローバックする"]);
const back=new Set(["follow back","回关","回關","フォローバック","フォローバックする"]);
const unfollow=new Set(["following","unfollow","已关注","正在关注","取消关注","已關注","正在關注","取消關注","フォロー中","フォロー解除"]);
const indicatorFalse=new Set(["does not follow you","not following you","未关注你","没有关注你","未關注你","フォローされていません"]);
const indicatorTrue=new Set(["follows you","关注了你","关注你","關注了你","關注你","フォローされています"]);
const consensus=values=>values.size===1?[...values][0]:null;
export function readRelationship(surface,handle,{list=null,profile=false}={}){
 const out=new Set(),incoming=new Set();
 if(typeof handle!=="string"||!/^\w{1,15}$/.test(handle))return {following:null,followsYou:null};
 for(const button of surface.querySelectorAll('button,[role="button"]')){
  if(!local(surface,button)||button.disabled||button.getAttribute("aria-disabled")==="true")continue;
  const id=button.getAttribute("data-testid")??"",aria=norm(button.getAttribute("aria-label")),mention=aria.match(/@([a-z0-9_]{1,15})$/);
  if(mention&&mention[1]!==handle)continue;
  const label=mention?aria.slice(0,mention.index).trim():aria||norm(button.textContent);
  const native=/^\d+-(?:follow|unfollow)$/.test(id)||id==="follow"||id==="unfollow"||button.getAttribute("data-slot")==="xds-button";
  if(profile&&!mention)continue;
  if(!native&&!mention)continue;
  if(id.endsWith("-unfollow")||id==="unfollow"||unfollow.has(label))out.add(true);
  if(id.endsWith("-follow")||id==="follow"||follow.has(label))out.add(false);
  if(back.has(label))incoming.add(true);
 }
 for(const node of surface.querySelectorAll('[data-testid="userFollowIndicator"]')){
  if(!local(surface,node))continue;
  const value=norm(node.getAttribute("aria-label")||node.textContent);
  if(indicatorFalse.has(value))incoming.add(false);
  else if(indicatorTrue.has(value))incoming.add(true);
 }
 if(list==="following")out.add(true);
 if(list==="followers")incoming.add(true);
 return {following:consensus(out),followsYou:consensus(incoming)};
}
function routeList(href,viewer){try{const m=new URL(href).pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/(following|followers)\/?$/);return m&&m[1].toLowerCase()===viewer?m[2]:null;}catch{return null;}}
function findSurfaces(doc,href,viewer){
 const result=[],seen=new Set(),list=routeList(href,viewer);
 const push=(surface,name,handle,kind,profile=false)=>{if(!surface||!name||!handle||handle===viewer||seen.has(name)||!usable(name)||!usable(surface))return;seen.add(name);result.push({surface,name,handle,list:kind,profile});};
 for(const surface of doc.querySelectorAll(CARD)){
  if(result.length>=300)break;
  if(!usable(surface)||surface.querySelector('[data-testid^="AccountSwitcher_"],a[href="/logout"],a[href^="/account/switch"],button[data-testid="UserCell"]'))continue;
  const names=[...surface.querySelectorAll(NAME)].filter(n=>local(surface,n));
  if(names.length!==1)continue;
  const name=names[0],handle=oneHandle(name);
  push(surface,name,handle,surface.matches('[data-testid="UserCell"]')&&surface.closest('main [data-testid="primaryColumn"]')?list:null);
 }
 const profile=handleOf(href);
 if(profile){
  const cols=[...doc.querySelectorAll('main [data-testid="primaryColumn"]')].filter(usable);
  if(cols.length===1){
   const names=[...cols[0].querySelectorAll('[data-testid="UserName"]')].filter(n=>usable(n)&&!n.closest(CARD)&&norm(n.textContent).split(/[^@a-z0-9_]+/).includes("@"+profile));
   if(names.length===1)push(cols[0],names[0],profile,null,true);
  }
 }
 return result;
}
function mergeFacts(rows){const a=new Set(),b=new Set();for(const r of rows){if(r.following!==null)a.add(r.following);if(r.followsYou!==null)b.add(r.followsYou);}return {following:consensus(a),followsYou:consensus(b)};}
export function formatRelationship(r){
 const {following:a,followsYou:b}=r;
 if(a===true&&b===true)return "互相关注";
 if(a===false&&b===true)return "他关注我";
 if(a===true&&b===false)return "我关注他";
 if(a===false&&b===false)return "双方未关注";
 return "我→他："+(a===true?"已关注":a===false?"未关注":"未知")+" · 他→我："+(b===true?"已关注":b===false?"未关注":"未知");
}
export function mountRelationshipBadges({win,preference}){
 const doc=win.document,marks=new Map();let enabled=false,disposed=false,scheduled=false,timer=null,lastHref="",lastViewer=null;
 function clear(){for(const mark of marks.values())mark.remove();marks.clear();}
 function sync(){
  if(!enabled||disposed)return;
  lastHref=win.location.href;const viewer=visibleViewerHandle(doc);
  if(viewer!==lastViewer){clear();lastViewer=viewer;}
  if(!viewer){clear();return;}
  const surfaces=findSurfaces(doc,lastHref,viewer),current=new Set(surfaces.map(s=>s.name)),byHandle=new Map();
  for(const s of surfaces){const rows=byHandle.get(s.handle)??[];rows.push(readRelationship(s.surface,s.handle,{list:s.list,profile:s.profile}));byHandle.set(s.handle,rows);}
  for(const [name,mark] of marks){if(!current.has(name)){mark.remove();marks.delete(name);}}
  for(const s of surfaces){
   const text=formatRelationship(mergeFacts(byHandle.get(s.handle)));
   let mark=marks.get(s.name);if(!mark){mark=doc.createElement("span");mark.className=MARK;mark.style.cssText="display:inline-block;max-width:100%;white-space:normal;font-size:11px;line-height:1.5;padding:1px 5px;margin:2px 4px;border:1px solid currentColor;border-radius:4px;opacity:.85;pointer-events:none;";mark.title="当前页面可见证据；未知不表示未关注。";marks.set(s.name,mark);}
   if(mark.textContent!==text)mark.textContent=text;
   if(mark.parentElement!==s.name)s.name.append(mark);
  }
 }
 function schedule(){if(!enabled||disposed||scheduled)return;scheduled=true;win.queueMicrotask(()=>{scheduled=false;if(enabled&&!disposed)sync();});}
 const observer=new win.MutationObserver(records=>{if(records.some(r=>{const n=r.target.nodeType===1?r.target:r.target.parentElement;return !n?.closest("."+MARK)&&!n?.closest(".xrh-native-discovery-mark-v1");}))schedule();});
 function stop(){enabled=false;observer.disconnect();if(timer!==null)win.clearInterval(timer);timer=null;clear();lastViewer=null;}
 const unsubscribe=preference.subscribe(value=>{if(disposed)return;if(value!==true){stop();return;}if(enabled){schedule();return;}enabled=true;observer.observe(doc.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["aria-label","data-testid","data-slot","href","hidden","aria-hidden","disabled","aria-disabled"]});timer=win.setInterval(()=>{if(win.location.href!==lastHref||visibleViewerHandle(doc)!==lastViewer)schedule();},500);schedule();});
 win.addEventListener("popstate",schedule);win.navigation?.addEventListener("currententrychange",schedule);
 return ()=>{if(disposed)return;disposed=true;unsubscribe();stop();win.removeEventListener("popstate",schedule);win.navigation?.removeEventListener("currententrychange",schedule);};
}
