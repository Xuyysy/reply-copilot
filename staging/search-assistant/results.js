import {classify} from "./core.js";
import {handleOf} from "../insights/relationships.js";
const color=v=>String(v??"").replace(/\s+/g,"").toLowerCase();
const blueColor=v=>["#1d9bf0","rgb(29,155,240)"].includes(color(v));
const otherColor=v=>["#e2b719","#d4af37","#829aab","rgb(226,183,25)","rgb(212,175,55)","rgb(130,154,171)"].includes(color(v));
// Only owned native author badge, never a quoted account or arbitrary blue text.
// Generic "Verified account" and missing/ambiguous markup are unknown.
export function nativeBlue(name,surface,win){
 if(!name?.isConnected||!surface?.contains(name))return null;
 // Modern X can place the badge beside the author link. Broaden only to
 // its immediate header parent when all profile links identify this author.
 let header=name;
 if(name.matches?.("a[href]")){
  const parent=name.parentElement,h=handleOf(name.getAttribute("href"));
  if(h&&parent&&parent!==surface&&surface.contains(parent)&&!parent.querySelector('[data-testid="tweetText"],[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],article')){
   const hs=new Set([...parent.querySelectorAll("a[href]")].map(a=>handleOf(a.getAttribute("href"))).filter(Boolean));
   if(hs.size===1&&hs.has(h))header=parent;
  }
 }
 const badges=[...header.querySelectorAll('svg[data-testid="icon-verified"]')].filter(n=>n.closest("article")===surface&&!n.closest('[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],[hidden],[aria-hidden="true"],[inert]')&&!globalThis.ZaneReplyCopilotContent?.postExtractor?.isQuoteContent?.(n,surface));
 if(badges.length!==1)return null;
 const n=badges[0],label=(n.getAttribute("aria-label")||"").normalize("NFKC").trim().toLowerCase(),computed=win?.getComputedStyle?.(n);
 if(computed&&(computed.display==="none"||computed.visibility==="hidden"||computed.visibility==="collapse"))return null;
 if(["business verified","government verified","organization verified","verified organization","government account","verified business","企业认证","政府认证","机构认证"].includes(label))return false;
 if(n.querySelector("linearGradient,radialGradient"))return null;
 const explicit=["blue verified","blue checkmark","蓝v认证","蓝色认证标记"].includes(label);
 const colors=[n.getAttribute("fill"),n.style.color,n.style.fill,computed?.fill,...[...n.querySelectorAll("path[fill]")].map(p=>p.getAttribute("fill"))];
 if(color(computed?.fill)==="currentcolor")colors.push(computed.color);
 const blue=explicit||colors.some(blueColor),other=colors.some(otherColor);
 if(blue&&other)return null;
 return blue?true:other?false:null;
}
// Revalidate the canonical identity at click time: a virtualized native
// article can be recycled while a result button is still rendered.
export function resultStillOwnsPost(row){
 if(!row?.surface?.isConnected)return false;
 const id=globalThis.ZaneReplyCopilotContent?.postExtractor?.postIdentity(row.surface);
 if(!id||String(id.statusId)!==String(row.id))return false;
 try{const u=new URL(id.sourceUrl),m=u.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/status\/(\d+)\/?$/);return Boolean(m&&m[1].toLowerCase()===row.handle&&m[2]===String(row.id)&&["https://x.com","https://twitter.com"].includes(u.origin)&&!u.username&&!u.password);}catch{return false;}
}
// Never treat negative page/cache evidence as confirmation. A displayed
// positive relationship can conservatively exclude an already-followed
// author, unless the current native evidence contradicts it or conflicts.
export function followedExclusion(fact,filters){
 return ["not-following","incoming"].includes(filters?.relationship)&&
  (fact?.following===true||(fact?.following==null&&!fact?.followingConflict&&fact?.displayFollowing===true));
}
const adultWarning=/^(?:sensitive content|sensitive media|adult content|nudity|sexual content|pornographic content|this media may contain sensitive material|this post may contain sensitive content|this media may contain adult content|敏感内容|敏感媒体|成人内容|色情内容|此媒体可能包含敏感内容|此帖子可能包含敏感内容|センシティブな内容|成人向けコンテンツ)[.!。]?$/i;
const explicitPromotion=/(?:成人视频|色情视频|成人视频合集|色情资源|裸聊|成人视频资源|成人影片|同城约炮|约炮服务|adult videos?|porn videos?|xxx videos?|nude video chat)/i;
const solicitation=/(?:加[微vＶ]|私信|进群|入群|点击(?:链接|主页)|主页(?:链接|自取)|免费(?:看|领取)|下载|完整版|出售|约我|telegram|whatsapp|onlyfans|fansly|dm me|link in bio|subscribe|full video|join my|watch now)/i;
export function sensitivePost(article){
 // Read only native warning UI and authored text; never open or analyze
 // underlying sensitive media, account profiles or external links.
 for(const n of article.querySelectorAll('[data-testid="sensitiveMediaWarning"],[data-testid="sensitiveContentWarning"],[data-testid="tweetInterstitial"],[data-testid="interstitial"],[data-testid="contentWarning"],[role="alert"]')){
  if(n.closest('[hidden],[aria-hidden="true"],[inert]'))continue;
  const label=(n.getAttribute("aria-label")||n.textContent||"").normalize("NFKC").trim().replace(/\s+/g," ");
  if(adultWarning.test(label)||/this (?:media|post|tweet) (?:may contain|contains) (?:sensitive|adult|sexual) (?:material|content)|此(?:媒体|帖子|推文)可能包含敏感内容|此(?:媒体|帖子|推文)包含成人内容/i.test(label))return true;
 }
 for(const n of article.querySelectorAll('[data-testid="tweetText"]')){
  if(n.closest('[hidden],[aria-hidden="true"],[inert]'))continue;
  const text=(n.textContent||"").normalize("NFKC").slice(0,3000);
  if(explicitPromotion.test(text)&&solicitation.test(text))return true;
 }
 return false;
}
export function summarize(rows,filters,owner,win){
 const extractor=globalThis.ZaneReplyCopilotContent?.postExtractor,unique=new Map();
 for(const r of rows.slice(0,300)){
  if(!r.surface?.isConnected||typeof r.handle!=="string")continue;
  const identity=extractor?.postIdentity(r.surface);
  if(!identity?.statusId||!identity.sourceUrl)continue;
  let author;try{const u=new URL(identity.sourceUrl),m=u.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/status\/(\d+)\/?$/);if(!m||m[2]!==String(identity.statusId)||!["https://x.com","https://twitter.com"].includes(u.origin)||u.username||u.password)continue;author=m[1].toLowerCase();}catch{continue;}
  if(author!==r.handle)continue;
  const blue=nativeBlue(r.name,r.surface,win);
  const status=followedExclusion(r,filters)||((r.surface.querySelectorAll)&&sensitivePost(r.surface))?"excluded":classify({blue,following:r.following,followsYou:r.followsYou,self:r.handle===owner},filters);
  const reasons=status==="unknown"?{blue:filters.blue!==false&&blue===null,relationship:filters.relationship!=="all"&&(typeof r.following!=="boolean"||(["incoming","mutual"].includes(filters.relationship)&&typeof r.followsYou!=="boolean"))}:null;
  const prev=unique.get(r.handle);
  if(!prev)unique.set(r.handle,{...r,id:identity.statusId,status,reasons});
  else if(prev.status!==status)unique.set(r.handle,{...prev,status:"unknown",reasons:{blue:!!(prev.reasons?.blue||reasons?.blue),relationship:!!(prev.reasons?.relationship||reasons?.relationship),conflict:true}});
  else if(status==="unknown")unique.set(r.handle,{...prev,reasons:{blue:!!(prev.reasons?.blue||reasons?.blue),relationship:!!(prev.reasons?.relationship||reasons?.relationship),conflict:!!prev.reasons?.conflict}});
 }
 const values=[...unique.values()];
 const unknown=values.filter(r=>r.status==="unknown");
 return {matches:values.filter(r=>r.status==="match"),candidates:unknown.filter(r=>r.reasons?.relationship&&!r.reasons?.blue&&!r.reasons?.conflict),unknown:unknown.length,excluded:values.filter(r=>r.status==="excluded").length,total:values.length,unknownReasons:{blue:unknown.filter(r=>r.reasons?.blue).length,relationship:unknown.filter(r=>r.reasons?.relationship).length,conflict:unknown.filter(r=>r.reasons?.conflict).length}};
}
