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
// Topic signals are local, stance-neutral, and intentionally not identity or
// viewpoint based. Explicit political events or multiple civic-conflict
// signals qualify; a single generic word such as policy does not.
const politicalEvent=/(?:总统大选|总统选举|国会选举|议会选举|选举结果|选举舞弊|选举造势|政党竞选|竞选集会|政治示威|政治抗议|军事政变|俄乌战争|巴以冲突|大选辩论|总统辩论|党派斗争|总统就职|政治宣传|政治迫害|presidential election|election results?|election fraud|political rally|campaign rally|party election|partisan politics|political propaganda|military coup|political protest|presidential debate|inauguration speech|ukraine war|israel.gaza war|選挙結果|大統領選挙|政党支持|政治的抗議)/i;
const politicalActors=/(?:总统|首相|议员|政党|国会|议会|政府官员|反对党|执政党|候选人|\b(?:president|prime minister|senator|parliament|congress|political party|politician|opposition party|government officials?)\b|大統領|首相|国会|政党)/i;
const politicalActions=/(?:竞选|投票|选票|拉票|党派|政权|弹劾|抗议|示威|外交冲突|制裁|军事冲突|战争|\b(?:election|campaign|ballot|impeachment|protest|partisan|sanctions|invasion|ceasefire|military conflict)\b|選挙|投票|抗議|政権)/i;
const adultStrong=/(?:成人视频|色情视频|色情图片|色情资源|成人直播|裸聊|成人视频合集|同城约炮|约炮服务|\b(?:porn(?:ography)?|nsfw|xxx|sex cam|nude video chat)\b|アダルト動画|成人向け動画)/i;
const adultTrade=/(?:福利视频|福利姬|成人资源|成人影片|私密视频|私房视频|裸照|露骨视频|同城交友|\b(?:onlyfans|fansly|adult content|adult videos?|nudes?)\b|無修正動画)/i;
const adultContext=/(?:私信|加微|进群|入群|完整版|主页|合集|资源|链接|点击|免费|付费|订阅|视频|图片|解锁|\b(?:dm|bio|link|subscribe|free|full video|leak|telegram|whatsapp|watch|unlock)\b)/i;
const educational=/(?:研究|监管|科普|预防|防范|识别|审核|过滤|举报|辟谣|未成年人保护|反色情|反诈骗|\b(?:research|moderation|prevention|reporting|filtering|regulation|safety|protecting minors)\b)/i;
function normalizeCopy(value){return String(value??"").normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,"").slice(0,4000);}
function articleText(article){
 const parts=[...article.querySelectorAll('[data-testid="tweetText"]')].filter(n=>!n.closest('[hidden],[aria-hidden="true"],[inert]')).map(n=>normalizeCopy(n.textContent));
 if(!parts.length){const fallback=globalThis.ZaneReplyCopilotContent?.postExtractor?.postText?.(article);if(typeof fallback==="string")parts.push(normalizeCopy(fallback));}
 return parts;
}
export function politicalText(value){const s=normalizeCopy(value);return politicalEvent.test(s)||(politicalActors.test(s)&&politicalActions.test(s));}
export function adultText(value){const s=normalizeCopy(value);if(explicitPromotion.test(s)&&solicitation.test(s))return true;return (adultStrong.test(s)&&(!educational.test(s)||adultContext.test(s)))||(adultTrade.test(s)&&adultContext.test(s)&&!educational.test(s));}
export function politicalPost(article){return articleText(article).some(politicalText);}
export function sensitivePost(article){
 // Read only native warning UI and authored text; never open or analyze
 // underlying sensitive media, account profiles or external links.
 for(const n of article.querySelectorAll('[data-testid="sensitiveMediaWarning"],[data-testid="sensitiveContentWarning"],[data-testid="tweetInterstitial"],[data-testid="interstitial"],[data-testid="contentWarning"],[role="alert"]')){
  if(n.closest('[hidden],[aria-hidden="true"],[inert]'))continue;
  const label=(n.getAttribute("aria-label")||n.textContent||"").normalize("NFKC").trim().replace(/\s+/g," ");
  if(adultWarning.test(label)||/this (?:media|post|tweet) (?:may contain|contains) (?:sensitive|adult|sexual) (?:material|content)|此(?:媒体|帖子|推文)可能包含敏感内容|此(?:媒体|帖子|推文)包含成人内容/i.test(label))return true;
 }
 return articleText(article).some(adultText);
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
  const status=followedExclusion(r,filters)||((r.surface.querySelectorAll)&&(sensitivePost(r.surface)||politicalPost(r.surface)))?"excluded":classify({blue,following:r.following,followsYou:r.followsYou,self:r.handle===owner},filters);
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
