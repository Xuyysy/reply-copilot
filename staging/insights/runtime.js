import {subscribeSettings} from "./preferences.js";
import {findSurfaces,visibleViewerHandle,readRelationship,mergeFacts,formatRelationship,handleOf} from "./relationships.js";
import {parseCount,derivePostMetrics,countLabel,joinedLabel} from "./metrics.js";
const MARK="xrh-insight-v1",MAX=300,TTL=15*60000;
const blocked='[hidden],[aria-hidden="true"],[inert],[data-testid="tweetText"],[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],[data-testid^="card."],[data-testid="UserDescription"]';
const owned=(node,article)=>node.closest("article")===article&&!node.closest(blocked)&&!globalThis.ZaneReplyCopilotContent?.postExtractor?.isQuoteContent(node,article);
const nativeCount=(n)=>parseCount(n?.getAttribute("aria-label")||n?.textContent||"");
function oneCount(nodes){const values=nodes.map(nativeCount).filter(Boolean);if(!values.length||new Set(values.map(x=>x.value)).size!==1)return null;return values.find(x=>!x.approx)??values[0];}
function profileData(s,now){
 if(!(s.profile||s.surface.matches('[data-testid="HoverCard"],[data-base-ui-focusable][data-open]')))return {};
 const local=n=>!n.closest(blocked)&&!n.closest('article,[data-testid="UserCell"]');
 const result={};
 for(const [key,end] of [["followers","followers"],["following","following"]]){
  const links=[...s.surface.querySelectorAll("a[href]")].filter(a=>{if(!local(a))return false;try{const u=new URL(a.getAttribute("href"),"https://x.com");return ["https://x.com","https://twitter.com"].includes(u.origin)&&u.pathname.toLowerCase()==="/"+s.handle+"/"+end;}catch{return false;}});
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
 const get=(legacy,modern)=>oneCount(own('button[data-testid="'+legacy+'"],[role="button"][data-testid="'+legacy+'"],[data-engagement-action="'+modern+'"] a,[data-engagement-action="'+modern+'"] button'));
 const views=oneCount(own('a[href$="/status/'+identity.statusId+'/analytics"],[data-engagement-action="analytics"] a,[data-engagement-action="views"] a'));
 const times=own("time[datetime]").filter(n=>{const a=n.closest("a[href]");try{return new URL(a.href).pathname.endsWith("/status/"+identity.statusId);}catch{return false;}});
 const createdAt=times.length===1?Date.parse(times[0].getAttribute("datetime")):NaN;
 return {id:identity.statusId,views,replies:get("reply","reply"),likes:oneCount(own('button[data-testid="like"],button[data-testid="unlike"],[data-engagement-action="like"] button,[data-engagement-action="like"] a')),reposts:oneCount(own('button[data-testid="retweet"],button[data-testid="unretweet"],[data-engagement-action="retweet"] button,[data-engagement-action="retweet"] a')),bookmarks:get("bookmark","bookmark"),createdAt,now};
}
export function mountInsights({win,api,subscribe=subscribeSettings}){
 const doc=win.document,marks=new Map(),accounts=new Map(),samples=new Map();let settings={},disposed=false,scheduled=false,observer=null,viewer=null,href="",timer=null;
 function clear(){for(const mark of marks.values())mark.remove();marks.clear();accounts.clear();samples.clear();}
 function trim(map,now){for(const [k,v] of map)if(now-v.at>TTL)map.delete(k);while(map.size>500)map.delete(map.keys().next().value);}
 function mark(anchor,kind,text,live){
  const key=kind==="post"?anchor:anchor; // each anchor has at most one badge of each kind
  const k=kind==="post"?key:key;let entry=marks.get(k);
  if(!text)return;live.add(k);
  if(!entry){entry=doc.createElement(kind==="post"?"div":"span");entry.className=MARK;entry.dataset.kind=kind;entry.style.cssText="font-size:11px;line-height:1.4;opacity:.82;margin:2px 4px;padding:2px 5px;border:1px solid currentColor;border-radius:4px;max-width:100%;overflow-wrap:anywhere;pointer-events:none;"+(kind==="post"?"display:block;":"display:inline-block;");marks.set(k,entry);}
  if(entry.textContent!==text)entry.textContent=text;
  if(entry.parentElement!==anchor)anchor.append(entry);
 }
 function sync(){
  if(disposed||!Object.values(settings).some(Boolean))return;
  href=win.location.href;const owner=visibleViewerHandle(doc);
  if(owner!==viewer){clear();viewer=owner;}
  if(!owner){clear();return;}
  const now=Date.now(),live=new Set(),surfaces=findSurfaces(doc,href,owner),relations=new Map();
  trim(accounts,now);trim(samples,now);
  if(settings.accounts||settings.relationships){
   for(const s of surfaces){if(settings.relationships){const rows=relations.get(s.handle)??[];rows.push(readRelationship(s.surface,s.handle,{list:s.list,profile:s.profile}));relations.set(s.handle,rows);}
    if(settings.accounts){const a=profileData(s,now);if(Object.keys(a).length)accounts.set(s.handle,{...accounts.get(s.handle),...a,at:now});}}
   for(const s of surfaces){const relation=settings.relationships?formatRelationship(mergeFacts(relations.get(s.handle)??[])):"";const data=settings.accounts?accountText(accounts.get(s.handle)):"";
    const text=[relation,data].filter(Boolean).join(" · ");mark(s.name,"account",text,live);}
  }
  if(settings.posts){let n=0;for(const article of doc.querySelectorAll("article")){if(++n>MAX)break;const facts=postFacts(article,now);if(!facts)continue;const prev=samples.get(facts.id);const metric=derivePostMetrics({...facts,previous:prev});
    if(facts.views&&!facts.views.approx&&(!prev||now-prev.at>=120000))samples.set(facts.id,{views:facts.views.value,at:now});
    const parts=[];if(metric.pace!==null)parts.push("平均 "+(facts.views.approx?"≈":"")+Math.round(metric.pace)+" 浏览/分钟");
    if(metric.recent!==null)parts.push("观察增速 "+Math.round(metric.recent)+"/分钟");
    if(metric.rate!==null)parts.push("可见互动率 "+(metric.approx?"≈":"")+(metric.rate*100).toFixed(1)+"%");
    if(metric.ratio!==null)parts.push("浏览/回复 "+(metric.approx?"≈":"")+Math.round(metric.ratio));else if(facts.replies?.value===0&&facts.views)parts.push("0 回复");
    if(metric.opportunity)parts.push("早期互动机会（参考）");
    mark(article,"post",parts.join(" · "),live);
  }}
  for(const [key,node] of marks)if(!live.has(key)||!key.isConnected){node.remove();marks.delete(key);}
 }
 function schedule(){if(disposed||scheduled||!Object.values(settings).some(Boolean))return;scheduled=true;win.queueMicrotask(()=>{scheduled=false;sync();});}
 function disconnect(){observer?.disconnect();observer=null;if(timer!==null)win.clearInterval(timer);timer=null;clear();}
 const stop=subscribe(api,v=>{settings=v;disconnect();if(!Object.values(v).some(Boolean))return;observer=new win.MutationObserver(records=>{if(records.some(r=>{const n=r.target.nodeType===1?r.target:r.target.parentElement;return !n?.closest("."+MARK)&&!(r.type==="childList"&&[...r.addedNodes,...r.removedNodes].length&&[...r.addedNodes,...r.removedNodes].every(x=>x.nodeType===1&&x.matches("."+MARK)));}))schedule();});
 observer.observe(doc.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["aria-label","data-testid","data-slot","href","datetime","hidden","aria-hidden","disabled","aria-disabled"]});
 timer=win.setInterval(schedule,5000);schedule();});
 win.addEventListener("popstate",schedule);win.navigation?.addEventListener("currententrychange",schedule);
 return ()=>{disposed=true;stop();disconnect();win.removeEventListener("popstate",schedule);win.navigation?.removeEventListener("currententrychange",schedule);};
}
