// Native visible evidence only. No requests, interception, account visits,
// relationship archive or changes to X. Inspired by Not Brother (MIT, 457cea8).
const NAME='[data-testid="User-Name"],[data-testid="UserName"],[data-testid="User-Names"]';
const CARD='article,[data-testid="UserCell"],[data-testid="HoverCard"],[data-base-ui-portal] [role="presentation"] > [data-base-ui-focusable][data-open]:not([role]):has(.x-avatar):has(a[href])';
const SKIP='[data-slot="embedded-tweet-frame"],[data-post-avatar] [data-testid="UserDescription"],[data-testid="tweetText"],[data-testid="UserDescription"],[data-testid="quoteTweet"],[data-testid^="card."],[data-testid="birdwatch-pivot"],[data-testid="socialContext"],[role="menu"],[data-testid^="AccountSwitcher_"],.xrh-relationship-badge-v1,.xrh-insight-v1';
const MARK="xrh-relationship-badge-v1";
const norm=v=>(v??"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const reserved=new Set(["home","search","explore","notifications","messages","settings","compose","i","login","logout","signup","account","bookmarks","communities","premium","lists","jobs","grok","about","privacy","tos","help"]);
export function handleOf(raw){try{const u=new URL(raw,"https://x.com");if(!["https://x.com","https://twitter.com"].includes(u.origin)||u.username||u.password||!/^\/[A-Za-z0-9_]{1,15}\/?$/.test(u.pathname))return null;const h=u.pathname.split("/")[1].toLowerCase();return reserved.has(h)?null:h;}catch{return null;}}
function usable(n){return n&&!n.closest(SKIP)&&!n.closest('[hidden],[aria-hidden="true"],[inert]');}
function local(surface,n){return usable(n)&&(!n.closest(CARD)||n.closest(CARD)===surface)&&!(surface.matches('article')&&globalThis.ZaneReplyCopilotContent?.postExtractor?.isQuoteContent(n,surface));}
function oneHandle(name){const handles=new Set([...name.querySelectorAll("a[href]")].filter(usable).map(a=>handleOf(a.getAttribute("href"))).filter(Boolean));return handles.size===1?[...handles][0]:null;}
export function visibleViewerHandle(doc){
 const handles=new Set([...doc.querySelectorAll('a[data-testid="AppTabBar_Profile_Link"][href]')].filter(usable).map(a=>handleOf(a.getAttribute("href"))).filter(Boolean));if(handles.size===1)return [...handles][0];if(handles.size>1)return null;
 const labels=new Set(["profile","个人资料","個人資料","プロフィール"]);const fallback=new Set([...doc.querySelectorAll('nav a[aria-label][href]')].filter(a=>usable(a)&&labels.has(norm(a.getAttribute("aria-label")))).map(a=>handleOf(a.getAttribute("href"))).filter(Boolean));return fallback.size===1?[...fallback][0]:null;
}
const follow=new Set(["follow","关注","關注","フォロー","follow back","回关","回關","フォローバック","フォローバックする"]);
const back=new Set(["follow back","回关","回關","フォローバック","フォローバックする"]);
const unfollow=new Set(["following","unfollow","已关注","正在关注","取消关注","已關注","正在關注","取消關注","フォロー中","フォロー解除"]);
const indicatorFalse=new Set(["does not follow you","not following you","未关注你","没有关注你","未關注你","フォローされていません"]);
const indicatorTrue=new Set(["follows you","关注了你","关注你","關注了你","關注你","フォローされています"]);
const consensus=values=>values.size===1?[...values][0]:null;
export function readRelationship(surface,handle,{list=null,profile=false,includeConflicts=false}={}){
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
 const facts={following:consensus(out),followsYou:consensus(incoming)};
 return includeConflicts?{...facts,followingConflict:out.size>1,followsYouConflict:incoming.size>1}:facts;
}
function routeList(href,viewer){try{const m=new URL(href).pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/(following|followers)\/?$/);return m&&m[1].toLowerCase()===viewer?m[2]:null;}catch{return null;}}
export function findSurfaces(doc,href,viewer){
 const result=[],seen=new Set(),list=routeList(href,viewer);
 const push=(surface,name,handle,kind,profile=false)=>{if(!surface||!name||!handle||handle===viewer||seen.has(name)||!usable(name)||!usable(surface))return;seen.add(name);result.push({surface,name,handle,list:kind,profile});};
 for(const surface of doc.querySelectorAll(CARD)){
  if(result.length>=300)break;
  if(!usable(surface)||surface.querySelector('[data-testid^="AccountSwitcher_"],a[href="/logout"],a[href^="/account/switch"],button[data-testid="UserCell"]'))continue;
  const names=[...surface.querySelectorAll(NAME)].filter(n=>local(surface,n));
  let name=names.length===1?names[0]:null,handle=name?oneHandle(name):null;
  if(!name&&names.length===0&&surface.matches("article")){
   const id=globalThis.ZaneReplyCopilotContent?.postExtractor?.postIdentity(surface);let h=null;
   try{h=handleOf(new URL(id?.sourceUrl).origin+"/"+new URL(id.sourceUrl).pathname.split("/")[1]);}catch{}
   if(h){const anchors=[...surface.querySelectorAll("a[href]")].filter(a=>local(surface,a)&&handleOf(a.getAttribute("href"))===h&&!a.closest("[data-post-avatar],[data-testid=\"Tweet-User-Avatar\"], [dir=\"auto\"][lang], [data-engagement-action]"));const labels=anchors.filter(a=>norm(a.textContent)==="@"+h);const display=anchors.filter(a=>!a.querySelector("img")&&norm(a.textContent)&&norm(a.textContent)!=="@"+h);
   // Modern X can render name and @handle as two distinct links. Canonical post identity already binds both to the same author.
   const chosen=display.length===1?display[0]:labels.length===1?labels[0]:anchors.length===1?anchors[0]:null;
   if(chosen){name=chosen;handle=h;}}
  }
  if(!name)continue;
  push(surface,name,handle,surface.matches('[data-testid="UserCell"]')&&surface.closest('main [data-testid="primaryColumn"]')&&!surface.closest('[data-testid="sidebarColumn"],[data-testid="placementTracking"]')?list:null);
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
export function mergeFacts(rows){const a=new Set(),b=new Set();for(const r of rows){if(r.following!==null)a.add(r.following);if(r.followsYou!==null)b.add(r.followsYou);}return {following:consensus(a),followsYou:consensus(b)};}
// Search confirmation is deliberately stricter than continuity of an insight
// badge. Missing evidence is not negative; contradictory native controls
// cannot be repaired by a cached or page-world value.
export function mergeSearchRelationship(rows){
 const current=mergeFacts(rows);
 return {following:rows.some(r=>r.followingConflict)?null:current.following,
         followsYou:rows.some(r=>r.followsYouConflict)?null:current.followsYou};
}
export function formatRelationship(r){
 const {following:a,followsYou:b}=r;
 if(a===true&&b===true)return "互相关注";
 if(a===false&&b===true)return "他关注我";
 if(a===true&&b===false)return "我关注他";
 if(a===false&&b===false)return "双方未关注";
 return "我→他："+(a===true?"已关注":a===false?"未关注":"未知")+" · 他→我："+(b===true?"已关注":b===false?"未关注":"未知");
}
