import {classify} from "./core.js";
const blueColor=v=>["#1d9bf0","rgb(29,155,240)","rgb(29, 155, 240)"].includes((v??"").trim().toLowerCase());
// Only owned native author badge, never a quoted account or arbitrary blue text.
// Generic "Verified account" and missing/ambiguous markup are unknown.
export function nativeBlue(name,surface,win){
 if(!name?.isConnected||!surface?.contains(name))return null;
 const badges=[...name.querySelectorAll('svg[data-testid="icon-verified"]')].filter(n=>n.closest("article")===surface&&!n.closest('[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],[hidden],[aria-hidden="true"]'));
 if(badges.length!==1)return null;
 const n=badges[0],label=(n.getAttribute("aria-label")||"").trim().toLowerCase();
 if(["business verified","government verified","organization verified"].includes(label)||n.querySelector("linearGradient,radialGradient"))return null;
 if(["blue verified","blue checkmark","蓝v认证","蓝色认证标记"].includes(label))return true;
 if(blueColor(n.getAttribute("fill"))||blueColor(n.style.color)||blueColor(n.style.fill))return true;
 // Native badge may inherit its fill from an inline style; no computed style/layout reads.
 const p=[...n.querySelectorAll("path[fill]")];if(p.some(x=>blueColor(x.getAttribute("fill"))))return true;
 return null;
}
export function summarize(rows,filters,owner,win){
 const extractor=globalThis.ZaneReplyCopilotContent?.postExtractor,unique=new Map();
 for(const r of rows.slice(0,300)){
  if(!r.surface?.isConnected||typeof r.handle!=="string")continue;
  const identity=extractor?.postIdentity(r.surface);
  if(!identity?.statusId||!identity.sourceUrl)continue;
  let author;try{const u=new URL(identity.sourceUrl);author=u.pathname.split("/")[1].toLowerCase();if(!["https://x.com","https://twitter.com"].includes(u.origin))continue;}catch{continue;}
  if(author!==r.handle)continue;
  const status=classify({blue:nativeBlue(r.name,r.surface,win),following:r.following,followsYou:r.followsYou,self:r.handle===owner},filters);
  const prev=unique.get(r.handle);
  if(!prev)unique.set(r.handle,{...r,id:identity.statusId,status});
  else if(prev.status!==status)unique.set(r.handle,{...prev,status:"unknown"});
 }
 const values=[...unique.values()];
 return {matches:values.filter(r=>r.status==="match"),unknown:values.filter(r=>r.status==="unknown").length,excluded:values.filter(r=>r.status==="excluded").length,total:values.length};
}
