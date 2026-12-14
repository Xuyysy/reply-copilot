// Shared vocabulary for timeline, instant tooltip and settings.
import {RELATION_TOPICS} from "./preferences.js";
export const RELATION_LEGEND=Object.freeze([
 ["↔","互相关注","你关注了对方，对方也关注了你。","#125c32","#d5f3df"],
 ["←","他关注我","对方关注了你，但你没有关注对方。","#124c91","#dbeaff"],
 ["→","我关注他","你关注了对方，但对方没有关注你。","#85420b","#ffebcd"],
 ["–","双方未关注","你没有关注对方，对方也没有关注你。","#475569","#e5e7eb"],
 ["?","关系未知","当前页面证据不足，不能判断双方是否关注。","#475569","#e5e7eb"],
 ["→?","我已关注，反向未知","你关注了对方，但无法判断对方是否关注你。","#85420b","#ffebcd"],
 ["?←","对方已关注，正向未知","对方关注了你，但无法判断你是否关注对方。","#124c91","#dbeaff"],
 ["–?","我未关注，反向未知","你没有关注对方，但无法判断对方是否关注你。","#475569","#e5e7eb"],
 ["?–","对方未关注，正向未知","对方没有关注你，但无法判断你是否关注对方。","#475569","#e5e7eb"]
]);
export const METRIC_LEGEND=Object.freeze([
 ["14.7K","粉丝数","K 表示千，M 表示百万；例如 14.7K 约为 1.47 万粉丝。"],
 ["24/m","平均浏览流速","自发布以来平均每分钟浏览 24 次，不是实时增速。"],
 ["⚡","优先考虑回复","6 小时内至少 100 浏览、流速至少 3/分钟、回复不超过 150 且每条回复对应至少 20 浏览（0 回复亦可）；近似值留安全余量，仅供参考。"],
 ["🔥 8.2×","相对爆款","浏览量至少 1,000，且达到同作者至少 5 条相近发布时长的本地观察帖子浏览中位数的 3 倍；不是全站排名。"],
 ["🔥 1.2×粉","潜力热帖","无需历史样本：发布至少 1 分钟且在 24 小时内，至少 500 浏览、粉丝数至少 50、浏览量达到粉丝数、平均流速至少 5/分钟。×粉表示传播倍数，不是历史爆款倍数。"],
 ["🔥","高热帖子","发布至少 1 分钟且在 24 小时内，至少 1 万浏览，平均流速至少 25/分钟；不是相对历史爆款。"],
 ["传播倍数","传播倍数","浏览量 ÷ 作者粉丝数；不是非粉丝浏览比例。"],
 ["收藏率 / 转发率 / 评论率","细分互动率","对应公开互动次数 ÷ 浏览量；缺少数据不计算。"],
 ["≈","近似值","原始数据有舍入或采用估算时使用。"],
 ["完整标签","完整显示","关系、热度信号、流速、倍数和粉丝数按可用数据完整显示；空间不足时紧凑或换行，悬停查看详情。"],
 ["资料","账号资料","有注册时间或关注数等信息，但没有可展示的粉丝数。"],
 ["粉关比","粉丝关注比","粉丝数量 ÷ 关注数量。"],
 ["可见互动率","可见互动率","回复、点赞、转发、书签总数 ÷ 浏览量；不含引用。"],
 ["浏览/回复","浏览回复比","浏览量 ÷ 回复数；0 回复时不计算比例。"],
 ["观察增速","近期观察增速","两次有效观察的浏览增量 ÷ 间隔分钟数。"]
]);
export function relationStyle(symbol){const row=RELATION_LEGEND.find(r=>r[0]===symbol);return {color:row?.[3]??"#475569",background:row?.[4]??"#e5e7eb"};}
export function relationIntroduction(symbol){const row=RELATION_LEGEND.find(r=>r[0]===symbol);return row?row[0]+" "+row[1]+"\n"+row[2]:"";}
export function badgeStyle(symbol,mode="inline"){const colors=relationStyle(symbol);
 const common="vertical-align:middle;flex:0 0 auto;font-weight:650;line-height:1.2;box-sizing:border-box;overflow:visible;text-overflow:clip;border:0;border-radius:5px;cursor:pointer;color:"+colors.color+";background-color:"+colors.background+";";
 if(mode==="row")return common+"display:block;width:max-content;max-width:100%;white-space:normal;align-self:flex-start;font-size:12px;margin:2px 0;padding:2px 4px;";
 if(mode==="compact")return common+"display:inline-block;white-space:nowrap;font-size:11px;max-width:none;margin-inline-start:2px;padding:1px 2px;";
 return common+"display:inline-block;white-space:nowrap;font-size:12px;max-width:none;margin-inline-start:3px;padding:1px 4px;";
}
// Render independent hit regions, preserving the exact original text/width.
export function renderHelpParts(doc,node,value,symbol,hotKind){
 node.replaceChildren();
 const append=(text,topic)=>{const part=doc.createElement("span");part.textContent=text;part.dataset.helpTopic=topic;part.style.cssText="display:inline-block;white-space:nowrap;vertical-align:baseline;";node.append(part);};
 for(const [i,word] of value.split(" ").entries()){
  if(i)node.append(doc.createTextNode(" "));
  if(word===symbol&&Object.hasOwn(RELATION_TOPICS,word)){append(word,RELATION_TOPICS[word]);continue;}
  if(word==="🔥⚡"||word==="🔥"||word==="⚡"){for(const emoji of word.match(/🔥|⚡/gu)??[])append(emoji,emoji==="⚡"?"priority":hotKind||"overview");continue;}
  const topic=word.endsWith("×粉")?"breakout":word.endsWith("×")?"relative":word.endsWith("/m")?"pace":word==="⋯"?"overview":word==="资料"?"account":/^(?:≈)?\d+(?:\.\d+)?[KM]?$/.test(word)?"followers":"overview";
  append(word,topic);
 }
}
export const TOOLTIP_CLASS="xrh-insight-tooltip-v2";
export function createInstantTooltip(win){
 const doc=win.document;let current=null,tip=null;
 const id="xrh-insight-tooltip-"+Math.random().toString(36).slice(2);
 function hide(){if(current)current.removeAttribute("aria-describedby");current=null;tip?.remove();tip=null;}
 function show(node){
  if(!node.isConnected||!doc.body)return;
  const detail=node.getAttribute("aria-label");if(!detail)return;
  if(current!==node||!tip?.isConnected){
   hide();current=node;tip=doc.createElement("div");tip.id=id;tip.className=TOOLTIP_CLASS;tip.setAttribute("role","tooltip");
   tip.style.cssText="position:fixed;z-index:2147483646;pointer-events:none;box-sizing:border-box;white-space:pre-line;overflow-wrap:anywhere;font:12px/1.5 system-ui,sans-serif;font-weight:400;text-align:start;color:#f8fafc;background:#202936;border:1px solid #64748b;border-radius:8px;padding:8px 10px;box-shadow:0 3px 12px #0003;overflow:hidden;transition:none;animation:none;left:0;top:0;";
   doc.body.append(tip);node.setAttribute("aria-describedby",id);
  }
  if(tip.textContent!==detail)tip.textContent=detail;
  const w=doc.documentElement.clientWidth,h=doc.documentElement.clientHeight;
  if(w<30||h<30){hide();return;}
  tip.style.maxWidth=Math.min(320,w-16)+"px";tip.style.maxHeight=(h-16)+"px";
  const anchor=node.getBoundingClientRect(),box=tip.getBoundingClientRect();
  const left=Math.max(8,Math.min(anchor.left,w-box.width-8));
  const below=anchor.bottom+6,above=anchor.top-box.height-6;
  const top=Math.max(8,Math.min(below+box.height<=h-8?below:above>=8?above:below,h-box.height-8));
  tip.style.left=left+"px";tip.style.top=top+"px";
 }
 function attach(node){
  node.tabIndex=0;
  node.addEventListener("pointerenter",e=>{if(e.pointerType!=="touch")show(node);});
  node.addEventListener("pointerleave",()=>{if(current===node&&doc.activeElement!==node)hide();});
  node.addEventListener("focus",()=>show(node));
  node.addEventListener("blur",()=>{if(current===node)hide();});
 }
 function refresh(node){if(current===node)show(node);}
 function detach(node){if(current===node)hide();node.remove();}
 function key(e){if(e.key==="Escape")hide();}
 doc.addEventListener("keydown",key);doc.addEventListener("scroll",hide,true);doc.addEventListener("visibilitychange",hide);
 win.addEventListener("resize",hide);win.addEventListener("popstate",hide);win.navigation?.addEventListener("currententrychange",hide);
 return {attach,refresh,detach,hide,dispose(){hide();doc.removeEventListener("keydown",key);doc.removeEventListener("scroll",hide,true);doc.removeEventListener("visibilitychange",hide);win.removeEventListener("resize",hide);win.removeEventListener("popstate",hide);win.navigation?.removeEventListener("currententrychange",hide);}};
}


