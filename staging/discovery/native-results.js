import {matchNativeDiscoverySearch} from "./native-search.js";
// Only inspect X's already-rendered, current native search cards. No fetch,
// capture, profile visits, scrolling automation, text export or persistent pool.
const MAX_AGE=3*3600000;
const CARD='article[data-testid="tweet"]';
const BADGE='[data-testid="icon-verified"]';
const OWN='xrh-native-discovery-mark-v1';
const EXCLUDED='xrh-native-discovery-excluded-v1';
const FILTER='xrh-native-discovery-filter-v1';
const norm=v=>(v??"").normalize("NFKC").trim().toLowerCase();
const blue=new Set(["blue verified account","blue checkmark","蓝 v 认证账号","蓝色认证账号","藍色認證帳號"]);
const other=new Set(["verified organization","government verified account","business verified account","gold verified account","grey verified account","gray verified account","政府认证账号","组织认证账号","企业认证账号","金色认证账号","灰色认证账号"]);
function owned(article,selector){return [...article.querySelectorAll(selector)].filter(n=>n.closest(CARD)===article&&!n.closest('[data-testid="quoteTweet"],[data-testid="card.wrapper"]'));}
function label(node){return norm(node.getAttribute("aria-label")||node.querySelector("title")?.textContent);}
function authorEvidence(article){
 const names=owned(article,'[data-testid="User-Name"]');if(names.length!==1)return {};
 const name=names[0],links=[...name.querySelectorAll('a[href]')],handles=new Set();
 for(const a of links){try{const u=new URL(a.getAttribute("href"),"https://x.com");if(["https://x.com","https://twitter.com"].includes(u.origin)&&/^\/[a-zA-Z0-9_]{1,15}$/.test(u.pathname))handles.add(u.pathname.slice(1).toLowerCase());}catch{}}
 if(handles.size!==1)return {};
 const handle=[...handles][0],badges=[...name.querySelectorAll(BADGE)].map(label);
 const verification=badges.some(x=>other.has(x))?"other":badges.some(x=>blue.has(x))?"blue":"unknown";
 const controls=[...name.querySelectorAll('button[aria-label],[role="button"][aria-label]')].map(label);
 const following=controls.includes("following @"+handle)||controls.includes("unfollow @"+handle)||controls.includes("取消关注 @"+handle);
 const notFollowing=controls.includes("follow @"+handle)||controls.includes("关注 @"+handle);
 return {handle,verification,relationship:following&&notFollowing?"unknown":following?"following":notFollowing?"not_following":"unknown"};
}
export function classifyNativeDiscoveryCard(article,{now=Date.now(),language="all",ownerHandle=null}={}){
 const a=authorEvidence(article);
 if(ownerHandle&&a.handle===ownerHandle)return "self";
 if(a.verification==="other")return "non_personal";
 if(a.relationship==="following")return "following";
 if(article.closest('[data-testid="placementTracking"]'))return "ad";
 const contexts=owned(article,'[data-testid="socialContext"]').map(n=>norm(n.textContent));
 if(contexts.some(x=>/(?:^|\s)(reposted|retweeted)(?:$|\s)|转发了|轉發了|リポスト/.test(x)))return "repost";
 if(owned(article,'[data-testid="replyingTo"]').length)return "reply";
 if(a.handle){
  const times=owned(article,"time[datetime]").filter(t=>{try{const u=new URL(t.closest("a[href]")?.getAttribute("href"),"https://x.com");return ["https://x.com","https://twitter.com"].includes(u.origin)&&new RegExp("^/"+a.handle+"/status/[0-9]+$","i").test(u.pathname);}catch{return false;}});
  if(times.length===1){const time=Date.parse(times[0].getAttribute("datetime"));if(Number.isFinite(time)&&time<=now&&now-time>MAX_AGE)return "old";}
 }
 const texts=owned(article,'[data-testid="tweetText"][lang]');if(language!=="all"&&texts.length===1){const lang=norm(texts[0].getAttribute("lang")).split("-")[0];if(/^[a-z]{2,3}$/.test(lang)&&lang!==language)return "language";}
 return a.verification==="blue"&&a.relationship==="not_following"?"identity_confirmed":"unknown";
}
const messages={self:"已排除 · 自己的帖子",non_personal:"已排除 · 非个人认证",following:"已排除 · 已关注",ad:"已排除 · 广告",repost:"已排除 · 转发",reply:"已排除 · 回复",old:"已排除 · 超过 3 小时",language:"已排除 · 语言不符",identity_confirmed:"个人蓝 V / 未关注已确认 · 其他条件待核",unknown:"搜索候选 · 认证或关注关系待确认"};
export function mountNativeDiscoveryResults({win,preferences,onStatus=()=>{}}){
 const doc=win.document;let enabled=false,language="all",topics=[],languageReady=false,topicsReady=false,disposed=false,root=null,bar=null,style=null,hide=true,scheduled=false,lastHref="";
 const marked=new Map();let lastAgeCheck=0,observedRoot=null;
 function ownerHandle(){
  const links=[...doc.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]')].filter(a=>!a.closest('[hidden],[aria-hidden="true"],[inert]'));
  const handles=new Set();for(const a of links){try{const u=new URL(a.getAttribute("href"),"https://x.com");if(["https://x.com","https://twitter.com"].includes(u.origin)&&/^\/[a-zA-Z0-9_]{1,15}$/.test(u.pathname))handles.add(u.pathname.slice(1).toLowerCase());}catch{}}
  return handles.size===1?[...handles][0]:null;
 }
 function clear(){for(const [card,mark] of marked){mark.remove();card.classList.remove(EXCLUDED);}marked.clear();root?.classList.remove(FILTER);bar?.remove();style?.remove();root=bar=style=null;}
 function schedule(){if(disposed||scheduled)return;scheduled=true;win.queueMicrotask(()=>{scheduled=false;if(!disposed)sync();});}
 function sync(){
  lastHref=win.location.href;
  const match=enabled&&languageReady&&topicsReady&&matchNativeDiscoverySearch(lastHref,topics,language);
  const cols=match?[...doc.querySelectorAll('main [data-testid="primaryColumn"]')].filter(x=>!x.closest('[hidden],[aria-hidden="true"],[inert]')):[];
  if(cols.length!==1){if(root)clear();observe(null,Boolean(match));return;}
  if(root!==cols[0]||!bar?.isConnected||!style?.isConnected){clear();root=cols[0];bar=doc.createElement("section");bar.className="xrh-native-discovery-toolbar-v1";bar.setAttribute("aria-label","发现新人搜索增强");bar.style.cssText="padding:12px;border-bottom:1px solid currentColor;";style=doc.createElement("style");style.textContent="."+FILTER+" ."+EXCLUDED+"{display:none!important} ."+OWN+"{font-size:12px;padding:4px 8px;opacity:.85}";bar.append(style);
   const note=doc.createElement("p");note.textContent="发现新人 · 原生 Latest 候选。只排除页面明确可判断的结果，未知不等于未关注。";bar.append(note);
   const toggle=doc.createElement("button");toggle.type="button";toggle.textContent=hide?"显示已排除帖子":"隐藏已排除帖子";toggle.addEventListener("click",()=>{hide=!hide;root?.classList.toggle(FILTER,hide);toggle.textContent=hide?"显示已排除帖子":"隐藏已排除帖子";});bar.append(toggle);root.prepend(bar);root.classList.toggle(FILTER,hide);
  }
  observe(root,true);
  const cards=[...root.querySelectorAll(CARD)].filter(c=>!c.parentElement?.closest(CARD)).slice(0,200),current=new Set(cards),owner=ownerHandle(),now=Date.now();lastAgeCheck=now;
  for(const [card,mark] of marked){if(!current.has(card)){mark.remove();card.classList.remove(EXCLUDED);marked.delete(card);}}
  for(const card of cards){
   const reason=classifyNativeDiscoveryCard(card,{language,ownerHandle:owner,now}),excluded=reason!=="unknown"&&reason!=="identity_confirmed";
   let mark=marked.get(card);if(!mark){mark=doc.createElement("div");mark.className=OWN;marked.set(card,mark);}
   if(mark.parentElement!==card)card.prepend(mark);
   if(mark.textContent!==messages[reason])mark.textContent=messages[reason];
   card.classList.toggle(EXCLUDED,excluded);
  }
  try{onStatus("native_search");}catch{}
 }
 const observer=new win.MutationObserver(records=>{
  if(records.some(r=>!r.target.closest?.("."+OWN)&&!r.target.closest?.(".xrh-native-discovery-toolbar-v1")))schedule();
 });
 let observing=false;
 function observe(target,active){
  if(observing===active&&observedRoot===target)return;
  observer.disconnect();observing=active;observedRoot=target;
  if(!active)return;
  observer.observe(target??doc.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:["aria-label","data-testid","href","datetime","lang","hidden","aria-hidden"]});
  if(target)for(let n=target.parentElement;n;n=n.parentElement)observer.observe(n,{childList:true});
 }
 const timer=win.setInterval(()=>{if(enabled&&(win.location.href!==lastHref||root&&(!root.isConnected||!bar?.isConnected||Date.now()-lastAgeCheck>=30000)))schedule();},500);
 win.addEventListener("popstate",schedule);win.navigation?.addEventListener("currententrychange",schedule);
 const stops=[preferences.enabled.subscribe(v=>{enabled=v===true;schedule();}),preferences.language.subscribe(v=>{language=v;languageReady=true;schedule();}),preferences.topics.subscribe(v=>{topics=v;topicsReady=true;schedule();})];
 return ()=>{if(disposed)return;disposed=true;observer.disconnect();win.clearInterval(timer);win.removeEventListener("popstate",schedule);win.navigation?.removeEventListener("currententrychange",schedule);for(const stop of stops)stop();clear();};
}
