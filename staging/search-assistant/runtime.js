import {PRESETS,LANGS,RELATIONS,DEFAULT_FILTERS,normalizeFilters,buildQuery,searchUrl} from "./core.js";
import {getConfig,updateConfig,watchConfig,startSearch,getActiveSearch} from "./preferences.js";
import {visibleViewerHandle} from "../insights/relationships.js";
import {subscribeInsightFacts} from "../insights/runtime.js";
import {summarize,resultStillOwnsPost,followedExclusion,sensitivePost,politicalPost} from "./results.js";
const INPUT='input[data-testid="SearchBox_Search_Input"],input[role="combobox"][aria-autocomplete],input[type="search"]';
const STYLE=`:host{display:block;box-sizing:border-box;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:inherit;min-width:0}:host([hidden]){display:none!important}*{box-sizing:border-box}button,input,select{font:inherit;color:inherit}button{cursor:pointer;background:transparent;border:1px solid var(--line);border-radius:9px;padding:7px;text-align:left}button:disabled{opacity:.5;cursor:default}button:hover:not(:disabled){background:var(--hover)}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}.panel{border:1px solid var(--line);background:var(--bg);border-radius:16px;padding:11px;display:flex;flex-direction:column;gap:9px;min-width:0;max-height:min(430px,calc(100dvh - 76px));overflow:hidden}.panel-head{flex:none;min-height:26px}.panel-head strong{font-size:16px;letter-spacing:-.2px}.body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:9px;scrollbar-width:thin}.body>*{flex:0 0 auto;min-width:0}.row{display:flex;align-items:center;gap:6px;min-width:0}.spread{justify-content:space-between}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.sub{font-size:11px;line-height:1.3;color:var(--muted)}.item{min-width:0;overflow-wrap:anywhere}.primary{background:#1d9bf0;color:white;border-color:#1d9bf0;font-weight:600;text-align:center}.fields{display:grid;gap:8px}.fields label{display:grid;gap:3px}input:not([type=checkbox]),select{width:100%;min-width:0;border:1px solid var(--line);border-radius:7px;padding:6px;background:var(--bg)}.toggle,.icon-action{border:0;padding:5px;display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--muted);border-radius:7px}.icon-action{width:26px;height:26px}.popup{position:fixed;z-index:2147483000;box-shadow:0 8px 24px #0003}.error{color:#d97706;overflow-wrap:anywhere}.preview{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.4 monospace;background:var(--hover);padding:8px;border-radius:8px}.list{display:grid;gap:5px}[hidden]{display:none!important}.list .item{flex:1}.small{padding:4px 6px;font-size:11px}.tile{position:relative;min-width:0;border:1px solid var(--line);border-radius:11px;background:var(--card);display:flex;align-items:stretch;overflow:hidden}.tile:hover{border-color:#1d9bf0}.tile .item{border:0;flex:1;padding:8px 5px 8px 9px;display:grid;gap:3px;min-height:58px;align-content:center}.tile .item strong{font-size:12px;line-height:1.25;font-weight:650}.tile .icon-action{align-self:flex-start;margin:3px 3px 0 0;width:22px;height:22px}.tile.accent{border-color:var(--blue-line);background:var(--blue-bg)}.tile.accent strong{color:var(--blue-text)}.toolbar{background:var(--card);border-radius:9px;padding:5px 7px}.toolbar label{display:flex;align-items:center;gap:4px;white-space:nowrap;font-size:12px}.toolbar select{width:auto;max-width:116px;padding:3px 5px}.section-title{font-size:12px;font-weight:650;color:var(--muted)}.saved{border-top:1px solid var(--line);padding-top:8px}.link-button{border:0;color:var(--blue-text);text-align:center;font-weight:600;padding:6px}.trigger{display:flex;align-items:center;gap:6px;background:var(--bg);border:1px solid var(--blue-line);color:var(--blue-text);border-radius:999px;padding:6px 10px;font-weight:650;white-space:nowrap;box-shadow:0 2px 8px #0001}.glyph{width:16px;height:16px;flex:none;color:var(--blue-text)}.icon-action .glyph,.toggle .glyph{width:14px;height:14px;color:inherit}.confirmed:not([hidden]){border:1px solid var(--blue-line);background:var(--blue-bg);border-radius:10px;padding:8px;max-height:none;overflow:visible}.confirmed .sub{overflow-wrap:anywhere}.saved .row{gap:3px}.saved .item{padding:6px}.saved .small{border:0}.empty{font-size:11px;color:var(--muted);padding:1px 0}.settings{border:1px solid var(--line);border-radius:9px;padding:8px}.settings select{width:auto}.confirmed details{border-top:1px solid var(--blue-line);padding-top:5px;min-width:0}.confirmed summary{cursor:pointer;padding:3px 0}.confirmed details button{display:block;width:100%;margin-top:4px;overflow-wrap:anywhere}`;
const ICONS={search:"M21 21l-5-5 M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0",new:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M19 8v6 M16 11h6",hot:"M12 22c-4 0-7-3-7-7 0-3 2-5 4-8 0 3 2 4 3 4 2-3 2-6 1-9 4 4 7 8 7 13 0 4-4 7-8 7Z",zap:"M13 2 3 14h8l-1 8L21 10h-8Z",check:"M12 2l3 3 4 1 1 4 2 2-2 3-1 4-4 1-3 2-3-2-4-1-1-4-2-3 2-2 1-4 4-1Z M8 12l3 3 5-6",users:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-4 M17 3a4 4 0 0 1 0 8",clock:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 6v6l4 2",edit:"M13 6l5 5 M4 20l5-1L21 7l-5-5L4 14Z",settings:"M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6",down:"m6 9 6 6 6-6",up:"m6 15 6-6 6 6",close:"m6 6 12 12 M18 6 6 18",back:"m15 18-6-6 6-6"};
function glyph(doc,key){const ns="http://www.w3.org/2000/svg",s=doc.createElementNS(ns,"svg"),p=doc.createElementNS(ns,"path");s.setAttribute("viewBox","0 0 24 24");s.setAttribute("class","glyph");s.setAttribute("aria-hidden","true");s.setAttribute("fill","none");s.setAttribute("stroke","currentColor");s.setAttribute("stroke-width","1.8");s.setAttribute("stroke-linecap","round");s.setAttribute("stroke-linejoin","round");p.setAttribute("d",ICONS[key]||ICONS.search);s.append(p);return s;}
const META=[["new","尚未关注的蓝 V","Not following"],["hot","近期高赞原创","High-like originals"],["zap","发现早期热门","Early discussions"],["check","近期活跃账号","Recently active"],["users","兴趣关键词匹配","Match your interests"],["clock","研究高赞历史帖","Past high-like posts"]];
const LANG_LABELS={all:["不限","Any"],zh:["中文","Chinese"],en:["英文","English"],ja:["日语","Japanese"],ko:["韩语","Korean"],es:["西语","Spanish"],fr:["法语","French"],de:["德语","German"],pt:["葡语","Portuguese"],id:["印尼语","Indonesian"]};

const text=(doc,tag,value,cls)=>{const n=doc.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n;};
export function mountSearchAssistant({win,api}){
 const doc=win.document;let zh=true;const t=(a,b)=>zh?a:b;
 let config=null,disposed=false,host=null,root=null,anchor=null,wide=false,opened=false,editing=null,timer=null,revision=0,error="",running=false,observer=null,refreshPending=false,slot=null,sideAnchor=null,settingsOpen=false,resizeObserver=null,themeObserver=null,themeKey="",deleting=null;
 let active=null,activeRoute="",activeRev=0,stopFacts=null,result=null,resultSignature="",navigating=false,expiryTimer=null,activeExpanded=null,candidatesExpanded=null;
 let timelineFacts=null,hiddenPosts=new Set(),filterStyle=null;
 const FILTER_ATTR="data-xrh-search-hidden";
 function clearTimeline(){
  for(const node of hiddenPosts)node.removeAttribute(FILTER_ATTR);
  hiddenPosts.clear();filterStyle?.remove();filterStyle=null;
 }
 function applyTimeline(){
  if(disposed||win.location.pathname!=="/search"||!doc.body){clearTimeline();return;}
  const owner=visibleViewerHandle(doc),href=win.location.href;
  const safe=new URL(href).searchParams.get("q")?.split(/\s+/).includes("filter:safe");
  const filters=active&&Date.now()<active.expiresAt&&active.owner===owner&&activeRoute===href+"|"+owner?active.filters:null;
  if(!safe&&!filters){clearTimeline();return;}
  const packet=timelineFacts?.href===href&&timelineFacts.owner===owner?timelineFacts:null;
  const facts=new Map((packet?.rows??[]).filter(resultStillOwnsPost).map(x=>[x.surface,x]));
  const next=new Set();
  for(const article of doc.querySelectorAll('main [data-testid="primaryColumn"] article')){
   if(article.closest('[role="dialog"],[data-testid="sidebarColumn"]')||article.parentElement?.closest("article"))continue;
   const reason=safe&&sensitivePost(article)?"sensitive":filters&&politicalPost(article)?"political":followedExclusion(facts.get(article),filters)?"followed":null;
   if(reason){next.add(article);if(article.getAttribute(FILTER_ATTR)!==reason)article.setAttribute(FILTER_ATTR,reason);}
  }
  for(const node of hiddenPosts)if(!next.has(node))node.removeAttribute(FILTER_ATTR);
  hiddenPosts=next;
  if(next.size&&!filterStyle?.isConnected){filterStyle=doc.createElement("style");filterStyle.textContent='article[data-xrh-search-hidden]{display:none!important}';(doc.head||doc.documentElement).append(filterStyle);}
 }
 function clearFacts(){stopFacts?.();stopFacts=null;timelineFacts=null;active=null;activeExpanded=null;candidatesExpanded=null;result=null;resultSignature="";if(expiryTimer!==null)win.clearTimeout(expiryTimer);expiryTimer=null;}
 function renderResults(){
  const box=root?.querySelector(".confirmed");if(!box)return;
  box.replaceChildren();
  if(!active||active.filters.relationship==="all"){box.hidden=true;return;}box.hidden=false;
  box.append(text(doc,"strong",active.filters.relationship==="not-following"?t("已确认：尚未关注","Confirmed: not following"):t("已确认的关系匹配","Confirmed relationship matches")));
  if(!result){box.append(text(doc,"div",t("等待当前页面的关系证据；若长期无结果，请检查账号洞察的关注关系设置。","Waiting for current relationship evidence; check account-insight relationship settings if this persists."),"sub"));return;}
  const summary=text(doc,"div",t("已识别 "+result.total+" 位 · 确认 "+result.matches.length+" · 待确认 "+result.unknown+" · 排除 "+result.excluded,"Recognized "+result.total+" · Confirmed "+result.matches.length+" · Unknown "+result.unknown+" · Excluded "+result.excluded),"sub");
  summary.dataset.xrhResultCounts=[result.matches.length,result.unknown,result.excluded,result.total].join(":");summary.setAttribute("role","status");box.append(summary);
  box.append(text(doc,"div",t("已关注作者按已知证据隐藏；未知关系保留待核实。过滤已识别成人及政治内容。","Known followed authors are hidden; unknown relationships remain unconfirmed. Detected adult and political posts are filtered."),"sub"));
  if(result.unknown){const q=result.unknownReasons;box.append(text(doc,"div",t("待确认原因（可重叠）：认证 "+q.blue+" · 关系 "+q.relationship+" · 重复证据冲突 "+q.conflict,"Unknown reasons (may overlap): badge "+q.blue+" · relationship "+q.relationship+" · conflicting rows "+q.conflict),"sub"));}
  if(!result.matches.length)box.append(text(doc,"div",result.total?t("当前没有可确认的匹配作者，可继续浏览原生结果。","No confirmed matches yet; continue browsing native results."):t("尚无可识别作者，请等待原生结果或继续浏览。","No recognizable authors yet; wait for native results or continue browsing."),"empty"));
  function locate(item,kind){
   const current=result?.[kind]?.find(x=>x.handle===item.handle);
   if(!active||Date.now()>=active.expiresAt||activeRoute!==win.location.href+"|"+visibleViewerHandle(doc)||!resultStillOwnsPost(current))return;
   current.surface.scrollIntoView({block:"center"});
  }
  for(const item of result.matches.slice(0,20)){
   const b=button("@"+item.handle,()=>locate(item,"matches"),"small");b.dataset.xrhResult=item.handle;box.append(b);
  }
  if(result.matches.length>20)box.append(text(doc,"div",t("仅展示前20位已确认作者","Showing first 20 confirmed authors"),"sub"));
  if(result.candidates.length){
   const details=doc.createElement("details");details.dataset.xrhCandidates="1";details.open=candidatesExpanded??!result.matches.length;
   const heading=text(doc,"summary",t("待核实关系（"+result.candidates.length+"）","Check relationships ("+result.candidates.length+")"),"sub");details.append(heading);
   details.addEventListener("toggle",()=>{if(details.isConnected)candidatesExpanded=details.open;});
   details.append(text(doc,"div",t("以下不是已确认匹配。点击定位原帖，再查看原生作者卡片；不自动访问或关注。","These are not confirmed matches. Locate the post, then inspect its native author card; no automatic visits or follows."),"sub"));
   for(const item of result.candidates.slice(0,10)){
    const b=button("@"+item.handle+" · "+t("待核实","Check"),()=>locate(item,"candidates"),"small");b.dataset.xrhCandidate=item.handle;details.append(b);
   }
   if(result.candidates.length>10)details.append(text(doc,"div",t("仅展示前10位待核实作者","Showing first 10 candidates"),"sub"));
   box.append(details);
  }
 }
 async function syncActive(){
  const owner=visibleViewerHandle(doc),href=win.location.href,key=href+"|"+(owner||"");
  if(key===activeRoute)return;activeRoute=key;const rev=++activeRev;clearFacts();applyTimeline();renderResults();
  if(!owner)return;
  try{const a=await getActiveSearch(api,owner);if(disposed||rev!==activeRev||!a||a.owner!==visibleViewerHandle(doc)||href!==win.location.href||!Number.isFinite(a.expiresAt)||Date.now()>=a.expiresAt)return;active=a;activeExpanded=a.filters.relationship!=="all"?true:null;applyTimeline();
   expiryTimer=win.setTimeout(()=>{clearFacts();applyTimeline();render();},Math.max(0,a.expiresAt-Date.now()));
   render();
   if(a.filters.relationship==="all")return;
   stopFacts=subscribeInsightFacts(win,packet=>{
    if(!active||Date.now()>=active.expiresAt||!packet||packet.owner!==active.owner||packet.href!==win.location.href||visibleViewerHandle(doc)!==active.owner){timelineFacts=null;applyTimeline();result=null;resultSignature="";renderResults();return;}
    timelineFacts=packet;applyTimeline();result=summarize(packet.rows,active.filters,active.owner,win);
    const signature=JSON.stringify([result.matches.map(x=>[x.handle,x.id]),result.candidates.map(x=>[x.handle,x.id]),result.unknown,result.excluded,result.total,result.unknownReasons]);
    if(signature!==resultSignature){resultSignature=signature;renderResults();}
   });renderResults();
  }catch{}
 }
 function button(label,action,cls){const n=text(doc,"button",label,cls);n.type="button";n.addEventListener("click",e=>{if(e.isTrusted)action();});return n;}
 function row(cls="row"){return text(doc,"div",undefined,cls);}
 function iconButton(key,label,action,cls="icon-action"){const b=button("",action,cls);b.append(glyph(doc,key));b.title=label;b.setAttribute("aria-label",label);return b;}
 function langLabel(v){const a=LANG_LABELS[v];return a?t(a[0],a[1]):v;}
 function setTheme(){if(!host)return;let bg="#fff",dark=false;for(const n of [doc.body,doc.documentElement]){const c=win.getComputedStyle(n).backgroundColor||"",m=c.match(/[\d.]+/g);if(!m||m.length<3||(m.length>3&&+m[3]===0))continue;bg=c;dark=(.2126*m[0]+.7152*m[1]+.0722*m[2])<128;break;}const key=bg+"|"+dark;if(key===themeKey)return;themeKey=key;host.style.color=dark?"#e7e9ea":"#0f1419";for(const [k,v] of Object.entries({"--bg":bg,"--line":dark?"#38444d":"#e1e8ed","--muted":dark?"#a5b3c0":"#536471","--hover":dark?"#273340":"#edf4f9","--card":dark?"#202b35":"#f7f9fa","--blue-line":dark?"#285777":"#c8e7fb","--blue-bg":dark?"#172c3c":"#edf7ff","--blue-text":dark?"#71c7ff":"#1377b7"}))host.style.setProperty(k,v);}

 async function refresh(){
  if(disposed)return;if(running){refreshPending=true;return;}
  const r=++revision;
  try{const c=await getConfig(api);if(!disposed&&r===revision){
   const changed=JSON.stringify(config)!==JSON.stringify(c);config=c;
   if(changed){render();schedule();}
  }}catch{if(!disposed&&r===revision){error=t("设置读取失败，请重新加载插件","Settings unavailable; reload extension");render();}}
 }
 async function change(action){
  if(running||disposed)return false;running=true;const r=++revision;
  const panel=root?.querySelector("[data-xrh-panel]");if(panel)panel.inert=true;
  let ok=false;
  try{const c=await updateConfig(api,action);if(!disposed&&r===revision){config=c;error="";ok=true;}}
  catch(e){if(!disposed){error=e?.code==="limit"?t("个人模块已达 50 个上限，请删除一个后重试","50 preset limit reached; delete one and retry"):e?.code==="conflict"?t("模块已被修改或删除，请取消后重新打开","Preset changed or deleted; cancel and reopen"):e?.code==="invalid"?t("搜索条件无效，请检查后重试","Invalid search conditions; review and retry"):t("保存失败，请重试","Save failed; retry");}}
  finally{running=false;if(!disposed){render();if(refreshPending){refreshPending=false;void refresh();}}}
  return ok;
 }
 async function navigate(f){
  if(navigating)return;navigating=true;
  const owner=visibleViewerHandle(doc),href=win.location.href;
  try{
   if(f.relationship!=="all"&&!owner)throw Error("Viewer unknown");
   const expected=searchUrl(f,win.location.origin),url=await startSearch(api,f,owner);
   if(disposed||win.location.href!==href||visibleViewerHandle(doc)!==owner)return;
   if(url!==expected)throw Error("Unexpected search destination");
   opened=false;editing=null;win.location.assign(url);
  }catch{error=t("搜索条件无效或账号身份未知","Invalid search or unknown viewer");render();}
  finally{navigating=false;}
 }
 function edit(p){if(running)return;error="";deleting=null;editing={id:p?.id||null,mode:p?.id?"edit":"create",name:p?.name||"",filters:normalizeFilters(p?.filters||{...DEFAULT_FILTERS,blue:config.blue,language:config.language})};render();}
 function select(label,key,opts,parent){const l=text(doc,"label",label),s=doc.createElement("select");for(const [v,n] of opts){const o=text(doc,"option",n);o.value=String(v);s.append(o);}s.dataset.xrhField=key;s.value=String(editing.filters[key]);s.addEventListener("change",()=>{editing.filters[key]=typeof editing.filters[key]==="number"?Number(s.value):s.value;preview();});l.append(s);parent.append(l);}
 function field(label,key,parent,type="text"){const l=text(doc,"label",label),n=doc.createElement("input");n.type=type;n.dataset.xrhField=key;n.value=editing.filters[key];if(type==="number"){n.min="0";n.max="100000000";n.step="1";}n.addEventListener("input",()=>{editing.filters[key]=type==="number"?Number(n.value):n.value;preview();});l.append(n);parent.append(l);}
 function check(label,key,parent){const l=row(),n=doc.createElement("input");n.type="checkbox";n.dataset.xrhField=key;n.checked=editing.filters[key];n.addEventListener("change",()=>{editing.filters[key]=n.checked;preview();});const w=text(doc,"label",label);w.prepend(n);l.append(w);parent.append(l);}
 function preview(){const p=root?.querySelector(".preview");if(p&&editing)p.textContent=buildQuery(editing.filters);}
 function render(){
  if(!root||disposed)return;zh=config?.uiLanguage!=="en";setTheme();root.replaceChildren(text(doc,"style",STYLE));if(!config)return;
  if(!wide){const trigger=button(t("搜索助手","Search assistant"),()=>{opened=!opened;render();place();},"trigger");trigger.prepend(glyph(doc,"search"));trigger.dataset.xrhAction="trigger";trigger.setAttribute("aria-expanded",String(opened));root.append(trigger);if(!opened){place();return;}}
  const collapsed=active&&activeExpanded!==null?!activeExpanded:config.collapsed;
  const panel=text(doc,"section",undefined,wide?"panel":"panel popup");panel.dataset.xrhPanel="1";panel.inert=running;const title=row("row spread panel-head");
  const toggle=iconButton(editing?"back":wide?(collapsed?"down":"up"):"close",t("折叠或关闭","Collapse or close"),()=>{
   if(editing){editing=null;error="";render();return;}
   if(!wide){opened=false;render();return;}
   if(running)return;
   const before=activeExpanded,session=active;
   if(active)activeExpanded=collapsed;
   toggle.disabled=true;
   void change({kind:"prefs",collapsed:!collapsed}).then(ok=>{
    if(!ok&&!disposed&&active===session){activeExpanded=before;render();}
   });
  },"toggle");toggle.dataset.xrhAction=editing?"back":"collapse";toggle.setAttribute("aria-label",editing?t("返回搜索助手","Back to search assistant"):wide?t(collapsed?"展开搜索助手":"折叠搜索助手",collapsed?"Expand search assistant":"Collapse search assistant"):t("关闭搜索助手","Close search assistant"));toggle.title=toggle.getAttribute("aria-label");if(editing){toggle.append(text(doc,"span",t("返回","Back")));toggle.style.width="auto";}toggle.setAttribute("aria-expanded",String(wide?!collapsed:opened));
  const heading=row();heading.append(glyph(doc,"search"),text(doc,"strong",editing?t("编辑搜索","Edit search"):t("搜索助手","Search assistant")));const actions=row();const settingsButton=iconButton("settings",t("搜索设置","Search settings"),()=>{settingsOpen=!settingsOpen;render();});settingsButton.dataset.xrhAction="settings";if(!editing)actions.append(settingsButton);actions.append(toggle);title.append(heading,actions);panel.append(title);root.append(panel);
  if(wide&&collapsed&&!editing)return;
  const body=row("body");panel.append(body);
  if(error){const status=text(doc,"div",error,"error");status.setAttribute("role","status");status.dataset.xrhStatus="1";body.append(status);}
  if(settingsOpen){const settings=row("row spread settings");settings.append(text(doc,"span",t("界面语言","Interface language")));const s=doc.createElement("select");for(const [v,n] of [["zh","中文"],["en","English"]]){const o=text(doc,"option",n);o.value=v;s.append(o);}s.value=config.uiLanguage;s.dataset.xrhPreference="ui-language";s.setAttribute("aria-label",t("界面语言","Interface language"));s.addEventListener("change",()=>void change({kind:"prefs",uiLanguage:s.value}));settings.append(s);body.append(settings);}
  const confirmed=text(doc,"div",undefined,"list confirmed");confirmed.dataset.xrhConfirmed="1";body.append(confirmed);renderResults();
  if(editing){
   const f=text(doc,"div",undefined,"fields"),name=doc.createElement("input");name.dataset.xrhField="name";name.setAttribute("aria-label",t("模块名称","Preset name"));name.placeholder=t("模块名称","Preset name");name.value=editing.name;name.maxLength=48;name.addEventListener("input",()=>{editing.name=name.value;});f.append(name);
   field(t("关键词（逗号分隔，任一匹配）","Keywords (comma separated, any match)"),"keywords",f);
   select(t("语言","Language"),"language",LANGS.map(v=>[v,langLabel(v)]),f);
   select(t("时间范围","Time range"),"hours",[0,1,3,6,12,24,72,168,720].map(v=>[v,v?v+" h":t("不限","Any")]),f);
   field(t("最低点赞","Minimum likes"),"minLikes",f,"number");field(t("最低回复","Minimum replies"),"minReplies",f,"number");field(t("指定作者","Author"),"author",f);
   check(t("创作者主题（未填写关键词时）","Creator topics (without keywords)"),"creatorFocus",f);check(t("蓝 V","Blue checks"),"blue",f);check(t("排除回复","Exclude replies"),"excludeReplies",f);check(t("排除转发","Exclude reposts"),"excludeReposts",f);
   select(t("排序","Sort"),"sort",[["latest",t("最新","Latest")],["top",t("热门","Top")]],f);
   select(t("关注关系","Relationship"),"relationship",RELATIONS.map((v,i)=>[v,[t("不限","Any"),t("我尚未关注","Not following"),t("关注我但我未关注","Follows me, not followed"),t("我已关注","Following"),t("互关","Mutual")][i]]),f);
   f.append(text(doc,"div",buildQuery(editing.filters),"preview"));
   f.append(button(t("复制搜索语句","Copy query"),async()=>{const q=buildQuery(editing.filters);if(!q)return;try{await win.navigator.clipboard.writeText(q);error=t("已复制搜索语句","Query copied");}catch{error=t("复制失败，可手动选择语句","Copy failed; select the query manually");}render();},"small"));
   f.append(button(t("搜索","Search"),()=>navigate(editing.filters),"primary"));
   const save=button(t("保存个人模块","Save preset"),async()=>{
    const e=editing;if(!e||running)return;
    if(!e.name.trim()){error=t("请输入模块名称","Enter a name");render();return;}
    if(!buildQuery(e.filters)){error=t("请至少设置一项有效搜索条件","Add at least one valid search condition");render();return;}
    // Preserve the draft on failure. Freeze inputs during the write to avoid
    // committing a different version from the one the user clicked Save on.
    e.id=e.id||win.crypto.randomUUID();
    for(const n of f.querySelectorAll("button,input,select"))n.disabled=true;
    const ok=await change({kind:"save",mode:e.mode,item:{id:e.id,name:e.name,filters:{...e.filters}}});
    if(ok&&!disposed&&editing===e){editing=null;render();}
   },"primary");save.dataset.xrhAction="save";f.append(save);
   f.append(button(t("取消","Cancel"),()=>{editing=null;error="";render();}));body.append(f);place();return;
  }
  const opts=row("row spread toolbar"),blue=doc.createElement("input");blue.type="checkbox";blue.checked=config.blue;blue.addEventListener("change",()=>void change({kind:"prefs",blue:blue.checked}));const bl=text(doc,"label",t("仅蓝 V","Blue only"));bl.prepend(blue);const lang=doc.createElement("select");lang.dataset.xrhPreference="post-language";lang.setAttribute("aria-label",t("帖子语言","Post language"));for(const v of LANGS){const o=text(doc,"option",langLabel(v));o.value=v;lang.append(o);}lang.value=config.language;lang.addEventListener("change",()=>void change({kind:"prefs",language:lang.value}));opts.append(bl,lang);body.append(opts);
  const focusLabel=text(doc,"label",t("创作者优选（AI / 商业 / 创作）","Creator focus (AI / business / content)"),"row sub");const focus=doc.createElement("input");focus.type="checkbox";focus.checked=config.creatorFocus;focus.dataset.xrhPreference="creator-focus";focus.addEventListener("change",()=>void change({kind:"prefs",creatorFocus:focus.checked}));focusLabel.prepend(focus);body.append(focusLabel);
  const cards=row("grid");PRESETS.forEach((p,i)=>{
   const filters={...p.filters,blue:p.id==="new-blue"?true:config.blue,language:config.language,creatorFocus:config.creatorFocus},meta=META[i];
   const tile=row("tile"+(i===0?" accent":""));
   const btn=button("",()=>p.id==="same-topic"?edit({name:zh?p.zh:p.en,filters}):navigate(filters),"item");btn.dataset.xrhPreset=p.id;btn.setAttribute("aria-label",zh?p.zh:p.en);
   const top=row();top.append(glyph(doc,meta[0]),text(doc,"strong",zh?p.zh:p.en));btn.append(top,text(doc,"span",t(meta[1],meta[2]),"sub"));
   const customize=iconButton("edit",t("调整条件","Customize"),()=>edit({name:zh?p.zh:p.en,filters}));customize.dataset.xrhCustomize=p.id;tile.append(btn,customize);cards.append(tile);
  });body.append(cards);
  const saved=row("list saved"),h=row("row spread"),add=button(t("＋ 新建","+ New"),()=>edit(),"small");add.dataset.xrhAction="new";h.append(text(doc,"span",t("我的搜索","My searches"),"section-title"),add);saved.append(h);
  if(!config.saved.length)saved.append(text(doc,"span",t("保存常用条件，一键再次搜索","Save your favorite search filters"),"empty"));
  for(const [index,p] of config.saved.entries()){
   const item=row();item.dataset.xrhSavedRow=p.id;
   const run=button(p.name,()=>navigate(p.filters),"item"),editBtn=iconButton("edit",t("编辑","Edit"),()=>edit(p)),up=button("↑",()=>void change({kind:"move",id:p.id,direction:-1}),"small"),down=button("↓",()=>void change({kind:"move",id:p.id,direction:1}),"small"),del=button("×",()=>{deleting=p.id;error="";render();},"small");
   for(const [n,action,label] of [[run,"run",p.name],[editBtn,"edit",t("编辑","Edit")],[up,"up",t("上移","Move up")],[down,"down",t("下移","Move down")],[del,"delete",t("删除","Delete")]]){n.dataset.xrhSaved=action+":"+p.id;n.setAttribute("aria-label",label);}
   up.disabled=index===0;down.disabled=index===config.saved.length-1;
   item.append(run,editBtn,up,down,del);saved.append(item);
   if(deleting===p.id){const confirmRow=row("row spread");const label=text(doc,"span",t("删除此模块？","Delete this preset?"),"sub");const yes=button(t("删除","Delete"),async()=>{if(await change({kind:"delete",id:p.id})){deleting=null;render();}},"small"),no=button(t("取消","Cancel"),()=>{deleting=null;render();},"small");yes.dataset.xrhSaved="confirm-delete:"+p.id;no.dataset.xrhSaved="cancel-delete:"+p.id;confirmRow.append(label,yes,no);saved.append(confirmRow);}
  }body.append(saved);body.append(button(t("自定义高级搜索","Advanced search"),()=>edit(),"link-button"));place();
 }
 // Insert in normal flow only. X uses translated/sticky/fixed containers
 // for some sidebar variants; do not put a tall panel inside that box.
 function safeSlot(wrap,side){
  if(!wrap||!side||wrap===side||!side.contains(wrap)||side.getBoundingClientRect().width<290)return null;
  for(let n=wrap.parentElement;n;n=n.parentElement){
   const c=win.getComputedStyle(n);
   if(["sticky","fixed","absolute"].includes(c.position)||c.transform!=="none"||/paint|strict|content/.test(c.contain)||/hidden|clip|scroll|auto/.test(c.overflowY))return null;
   if(n===doc.body||n===doc.documentElement)break;
  }
  const box=wrap.getBoundingClientRect(),rail=side.getBoundingClientRect();return box.width>=180&&box.height>0&&rail.left>=0&&rail.right<=win.innerWidth+1?wrap:null;
 }
 function place(){
  if(wide||!host||!anchor?.isConnected)return;
  const r=anchor.getBoundingClientRect(),side=sideAnchor?.getBoundingClientRect(),vw=win.innerWidth,vh=win.innerHeight;
  const width=Math.max(0,Math.min(350,vw-16)),trigger=root?.querySelector('[data-xrh-action="trigger"]');
  host.style.position="fixed";host.style.zIndex="2147483000";host.style.width="max-content";
  const tw=trigger?.getBoundingClientRect().width||100,th=trigger?.getBoundingClientRect().height||32;
  const visible=r.bottom>8&&r.top<vh-8,rail=side&&side.width>0&&side.right>0&&side.left<vw;
  if(!visible&&!rail){host.style.visibility="hidden";return;}
  host.style.visibility="visible";
  const right=visible?r.right:side.right;
  const outside=right+tw+12<=vw;
  const left=Math.max(8,Math.min(vw-tw-8,outside?right+8:right-tw));
  const top=Math.max(8,Math.min(vh-th-8,visible?(outside?r.top:r.bottom+6):8));
  host.style.left=left+"px";host.style.top=top+"px";
  const p=root?.querySelector(".popup");if(p){
   const bottom=top+th+6,above=top>vh-bottom;
   const maxH=Math.max(0,Math.min(430,above?top-16:vh-bottom-8));
   p.style.width=width+"px";p.style.left=Math.max(8,Math.min(vw-width-8,right-width))+"px";
   p.style.maxHeight=maxH+"px";p.style.top=above?"auto":bottom+"px";p.style.bottom=above?(vh-top+6)+"px":"auto";
  }
 }
 function visible(n){if(!n||n.closest('[hidden],[aria-hidden="true"],[inert],[role="dialog"]'))return false;const rect=n.getBoundingClientRect(),c=win.getComputedStyle(n);return rect.width>=40&&rect.height>=12&&c.visibility!=="hidden"&&c.display!=="none";}
 function scan(){
  if(disposed||!config||!doc.body)return;
  if(win.location.pathname==="/compose/post"||doc.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"],[role="dialog"] [data-media-upload-dropzone] form,[role="dialog"] [contenteditable="true"][role="textbox"]')){if(host&&!host.hidden)host.hidden=true;return;}
  void syncActive();applyTimeline();
  const candidates=[...doc.querySelectorAll(INPUT)].filter(n=>visible(n)&&(n.matches('[data-testid="SearchBox_Search_Input"]')||n.closest('form[role="search"],[role="search"]')||/search|搜索|搜尋|検索/i.test((n.getAttribute("placeholder")||"")+" "+(n.getAttribute("aria-label")||""))));
  const input=candidates.find(n=>n.closest('[data-testid="sidebarColumn"]'))||candidates[0];
  if(!input){if(host)host.hidden=true;anchor=null;return;}
  const side=input.closest('[data-testid="sidebarColumn"]')||input.closest('main + aside')||null;
  const wrap=input.closest('form[role="search"],[role="search"],[data-testid="SearchBox_Search"]')||input.parentElement;
  const nextSlot=safeSlot(wrap,side),isWide=!!nextSlot,changed=wide!==isWide||slot!==nextSlot||anchor!==input||!host?.isConnected;
  anchor=input;sideAnchor=side;slot=nextSlot;
  if(!host){host=doc.createElement("div");host.setAttribute("data-xrh-search-assistant","v1");root=host.attachShadow({mode:"closed"});}
  host.hidden=false;
  if(changed){
   const modeChanged=wide!==isWide;wide=isWide;if(modeChanged)opened=false;host.dataset.xrhLayout=wide?"wide":"narrow";
   themeKey="";if(wide){host.style.cssText="margin:10px 0;min-width:0;";slot.after(host);}else{host.style.cssText="";doc.body.append(host);}
   resizeObserver?.disconnect();resizeObserver?.observe(input);if(side)resizeObserver?.observe(side);
   render();
  }
  setTheme();place();
 }

 function schedule(){if(disposed||timer!==null)return;timer=win.setTimeout(()=>{timer=null;try{scan();}catch{}},150);}
 // Ignore churn inside individual native posts when our anchor is intact;
 // the existing insights runtime owns all per-post observations.
 observer=new win.MutationObserver(records=>{
  if(!host?.isConnected||!anchor?.isConnected){schedule();return;}
  if(records.some(r=>{
   const n=r.target.nodeType===1?r.target:r.target.parentElement;
   if(!n||host.contains(n))return false;
   const nodes=r.type==="childList"?[...r.addedNodes,...r.removedNodes]:[];
   if(nodes.length&&nodes.every(x=>x===host))return false;
   if(n===anchor||n.contains(anchor)||anchor.contains(n))return true;
   if(n.closest('article,[data-testid="cellInnerDiv"]')&&!n.closest('[role="dialog"]'))return win.location.pathname==="/search";
   return true;
  }))schedule();
 });observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["href","hidden","aria-hidden","inert","data-testid","aria-label"]});
 if(typeof win.ResizeObserver==="function")resizeObserver=new win.ResizeObserver(schedule);
 themeObserver=new win.MutationObserver(()=>{if(host?.isConnected)setTheme();});for(const n of [doc.documentElement,doc.body])if(n)themeObserver.observe(n,{attributes:true,attributeFilter:["class","style","data-theme"]});
 const stopWatch=watchConfig(api,()=>void refresh());win.addEventListener("resize",schedule);const scroll=()=>{if(!wide&&host?.isConnected&&!host.hidden)schedule();};win.addEventListener("scroll",scroll,{passive:true,capture:true});win.addEventListener("popstate",schedule);win.navigation?.addEventListener("currententrychange",schedule);
 const escape=e=>{if(e.key==="Escape"&&editing){editing=null;error="";render();return;}if(e.key==="Escape"&&!wide&&opened){opened=false;render();}};const outside=e=>{if(!wide&&opened&&host&&!e.composedPath().includes(host)){opened=false;render();}};doc.addEventListener("keydown",escape);doc.addEventListener("pointerdown",outside,true);void refresh();
 return()=>{disposed=true;revision++;activeRev++;clearFacts();clearTimeline();observer.disconnect();themeObserver?.disconnect();resizeObserver?.disconnect();stopWatch();if(timer!==null)win.clearTimeout(timer);win.removeEventListener("resize",schedule);win.removeEventListener("scroll",scroll,true);win.removeEventListener("popstate",schedule);win.navigation?.removeEventListener("currententrychange",schedule);doc.removeEventListener("keydown",escape);doc.removeEventListener("pointerdown",outside,true);host?.remove();};
}