// Native disclosure, isolated from native post text and action extraction.
// Charts use only actual observed counts, no invented historical points.
export const ORIGINAL_PANEL_CLASS="xrh-original-panel-v1";
const PANEL_CSS=`
:host{display:block;box-sizing:border-box;width:100%;min-width:0;max-width:100%;margin-top:8px;color:inherit;font:13px/1.45 system-ui,sans-serif;text-align:start;white-space:normal;overflow-wrap:anywhere}
*{box-sizing:border-box}
details{border:1px solid var(--line);border-radius:10px;background:var(--panel);overflow:hidden}
summary{list-style:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-height:34px;padding:7px 10px;cursor:pointer;outline-offset:-3px}
summary::-webkit-details-marker{display:none}
summary:focus-visible{outline:2px solid #1d9bf0}
.heading{font-weight:700;color:var(--accent)}
.short{font-variant-numeric:tabular-nums;font-weight:600;flex:1;min-width:0}
.arrow{margin-inline-start:auto;color:var(--muted);font-size:12px;flex:none}
.body{border-top:1px solid var(--line);padding:12px;display:grid;gap:14px}
details:not([open]) .body{display:none}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(130px,100%),1fr));gap:8px}
.tile{border:1px solid var(--line);border-radius:8px;padding:8px;min-width:0}
.label,.note{color:var(--muted);font-size:11px}
.value{font-weight:700;font-size:19px;font-variant-numeric:tabular-nums;margin-top:2px}
h4{margin:0 0 8px;font-size:13px;font-weight:650}
.chart{display:grid;gap:8px}
.barrow{display:grid;gap:4px}
.barlabel{display:flex;justify-content:space-between;gap:6px;font-variant-numeric:tabular-nums}
.track{height:7px;border-radius:4px;background:var(--track);overflow:hidden}
.fill{height:100%;border-radius:4px;background:#1d9bf0}
.fill.reference{background:var(--reference)}
.note{margin:0}
.more{font:inherit;color:var(--accent);background:transparent;border:1px solid var(--line);border-radius:8px;padding:9px;cursor:pointer;width:100%;font-weight:650}
.more:disabled{opacity:.55;cursor:wait}
.spark{width:100%;height:50px;color:var(--accent);display:block}
`;
export function createOriginalPanels(win){
 const doc=win.document,entries=new Map();
 const owned=(n,a)=>n.closest("article")===a&&!n.closest('[hidden],[aria-hidden="true"],[inert],[data-testid="tweetText"],[data-testid="quoteTweet"],[data-slot="embedded-tweet-frame"],[data-testid^="card."]')&&!globalThis.ZaneReplyCopilotContent?.postExtractor?.isQuoteContent(n,a);
 function target(article){
  const controls=[...article.querySelectorAll('[data-testid="reply"],[data-engagement-action="reply"]')].filter(n=>owned(n,article));
  const groups=[...new Set(controls.map(n=>n.closest('[role="group"]')).filter(g=>g&&owned(g,article)))];
  if(groups.length>1)return null;
  let anchor=groups[0]??(controls.length===1&&controls[0].parentElement===article?controls[0]:null);
  if(!anchor)return null;
  for(let parent=anchor.parentElement;parent&&article.contains(parent);anchor=parent,parent=parent.parentElement){
   if(parent.closest('a,button,[role="button"],[contenteditable="true"]'))return null;
   const cs=win.getComputedStyle(parent),as=win.getComputedStyle(anchor);
   if(/^(absolute|fixed)$/.test(cs.position)||/^(absolute|fixed)$/.test(as.position))return null;
   const flow=cs.display==="block"||cs.display==="flow-root"||((cs.display==="flex"||cs.display==="inline-flex")&&cs.flexDirection==="column");
   if(flow&&!/hidden|clip|scroll|auto/.test(cs.overflowY)&&parent.getBoundingClientRect().width>=140){
    if(!groups.length&&parent!==article)return null;
    return {parent,anchor:groups.length?anchor:null};
   }
   if(parent===article)break;
  }
  return null;
 }
 const el=(tag,cls,copy)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(copy!==undefined)n.textContent=copy;return n;};
 function theme(host,article){
  const rgb=win.getComputedStyle(article).color.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number)??[];
  const dark=rgb.length===3&&(rgb[0]+rgb[1]+rgb[2])/3>150;
  const values={"--line":dark?"#38444d":"#e1e8ed","--panel":dark?"rgba(255,255,255,.025)":"#fff","--track":dark?"#263441":"#e7eef3","--reference":dark?"#8498aa":"#94a3b8","--muted":dark?"#a5b3bf":"#536471","--accent":dark?"#54b5f5":"#1683cd"};
  for(const [k,v] of Object.entries(values))if(host.style.getPropertyValue(k)!==v)host.style.setProperty(k,v);
 }
 const number=(n,approx=false)=>(approx?"≈":"")+n.toLocaleString("zh-CN");
 function renderBody(entry,model){
  const body=entry.body;body.replaceChildren();
  const tiles=el("div","tiles");
  for(const [label,value] of [["公开浏览量",model.views],[model.rateLabel,model.rate],["传播倍数",model.propagation],["相对原创表现",model.comparable],["近期观察流速",model.recent==null?null:model.recent.toFixed(1)+"/m"]]){
   if(value==null)continue;
   const tile=el("div","tile");tile.append(el("div","label",label),el("div","value",value));tiles.append(tile);
  }
  if(tiles.children.length)body.append(tiles);
  if(Array.isArray(model.series)&&model.series.length>=2){
   const points=model.series,first=points[0].at,last=points.at(-1).at,max=Math.max(1,...points.map(v=>v.value)),ns="http://www.w3.org/2000/svg",svg=doc.createElementNS(ns,"svg"),line=doc.createElementNS(ns,"polyline");
   svg.setAttribute("class","spark");svg.setAttribute("viewBox","0 0 300 50");svg.setAttribute("role","img");svg.setAttribute("aria-label","真实观测浏览趋势");
   line.setAttribute("points",points.map(v=>[3+294*(v.at-first)/Math.max(1,last-first),47-44*v.value/max].join(",")).join(" "));line.setAttribute("fill","none");line.setAttribute("stroke","currentColor");line.setAttribute("stroke-width","2");svg.append(line);body.append(svg);
  }
  if(model.comparable&&model.samples>0)body.append(el("p","note","相近发布时长的已确认原创样本："+model.samples+" 条。"));
  const more=el("button","more","查看完整分析 ↗");more.type="button";more.disabled=!entry.openAnalysis;
  more.addEventListener("click",async e=>{if(!e.isTrusted||!entry.openAnalysis||more.disabled)return;more.disabled=true;more.textContent="打开中…";try{const ok=await entry.openAnalysis();if(!ok)throw Error("unavailable");more.textContent="查看完整分析 ↗";}catch{more.textContent="无法打开，点击重试";}finally{more.disabled=false;}});body.append(more);
  const notes=[model.rate!=null?(model.knownCount<4?"已知互动率仅包含已读到的 "+model.knownCount+"/4 项。":"互动率不含引用。"):"",model.lowViews?"浏览量较少。":"","公开数据不代表收益曝光。"];
  body.append(el("p","note",notes.filter(Boolean).join(" ")));

 }
 function remove(article){entries.get(article)?.host.remove();entries.delete(article);}
 function show(article,id,display,openAnalysis){
  const slot=target(article);if(!slot||!display?.panel){remove(article);return false;}
  let entry=entries.get(article);
  if(entry&&(entry.id!==id||entry.host.parentElement!==slot.parent||!entry.host.isConnected||(slot.anchor&&entry.host.previousElementSibling!==slot.anchor))){remove(article);entry=null;}
  if(!entry){
   const host=el("div",ORIGINAL_PANEL_CLASS),shadow=host.attachShadow({mode:"open"}),style=el("style","",PANEL_CSS),details=el("details"),summary=el("summary"),heading=el("span","heading"),short=el("span","short"),arrow=el("span","arrow","展开 ▾"),body=el("div","body");
   summary.append(heading,short,arrow);details.append(summary,body);shadow.append(style,details);
   entry={id,host,details,heading,short,arrow,body,model:null,signature:null,bodySignature:null,openAnalysis};
   for(const event of ["click","dblclick","pointerdown","pointerup","mousedown","mouseup","keydown","keyup"])host.addEventListener(event,e=>e.stopPropagation());
   details.addEventListener("toggle",()=>{arrow.textContent=details.open?"收起 ▴":"展开 ▾";if(details.open&&entry.model&&entry.bodySignature!==entry.signature){renderBody(entry,entry.model);entry.bodySignature=entry.signature;}if(!details.open){body.replaceChildren();entry.bodySignature=null;}});
   if(slot.anchor)slot.anchor.after(host);else slot.parent.append(host);
   const bounds=article.getBoundingClientRect(),box=host.getBoundingClientRect();
   if(box.width<=0||box.left<bounds.left-1||box.right>bounds.right+1){host.remove();return false;}
   entries.set(article,entry);
  }
  entry.openAnalysis=openAnalysis;
  theme(entry.host,article);
  const signature=JSON.stringify(display.panel);
  if(signature!==entry.signature){
   entry.model=display.panel;entry.signature=signature;
   entry.heading.textContent=display.panel.label;entry.short.textContent=display.short.slice(display.panel.label.length).trim().split(" ").join(" · ");
   entry.host.setAttribute("aria-label",display.detail);
   if(entry.details.open){renderBody(entry,entry.model);entry.bodySignature=signature;}
  }
  return true;
 }
 return {show,prune(live){for(const [article] of entries)if(!live.has(article)||!article.isConnected)remove(article);},clear(){for(const [article] of entries)remove(article);},get size(){return entries.size;}};
}
