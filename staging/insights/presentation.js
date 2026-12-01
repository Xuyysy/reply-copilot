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
