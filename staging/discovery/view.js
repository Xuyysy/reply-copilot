import {revalidateCandidate} from "./model.js";
// Render only trusted normalized records; textContent avoids HTML injection.
// No native X data-testid emulation, reply click spoofing or automatic send.
export function renderDiscovery(root,state,{now=Date.now()}={}){
 const doc=root.ownerDocument;root.replaceChildren();
 const heading=doc.createElement("h2");heading.textContent="发现新人 · 仅未关注蓝 V";root.append(heading);
 const status=doc.createElement("p");status.setAttribute("role","status");root.append(status);
 if(state?.status!=="ready"){status.textContent=state?.status==="loading"?"正在加载…":"数据来源尚不可用";return;}
 const rows=Array.isArray(state.posts)?state.posts.slice(0,100).map(c=>revalidateCandidate(c,state.ownerUserId,now)).filter(Boolean):[];
 status.textContent=rows.length?"已确认的候选帖子（状态以最近验证为准）":"暂无符合条件的帖子";
 for(const p of rows){
  const card=doc.createElement("section"),author=doc.createElement("strong"),body=doc.createElement("p"),meta=doc.createElement("p"),link=doc.createElement("a");
  author.textContent="@"+p.handle+" · 蓝 V · 未关注";body.textContent=p.text;body.style.whiteSpace="pre-wrap";body.style.overflowWrap="anywhere";
  meta.textContent=["点赞 "+(p.likes??"未知"),"回复 "+(p.replies??"未知"),"浏览 "+(p.views??"未知")].join(" · ");
  link.href=p.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent="打开原帖并使用原生回复";
  card.append(author,body,meta,link);root.append(card);
 }
}
