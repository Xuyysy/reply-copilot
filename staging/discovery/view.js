import {revalidateCandidate} from "./model.js";
// Render only trusted normalized records; textContent avoids HTML injection.
// No native X data-testid emulation, reply click spoofing or automatic send.
export function renderDiscovery(root,state,{now=Date.now(),limit=30,onRefresh,onMore,onClose,manualSearchLinks=[]}={}){
 const doc=root.ownerDocument;root.replaceChildren();
 const heading=doc.createElement("h2");heading.textContent="发现新人 · 仅未关注蓝 V";root.append(heading);
 const status=doc.createElement("p");status.setAttribute("role","status");root.append(status);
 const button=(label,fn)=>{const b=doc.createElement("button");b.type="button";b.textContent=label;b.style.cssText="margin:8px 8px 8px 0;padding:6px 12px;cursor:pointer;";b.addEventListener("click",fn);root.append(b);};
 const messages={topics_required:"当前搜索计划不可用，请检查设置后重试。",source_unavailable:"数据来源尚不可用",storage_unavailable:"本地缓存暂时无法打开，请关闭其他占用页面后重试。",owner_unverified:"无法确认当前 X 账号",identity_changed:"账号已变化，请重新打开",unauthenticated:"登录状态失效，请正常登录 X",forbidden:"X 拒绝了本次数据访问，插件已停止读取。当前没有可验证的新人帖子。",rate_limited:"接口限流，本次已停止",schema_changed:"响应结构不受支持",time_limit:"本次读取超时",invalid_pagination:"分页结构异常",operation_unavailable:"当前搜索接口版本不可用，已停止读取。需要更新获准的接口配置。",service_unavailable:"X 服务暂时不可用，请稍后手动重试。",network_unavailable:"网络请求失败，请检查连接后重试。"};
 // Stable, bounded semantic state for accessibility diagnostics and regression
 // assertions. Never include response bodies or arbitrary error strings.
 status.dataset.xrhDiscoveryState=state?.status==="ready"?"ready":state?.status==="loading"?"loading":"blocked";
 status.dataset.xrhDiscoveryReason=Object.hasOwn(messages,state?.reason)||["page_limit","source_exhausted"].includes(state?.reason)?state.reason:state?.status==="loading"?"":"source_error";
 if(state?.status!=="ready"){
  status.textContent=state?.status==="loading"?"正在加载…":messages[state?.reason]??"数据来源尚不可用";
  if(["forbidden","unauthenticated","operation_unavailable"].includes(state?.reason)){
   const note=doc.createElement("p");note.textContent="可手动打开 X 原生最新搜索，结果仅为候选，未确认全部是未关注蓝 V。";root.append(note);
   for(const entry of manualSearchLinks){
    let url;try{url=new URL(entry.url);}catch{continue;}
    if(url.origin!=="https://x.com"||url.pathname!=="/search"||url.searchParams.get("f")!=="live")continue;
    const a=doc.createElement("a");a.href=url.href;a.textContent=entry.label;a.target="_blank";a.rel="noopener noreferrer";a.dataset.xrhDiscoveryFallback="true";a.style.display="block";root.append(a);
   }
   if(typeof onClose==="function")button("返回原生时间线",onClose);
  }else if(typeof onRefresh==="function"&&state?.status!=="loading")button("重新加载",onRefresh);
  return;
 }
 const rows=Array.isArray(state.posts)?state.posts.slice(0,100).map(c=>revalidateCandidate(c,state.ownerUserId,now)).filter(Boolean):[];
 status.textContent=rows.length?"已确认的候选帖子（状态以最近验证为准）":"暂时没有符合条件的帖子。可以稍后刷新，或调整语言和主题筛选。";
 if(typeof onRefresh==="function")button("刷新",onRefresh);
 if(state.reason==="page_limit"){const note=doc.createElement("p");note.textContent="本次已达到读取上限，结果不代表全部帖子。";root.append(note);}
 const visible=Math.min(100,Math.max(1,Number.isInteger(limit)?limit:30));
 for(const p of rows.slice(0,visible)){
  const card=doc.createElement("section"),author=doc.createElement("strong"),body=doc.createElement("p"),meta=doc.createElement("p"),link=doc.createElement("a");
  author.textContent="@"+p.handle+" · 蓝 V · 未关注";body.textContent=p.text;body.style.whiteSpace="pre-wrap";body.style.overflowWrap="anywhere";
  meta.textContent=["点赞 "+(p.likes??"未知"),"回复 "+(p.replies??"未知"),"浏览 "+(p.views??"未知")].join(" · ");
  link.href=p.url;link.target="_blank";link.rel="noopener noreferrer";link.textContent="打开原帖并使用原生回复";
  card.append(author,body,meta,link);root.append(card);
 }
 if(rows.length>visible&&typeof onMore==="function")button("显示更多本次结果",onMore);
}
