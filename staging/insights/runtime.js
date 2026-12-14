import {HISTORY_OBSERVE,HISTORY_OPEN,FIELDS} from "./history.js";
import {subscribeSettings,openInsightHelp,validHelpTopic} from "./preferences.js";
import {createPageClient} from "./page-client.js";
import {badgeStyle,relationIntroduction,createInstantTooltip,TOOLTIP_CLASS,renderHelpParts,createOriginalPanels,ORIGINAL_PANEL_CLASS} from "./presentation.js";
import {findSurfaces,visibleViewerHandle,readRelationship,mergeFacts,formatRelationship,handleOf} from "./relationships.js";
import {parseCount,derivePostMetrics,countLabel,joinedLabel,createObservedBaseline,deriveReplySignals,postIdTime,originalPostDisplay,groupMetricCount} from "./metrics.js";
const MARK="xrh-insight-v1",MAX=300,TTL=15*60000;
const blocked='[hidden],[aria-hidden="true"],[inert],[data-testid="tweetText"],[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],[data-testid^="card."],[data-testid="UserDescription"]';
const owned=(node,article)=>node.closest("article")===article&&!node.closest(blocked)&&!globalThis.ZaneReplyCopilotContent?.postExtractor?.isQuoteContent(node,article);
const nativeCount=n=>{
 const label=n?.getAttribute("aria-label")||"";
 // Modern controls may say just "Like" while their visible child has a count.
 // Do not replace an ambiguous numeric aria label with another number.
 return parseCount(label)||(!/\d/.test(label.normalize("NFKC"))?parseCount(n?.textContent||""):null);
};
function oneCount(nodes){const values=nodes.map(nativeCount).filter(Boolean);if(!values.length||new Set(values.map(x=>x.value)).size!==1)return null;return values.find(x=>!x.approx)??values[0];}
function profileData(s,now){
 if(!(s.profile||s.surface.matches('[data-testid="HoverCard"],[data-base-ui-focusable][data-open]')))return {};
 const local=n=>!n.closest(blocked)&&!n.closest('article,[data-testid="UserCell"]');
 const result={};
 for(const [key,end] of [["followers","followers"],["following","following"]]){
  const links=[...s.surface.querySelectorAll("a[href]")].filter(a=>{if(!local(a))return false;try{const u=new URL(a.getAttribute("href"),"https://x.com");return ["https://x.com","https://twitter.com"].includes(u.origin)&&u.pathname.replace(/\/$/,"").toLowerCase()==="/"+s.handle+"/"+end;}catch{return false;}});
  const value=oneCount(links);if(value)result[key]=value;
 }
 const joined=[...s.surface.querySelectorAll('[data-testid="UserJoinDate"]')].filter(local).map(n=>joinedLabel(n.textContent,now)).filter(Boolean);
 if(joined.length===1)result.joined=joined[0];
 return result;
}
function accountText(a){if(!a)return "";const parts=[];
 if(a.followers)parts.push(countLabel(a.followers)+" 粉丝");if(a.following)parts.push(countLabel(a.following)+" 关注");
 if(a.followers&&a.following&&a.following.value>0){const r=a.followers.value/a.following.value;parts.push("粉关比 "+(a.followers.approx||a.following.approx?"≈":"")+Number(r.toFixed(2))+":1");}
 if(a.joined)parts.push("注册 "+a.joined.year+"-"+String(a.joined.month).padStart(2,"0"));
 return parts.join(" · ");
}
function postFacts(article,now){
 const identity=globalThis.ZaneReplyCopilotContent?.postExtractor?.postIdentity(article);
 if(!identity?.statusId||article.parentElement?.closest('article,[data-slot="embedded-tweet-frame"]')||article.closest('[data-testid="placementTracking"]'))return null;
 const own=selector=>[...article.querySelectorAll(selector)].filter(n=>owned(n,article));
 const replyNodes=own('[data-testid="reply"],[data-engagement-action="reply"]');
 const groups=[...new Set(replyNodes.map(n=>n.closest('[role="group"]')).filter(n=>n&&owned(n,article)))];
 const group=groups.length===1?groups[0]:null;
 const count=(nodes,key)=>{
  const found=nodes.map(nativeCount).filter(Boolean);
  if(found.length)return oneCount(nodes);
  return groupMetricCount(group?.getAttribute("aria-label"),key);
 };
 const get=(legacy,modern,key)=>count(own(legacy.map(k=>'button[data-testid="'+k+'"],[role="button"][data-testid="'+k+'"]').join(",")+',[data-engagement-action="'+modern+'"],[data-engagement-action="'+modern+'"] a,[data-engagement-action="'+modern+'"] button'),key);
 const modern=globalThis.ZaneReplyCopilotContent?.postExtractor?.isModernPost(article)===true;
 // Native generic is not necessarily a view count: require the owned chart
 // sprite or an explicit view label, in the same engagement group as Reply.
 const generic=modern?own('[data-engagement-action="generic"]').filter(n=>{
  const group=n.closest('[role="group"]'),control=n.matches('a,button')?n:n.querySelector('a,button')||n;
  return group&&group.closest('article')===article&&owned(control,article)&&group.querySelector('[data-engagement-action="reply"]')&&
   (n.querySelector('use[href="#icon-bar-chart"]')||/(?:\bviews?\b|浏览|瀏覽|表示回数)/i.test(control.getAttribute("aria-label")||n.getAttribute("aria-label")||n.textContent||""));
 }).map(n=>n.matches('a,button')?n:n.querySelector('a,button')||n):[];
 const views=count([...new Set([...own('a[href$="/status/'+identity.statusId+'/analytics"],[data-engagement-action="analytics"],[data-engagement-action="views"],[data-engagement-action="analytics"] a,[data-engagement-action="views"] a'),...generic])],"views");
 const times=own("time[datetime]").filter(n=>{const a=n.closest("a[href]");try{return new URL(a.href).pathname.endsWith("/status/"+identity.statusId);}catch{return false;}});
 const nativeTime=times.length===1?Date.parse(times[0].getAttribute("datetime")):NaN;
 const createdAt=Number.isFinite(nativeTime)?nativeTime:modern?postIdTime(identity.statusId,now):NaN;
 let author=null;try{author=handleOf(new URL(identity.sourceUrl).origin+"/"+new URL(identity.sourceUrl).pathname.split("/")[1]);}catch{}
 return {id:identity.statusId,author,views,replies:get(["reply"],"reply","replies"),likes:get(["like","unlike"],"like","likes"),reposts:get(["retweet","unretweet"],"retweet","reposts"),bookmarks:get(["bookmark","removeBookmark"],"bookmark","bookmarks"),quotes:count(own('[data-engagement-action="quote"],[data-engagement-action="quote"] button,[data-engagement-action="quote"] a'),"quotes"),createdAt,now};
}
// The original analysis is scoped to the signed-in account's root profile,
 // never other profiles, search, replies tab or detail pages. Native positive
 // quote/repost/reply context can veto otherwise cached type evidence.
function ownPostKind(article,loaded){
 const context=[...article.querySelectorAll('[data-testid="socialContext"],[data-slot="social-context"]')].filter(n=>owned(n,article));
 if(context.some(n=>! /^(?:pinned|置顶|已置顶|固定|固定済み)$/i.test((n.textContent||"").normalize("NFKC").trim())))return "unknown-context";
 if(article.querySelector('[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"]'))return "quote";
 if(article.querySelector('[data-testid="replyingTo"],[data-testid="replyContext"]'))return "reply";
 return ["original","quote","reply","repost"].includes(loaded?.kind)?loaded.kind:"unknown";
}
export function mountInsights({win,api,subscribe=subscribeSettings,onStatus=()=>{}}){
 const doc=win.document,marks=new Map(),accounts=new Map(),samples=new Map(),nativeRelations=new Map();let priorSurfaces=new WeakMap(),historyGeneration=0,historyAt=0,historyStats={},historyPending=false;let settings={},disposed=false,scheduled=false,observer=null,viewer=null,href="",timer=null,frame=null,deadline=null,epoch=0;
 const page=createPageClient(win,()=>schedule(true)),tooltip=createInstantTooltip(win),history=createObservedBaseline(),originalHistory=createObservedBaseline({maxAge:30*1440}),originalPanels=createOriginalPanels(win);
 function report(value){try{onStatus(value);}catch{}}
 function clear(){historyGeneration++;historyAt=0;historyPending=false;historyStats={};originalPanels.clear();tooltip.hide();for(const mark of marks.values())tooltip.detach(mark.node);marks.clear();accounts.clear();samples.clear();nativeRelations.clear();priorSurfaces=new WeakMap();history.clear();originalHistory.clear();page.clear();}
 const active=()=>settings.relationships||settings.accounts||settings.posts;
 // Only DOM-owned public observations go to the local store. The page bridge
 // remains display-only; it may veto a non-original panel, never supply a stored field.
 const nativeRow=(raw,followers)=>({id:raw.id,createdAt:Number.isFinite(raw.createdAt)?raw.createdAt:null,...Object.fromEntries(FIELDS.map(k=>[k,k==="followers"?followers??null:raw[k]??null]))});
 function capture(owner,rows,now){
  if(!settings.history||!settings.posts||!rows.length||historyPending||now-historyAt<30000||doc.visibilityState!=="visible"||!api.runtime?.sendMessage)return;
  historyPending=true;historyAt=now;const generation=historyGeneration;
  void api.runtime.sendMessage({type:HISTORY_OBSERVE,owner,rows:rows.slice(0,100)}).then(v=>{if(disposed||generation!==historyGeneration||viewer!==owner||!settings.history)return;historyPending=false;if(v?.ok){historyStats=v.stats??{};schedule(true);}},()=>{if(generation===historyGeneration)historyPending=false;});
 }
 async function openAnalysis(article,id,owner){
  if(disposed||!settings.posts||!article.isConnected||visibleViewerHandle(doc)!==owner||new URL(win.location.href).pathname.replace(/\/$/,"").toLowerCase()!=="/"+owner)return false;
  const raw=postFacts(article,Date.now());if(raw?.id!==id||raw.author!==owner||!["original","unknown"].includes(ownPostKind(article,page.post(id))))return false;
  const columns=[...doc.querySelectorAll('main [data-testid="primaryColumn"]')];if(columns.length!==1||!columns[0].contains(article))return false;
  const followers=settings.accounts?profileData({profile:true,surface:columns[0],handle:owner},Date.now()).followers:null;
  // A transient, allowlisted display snapshot is separate from the native
  // observation. Never feed the preview into persistent history or trend/ranking.
  const preview=nativeRow(mergePost(raw,page.post(id)),followers??(settings.accounts?exact(page.user(owner)?.followers):null));
  const result=await api.runtime.sendMessage({type:HISTORY_OPEN,owner,row:nativeRow(raw,followers),preview});return result?.ok===true;
 }
 function trim(map,now){for(const [k,v] of map)if(now-v.at>TTL)map.delete(k);while(map.size>500)map.delete(map.keys().next().value);}
 // One inline badge only, never a standalone metrics row. Use a horizontal
 // native header row or name container; no mutation of native layout styles.
 function hosts(name,surface){
  if(!name||!surface)return [];
  const list=[],add=n=>{if(n&&surface.contains(n)&&!n.matches('a,button,[role="button"]')&&!n.closest('a,button,[role="button"]')&&!list.includes(n))list.push(n);};
  const link=[...name.querySelectorAll('a[href]')].find(x=>handleOf(x.getAttribute("href")));
  for(let n=link?.parentElement??name.parentElement;n&&surface.contains(n)&&n!==surface;n=n.parentElement){
   const style=win.getComputedStyle(n);if((style.display==="flex"||style.display==="inline-flex")&&style.flexDirection==="row")add(n);
   if(n===name)break;
  }
  add(name);if(name.matches("a"))add(name.parentElement);
  return list;
 }
 function layoutSignature(host,surface){
  const r=surface.getBoundingClientRect(),h=host.getBoundingClientRect();
  return [r.width,r.height,h.width,h.height,...[...host.children].filter(n=>!n.matches("."+MARK)).slice(0,24).flatMap(n=>{const b=n.getBoundingClientRect();return [b.width,b.height,b.top-h.top,b.left-h.left];})].map(x=>Math.round(x*2)/2).join(",");
 }
 function mark(key,name,surface,short,detail,live,symbol="",signal="",hotKind=null){
  if(!detail||!short)return;
  detail+="\n点击相应标记，查看设置中的详细解释。";
  live.add(key);let entry=marks.get(key);
  if(entry&&entry.node.isConnected&&entry.short===short&&entry.symbol===symbol&&entry.signal===signal&&entry.hotKind===hotKind&&entry.surface===surface&&entry.node.parentElement===entry.host&&entry.signature===layoutSignature(entry.host,surface)){
   if(entry.detail!==detail){entry.detail=detail;entry.node.setAttribute("aria-label",detail);tooltip.refresh(entry.node);}return;
  }
  if(entry)tooltip.detach(entry.node);marks.delete(key);
  const node=doc.createElement("span");node.className=MARK;node.dataset.kind="compact";node.setAttribute("aria-label",detail);node.setAttribute("role","link");tooltip.attach(node);
  const activate=(e,topic)=>{e.preventDefault();e.stopPropagation();if(!e.isTrusted)return;tooltip.hide();openInsightHelp(api,validHelpTopic(topic)?topic:"overview");};
  node.addEventListener("click",e=>activate(e,e.target?.closest?.("[data-help-topic]")?.dataset.helpTopic));
  node.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&!e.repeat)activate(e,"overview");});
  renderHelpParts(doc,node,short,symbol,hotKind);
  const style=mode=>{node.dataset.kind=mode;node.style.cssText=badgeStyle(symbol,mode);if(signal)node.style.boxShadow="inset 0 0 0 1px #b85c12";};
  const commit=host=>{marks.set(key,{node,short,detail,surface,host,symbol,signal,hotKind,signature:layoutSignature(host,surface)});};
  const within=(r,b)=>r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1;
  const complete=(limit)=>{
   const b=node.getBoundingClientRect();
   if(b.width<=0||b.height<=0||!within(b,limit)||node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1)return false;
   if(![...node.children].every(n=>within(n.getBoundingClientRect(),b)))return false;
   for(let n=node.parentElement;n&&surface.contains(n);n=n.parentElement){const cs=win.getComputedStyle(n),r=n.getBoundingClientRect();if(/hidden|clip|auto|scroll/.test(cs.overflowX)&&(b.left<r.left-1||b.right>r.right+1))return false;if(/hidden|clip|auto|scroll/.test(cs.overflowY)&&(b.top<r.top-1||b.bottom>r.bottom+1))return false;}
   return true;
  };
  const candidates=hosts(name,surface);
  for(const mode of ["inline","compact"])for(const host of candidates){
   const before=surface.getBoundingClientRect(),hostBefore=host.getBoundingClientRect();
   if(before.width<=0||hostBefore.width<=0)continue;
   const children=[...host.children].filter(x=>!x.matches("."+MARK)).slice(0,24).map(x=>({node:x,rect:x.getBoundingClientRect()}));
   style(mode);host.append(node);
   const after=surface.getBoundingClientRect(),hostAfter=host.getBoundingClientRect(),badge=node.getBoundingClientRect();
   const safe=complete(before)&&after.height<=before.height+1&&after.width<=before.width+1&&hostAfter.height<=hostBefore.height+1&&children.every(({node,rect})=>{const r=node.getBoundingClientRect();return r.width>=rect.width-1&&r.height<=rect.height+1&&Math.abs(r.top-rect.top)<=1&&(r.right<=badge.left+1||r.left>=badge.right-1||r.bottom<=badge.top+1||r.top>=badge.bottom-1);});
   if(safe){commit(host);return;}node.remove();
  }
  // Only insert into a real vertical flow, without modifying native styles.
  for(let header=name;header&&header!==surface;header=header.parentElement){
   const host=header.parentElement;if(!host||!surface.contains(host)||host.closest('a,button,[role="button"]'))continue;
   const cs=win.getComputedStyle(host),hs=win.getComputedStyle(header);
   if(!(cs.display==="block"||cs.display==="flow-root"||((cs.display==="flex"||cs.display==="inline-flex")&&cs.flexDirection==="column"))||hs.position==="absolute"||hs.position==="fixed")continue;
   const before=surface.getBoundingClientRect(),hostBefore=host.getBoundingClientRect(),headBefore=header.getBoundingClientRect();
   if(before.width<=0||hostBefore.width<=0||headBefore.width<=0)continue;
   const children=[...host.children].filter(x=>!x.matches("."+MARK)).slice(0,24).map(x=>({node:x,rect:x.getBoundingClientRect()}));
   style("row");header.after(node);
   const after=surface.getBoundingClientRect(),hostAfter=host.getBoundingClientRect(),badge=node.getBoundingClientRect(),headAfter=header.getBoundingClientRect();
   const safe=complete(after)&&within(badge,hostAfter)&&after.width<=before.width+1&&hostAfter.width<=hostBefore.width+1&&badge.top>=headAfter.bottom-1&&after.height>=before.height-1&&after.height<=before.height+badge.height+32&&children.every(({node,rect})=>{const r=node.getBoundingClientRect();return r.width>=rect.width-1&&r.height<=rect.height+1&&(r.right<=badge.left+1||r.left>=badge.right-1||r.bottom<=badge.top+1||r.top>=badge.bottom-1);});
   if(safe){commit(host);return;}node.remove();
  }
 }
 function shortRelation(r){
  const a=r.following,b=r.followsYou;
  if(a===true&&b===true)return "↔";
  if(a===false&&b===true)return "←";
  if(a===true&&b===false)return "→";
  if(a===false&&b===false)return "–";
  if(a===true)return "→?";if(b===true)return "?←";
  if(a===false)return "–?";if(b===false)return "?–";
  return "?";
 }
 function exact(v){return Number.isSafeInteger(v)&&v>=0?{value:v,approx:false}:null;}
 function mergePost(facts,loaded){if(!loaded)return facts;const out={...facts};
  for(const k of ["views","replies","likes","reposts","bookmarks"]){const n=exact(loaded[k]);if(!n)continue;if(!out[k]||(out[k].approx&&Math.abs(out[k].value-n.value)<=Math.max(1,out[k].value*0.05)))out[k]=n;}
  if(!Number.isFinite(out.createdAt)&&Number.isSafeInteger(loaded.createdAt))out.createdAt=loaded.createdAt;return out;
 }
 function postDisplay(facts,metric,baseline,followers){
  const signals=deriveReplySignals(facts,metric,baseline,followers);
  const parts=[];if(metric.pace!==null)parts.push("平均 "+(facts.views.approx?"≈":"")+Math.round(metric.pace)+" 浏览/分钟");
  if(metric.recent!==null)parts.push("观察增速 "+Math.round(metric.recent)+"/分钟");
  if(metric.rate!==null)parts.push("可见互动率 "+(metric.approx?"≈":"")+(metric.rate*100).toFixed(1)+"%");
  if(metric.ratio!==null)parts.push("浏览/回复 "+(metric.ratioApprox?"≈":"")+Math.round(metric.ratio));else if(facts.replies?.value===0&&facts.views)parts.push("0 回复");
  if(metric.opportunity)parts.push("⚡ 早期互动机会：浏览较快、回复较少（参考）");
  if(baseline.multiple!==null)parts.push("相对爆款倍数 "+baseline.multiple.toFixed(1)+"×（同作者、相近发布时长的 "+baseline.samples+" 条本地观察帖子；中位数 "+baseline.median+" 浏览）");
  else parts.push("相对爆款倍数：可比样本不足或基准不可用（至少 5 条其他帖子）");
  if(signals.propagation!==null)parts.push("传播倍数 "+(signals.propagationApprox?"≈":"")+signals.propagation.toFixed(2)+"×（浏览量 ÷ 粉丝数）");
  for(const [name,value] of [["收藏率",signals.bookmarkRate],["转发率",signals.repostRate],["评论率",signals.replyRate]])if(value)parts.push(name+" "+(value.approx?"≈":"")+(value.value*100).toFixed(2)+"%");
  if(signals.hotKind==="relative")parts.push("🔥 相对爆款：浏览量达到本地可比中位数的 3 倍以上");
  if(signals.hotKind==="breakout")parts.push("🔥 潜力热帖：至少 500 浏览、浏览量达到粉丝数且平均流速至少 5/分钟；不代表已确认爆款");
  if(signals.hotKind==="reach")parts.push("🔥 高热帖子：至少 1 万浏览，平均流速至少 25/分钟；不代表历史爆款倍数");
  if(signals.priority)parts.push("⚡ 优先考虑回复：6 小时内至少 100 浏览、流速至少 3/分钟、回复至多 150 条且浏览回复比至少 20:1（或明确 0 回复）；仅供参考，不保证曝光");
  const pace=metric.pace!==null&&metric.pace>=3?countLabel({value:Math.round(metric.pace),approx:Boolean(facts.views?.approx)})+"/m":"";
  const signal=[signals.hot?"🔥":"",signals.priority?"⚡":""].join("");
  const multiple=signals.hotKind==="relative"?baseline.multiple.toFixed(1)+"×":signals.hotKind==="breakout"?(signals.propagationApprox?"≈":"")+signals.propagation.toFixed(1)+"×粉":"";
  return {detail:parts.join("\n"),short:[signal,pace,multiple].filter(Boolean).join(" "),signal,hotKind:signals.hotKind};
 }
 // Do not run feed-wide DOM/layout work while a native compose surface is open.
 // This is a display-only guard; never intercept, delay or cancel Reply.
 function replyBusy(){return win.location.pathname==='/compose/post'||Boolean(doc.querySelector('[role="dialog"] [data-media-upload-dropzone] form,[role="dialog"] [data-testid="tweetTextarea_0"],[role="dialog"] [contenteditable="true"][role="textbox"]'));}
 function sync(){
  if(disposed||!active()||replyBusy())return;
  href=win.location.href;const owner=visibleViewerHandle(doc);
  if(owner!==viewer){clear();viewer=owner;}
  if(!owner){clear();report("no_viewer");return;}
  const now=Date.now(),live=new Set(),surfaces=findSurfaces(doc,href,owner),relations=new Map(),changes=new Map(),nextSurfaces=new WeakMap();
  trim(accounts,now);trim(samples,now);for(const [h,r] of nativeRelations)if(now-r.at>120000)nativeRelations.delete(h);while(nativeRelations.size>500)nativeRelations.delete(nativeRelations.keys().next().value);
  const posts=new Map(),postIds=[],nativeRows=[];
  const ownProfile=new URL(href).pathname.replace(/\/$/,"").toLowerCase()==="/"+owner;
  const columns=ownProfile?[...doc.querySelectorAll('main [data-testid="primaryColumn"]')]:[];
  const ownColumn=columns.length===1?columns[0]:null;
  const nativeFollowers=ownColumn&&settings.accounts?profileData({profile:true,surface:ownColumn,handle:owner},now).followers:null;
  const ownFollowers=ownColumn&&settings.accounts?(nativeFollowers??exact(page.user(owner)?.followers)):null;
  if(settings.posts){let n=0;for(const article of doc.querySelectorAll("article")){if(++n>MAX)break;const raw=postFacts(article,now);if(!raw)continue;postIds.push(raw.id);const loaded=page.post(raw.id),facts=mergePost(raw,loaded);const prev=samples.get(facts.id);const metric=derivePostMetrics({...facts,previous:prev});
    const ownKind=ownColumn&&ownColumn.contains(article)&&facts.author===owner&&!article.closest('[role="dialog"],[data-testid="sidebarColumn"]')?ownPostKind(article,loaded):null;
    if(ownKind==="original")originalHistory.observe(facts);else if(ownKind)originalHistory.forget(facts.id);
    if(["original","unknown"].includes(ownKind)&&settings.history)nativeRows.push(nativeRow(raw,nativeFollowers));
    if(facts.views&&!facts.views.approx&&(!prev||now-prev.at>=120000))samples.set(facts.id,{views:facts.views.value,at:now});
    history.observe(facts);posts.set(article,{facts,metric,ownKind});
  }}
  if(ownColumn)capture(owner,nativeRows,now);
  if(settings.accounts||settings.relationships){
   for(const s of surfaces){if(settings.relationships){const rows=relations.get(s.handle)??[],fact=readRelationship(s.surface,s.handle,{list:s.list,profile:s.profile});rows.push(fact);relations.set(s.handle,rows);const prior=priorSurfaces.get(s.surface);nextSurfaces.set(s.surface,{handle:s.handle,...fact});if(prior?.handle===s.handle&&typeof prior.following==="boolean"&&typeof fact.following==="boolean"&&prior.following!==fact.following){const c=changes.get(s.handle)??new Set();c.add(fact.following);changes.set(s.handle,c);}}
    if(settings.accounts){const a=profileData(s,now);if(Object.keys(a).length)accounts.set(s.handle,{...accounts.get(s.handle),...a,at:now});}}
  }
  // Native committed control transitions take precedence over stale timeline data, even after a hover card closes.
  for(const [h,rows] of relations){const dom=mergeFacts(rows),changed=changes.get(h),old=nativeRelations.get(h);if(changed?.size===1)nativeRelations.set(h,{following:[...changed][0],at:now});else if(changed?.size>1)nativeRelations.delete(h);else if(!old&&typeof dom.following==="boolean")nativeRelations.set(h,{following:dom.following,at:now});}
  priorSurfaces=nextSurfaces;
  // Account-only or relationship-only mode also needs canonical visible
  // post IDs to locate linked authors in the modern Relay provider.
  if(!settings.posts&&(settings.accounts||settings.relationships))for(const s of surfaces){
   if(!s.surface.matches("article")||!globalThis.ZaneReplyCopilotContent?.postExtractor?.isModernPost(s.surface))continue;
   const identity=globalThis.ZaneReplyCopilotContent?.postExtractor?.postIdentity(s.surface);
   if(identity?.statusId)postIds.push(identity.statusId);
  }
  page.request(owner,[...(ownColumn&&settings.accounts&&settings.posts?[owner]:[]),...(settings.accounts||settings.relationships?surfaces.map(s=>s.handle):[])],postIds,settings);
  for(const s of surfaces){
   const loaded=page.user(s.handle),dom=mergeFacts(relations.get(s.handle)??[]),r={following:nativeRelations.get(s.handle)?.following??dom.following??loaded?.following??null,followsYou:dom.followsYou??loaded?.followsYou??null};
   const account=settings.accounts?{...accounts.get(s.handle)}:null;
   if(account&&loaded){if(!account.followers||account.followers.approx)account.followers=exact(loaded.followers)??account.followers;if(!account.following||account.following.approx)account.following=exact(loaded.followingCount)??account.following;if(!account.joined&&Number.isSafeInteger(loaded.createdAt)){const d=new Date(loaded.createdAt);account.joined={year:d.getUTCFullYear(),month:d.getUTCMonth()+1};}}
   const relation=settings.relationships?formatRelationship(r):"",data=accountText(account),observed=posts.get(s.surface);posts.delete(s.surface);
   const post=observed?postDisplay(observed.facts,observed.metric,history.compare(observed.facts),observed.facts.author===s.handle?account?.followers:null):null;
   const symbol=settings.relationships?shortRelation(r):"";
   const short=[symbol,post?.short??"",account?.followers?countLabel(account.followers):""].filter(Boolean).join(" ");
   const detail=[relationIntroduction(symbol)||relation,data,post?.detail??""].filter(Boolean).join("\n");
   mark(s.name,s.name,s.surface,short|| (data?"资料":""),detail,live,symbol,post?.signal??"",post?.hotKind??null);
  }
  // Post-only display on recognized native name headers, including own posts.
  // Never append a new row if a reliable existing header is not found.
  const livePanels=new Set();
  for(const [article,observed] of posts){
   const original=observed.ownKind?originalPostDisplay(observed.facts,observed.ownKind,originalHistory.compare(observed.facts),ownFollowers):null;
   if(original){const trend=settings.history?historyStats[observed.facts.id]:null;original.panel.recent=trend?.recent??null;original.panel.series=trend?.series??[];}
   if(original&&originalPanels.show(article,observed.facts.id,original,()=>openAnalysis(article,observed.facts.id,owner))){livePanels.add(article);continue;}
   const post=original??postDisplay(observed.facts,observed.metric,history.compare(observed.facts),null);
   const names=[...article.querySelectorAll('[data-testid="User-Name"],[data-testid="UserName"],[data-testid="User-Names"]')].filter(n=>owned(n,article));
   if(names.length===1)mark(names[0],names[0],article,post.short,post.detail,live,"",post.signal,post.hotKind);
  }
  originalPanels.prune(livePanels);
  for(const [key,entry] of marks)if(!live.has(key)||!key.isConnected){tooltip.detach(entry.node);marks.delete(key);}
  report(marks.size||originalPanels.size?"ready":live.size?"no_fit":surfaces.length?"no_evidence":"no_surfaces");

 }
 function cancelScheduled(){epoch++;scheduled=false;if(frame!==null)win.cancelAnimationFrame?.(frame);if(deadline!==null)win.clearTimeout(deadline);frame=deadline=null;}
 function schedule(immediate=false){
  if(disposed||!active())return;if(scheduled&&immediate===true)cancelScheduled();if(scheduled)return;scheduled=true;const g=epoch;
  const run=()=>{if(g!==epoch||!scheduled)return;cancelScheduled();try{sync();}catch{clear();report("render_failed");}};
  // Initial settings/visibility work must not depend on paused RAF.
  if(immediate===true||typeof win.requestAnimationFrame!=="function"){win.queueMicrotask(run);return;}
  frame=win.requestAnimationFrame(run);if(typeof win.setTimeout==="function")deadline=win.setTimeout(run,120);
 }
 function disconnect(){cancelScheduled();observer?.disconnect();observer=null;if(timer!==null)win.clearInterval(timer);timer=null;clear();}
 const stop=subscribe(api,(v,info={ok:true})=>{settings=v;disconnect();if(!active()){report(info.ok?"disabled":"preference_unavailable");return;}report("settings_ready");observer=new win.MutationObserver(records=>{const relevant=records.filter(r=>{const n=r.target.nodeType===1?r.target:r.target.parentElement;return !n?.closest("."+MARK+",."+TOOLTIP_CLASS+",."+ORIGINAL_PANEL_CLASS)&&!(r.type==="childList"&&[...r.addedNodes,...r.removedNodes].length&&[...r.addedNodes,...r.removedNodes].every(x=>x.nodeType===1&&x.matches("."+MARK+",."+TOOLTIP_CLASS+",."+ORIGINAL_PANEL_CLASS)));});if(!relevant.length)return;const controls='button[data-testid$="-follow"],button[data-testid$="-unfollow"],button[data-testid="follow"],button[data-testid="unfollow"],button[data-slot="xds-button"],button[aria-label*="@"]';const urgent=settings.relationships&&relevant.some(r=>{const n=r.target.nodeType===1?r.target:r.target.parentElement;return !!n?.closest(controls)||(r.type==="childList"&&[...r.addedNodes,...r.removedNodes].some(x=>x.nodeType===1&&(x.matches(controls)||x.querySelector(controls))));});schedule(urgent);});
 observer.observe(doc.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["aria-label","data-testid","data-slot","href","datetime","hidden","aria-hidden","disabled","aria-disabled"]});
 timer=win.setInterval(schedule,5000);schedule(true);});
 const onVisibility=()=>{if(doc.visibilityState==="visible"){cancelScheduled();schedule(true);}};doc.addEventListener("visibilitychange",onVisibility);
 win.addEventListener("popstate",schedule);win.addEventListener("resize",schedule);win.navigation?.addEventListener("currententrychange",schedule);
 return ()=>{disposed=true;stop();disconnect();tooltip.dispose();page.dispose();doc.removeEventListener("visibilitychange",onVisibility);win.removeEventListener("popstate",schedule);win.removeEventListener("resize",schedule);win.navigation?.removeEventListener("currententrychange",schedule);};
}
