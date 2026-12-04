import {PRESETS,LANGS,RELATIONS,DEFAULT_FILTERS,normalizeFilters,buildQuery,searchUrl} from "./core.js";
import {getConfig,updateConfig,watchConfig,startSearch,getActiveSearch} from "./preferences.js";
import {visibleViewerHandle} from "../insights/relationships.js";
import {subscribeInsightFacts} from "../insights/runtime.js";
import {summarize} from "./results.js";
const INPUT='input[data-testid="SearchBox_Search_Input"],input[role="combobox"][aria-autocomplete],input[type="search"]';
const STYLE=":host{display:block;box-sizing:border-box;font:13px/1.4 system-ui,sans-serif;color:inherit}*{box-sizing:border-box}button,input,select{font:inherit;color:inherit}button{cursor:pointer;background:transparent;border:1px solid var(--line);border-radius:8px;padding:7px;text-align:left}button:hover{background:var(--hover)}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}.panel{border:1px solid var(--line);background:var(--bg);border-radius:16px;padding:12px;display:grid;gap:10px}.row{display:flex;align-items:center;gap:6px}.spread{justify-content:space-between}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.sub{font-size:12px;color:var(--muted)}.item{min-width:0;overflow-wrap:anywhere}.primary{background:#1d9bf0;color:white;border-color:#1d9bf0;font-weight:600;text-align:center}.fields{display:grid;gap:8px}.fields label{display:grid;gap:3px}input:not([type=checkbox]),select{width:100%;min-width:0;border:1px solid var(--line);border-radius:6px;padding:6px;background:var(--bg)}.toggle{border:0;padding:4px}.popup{position:fixed;z-index:2147483000;max-height:70vh;overflow:auto;box-shadow:0 8px 24px #0003}.error{color:#d97706;overflow-wrap:anywhere}.preview{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.4 monospace}.list{display:grid;gap:5px}[hidden]{display:none!important}.list .item{flex:1}.small{padding:4px 6px;font-size:11px}";
const text=(doc,tag,value,cls)=>{const n=doc.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n;};
export function mountSearchAssistant({win,api}){
 const doc=win.document,zh=!/^en\b/i.test(doc.documentElement.lang||win.navigator.language||"zh"),t=(a,b)=>zh?a:b;
 let config=null,disposed=false,host=null,root=null,anchor=null,wide=false,opened=false,editing=null,timer=null,revision=0,error="",running=false,observer=null,refreshPending=false;
 let active=null,activeRoute="",activeRev=0,stopFacts=null,result=null,resultSignature="",navigating=false,expiryTimer=null,activeExpanded=null;
 function clearFacts(){stopFacts?.();stopFacts=null;active=null;activeExpanded=null;result=null;resultSignature="";if(expiryTimer!==null)win.clearTimeout(expiryTimer);expiryTimer=null;}
 function renderResults(){
  const box=root?.querySelector(".confirmed");if(!box)return;
  box.replaceChildren();
  if(!active){box.hidden=true;return;}box.hidden=false;
  box.append(text(doc,"strong",active.filters.relationship==="not-following"?t("已确认：尚未关注","Confirmed: not following"):t("已确认的关系匹配","Confirmed relationship matches")));
  if(!result){box.append(text(doc,"div",t("正在等待当前页面的可靠账号洞察…","Waiting for available account insights…"),"sub"));return;}
  box.append(text(doc,"div",t("已确认 "+result.matches.length+" · 待确认 "+result.unknown+" · 排除 "+result.excluded,"Confirmed "+result.matches.length+" · Unknown "+result.unknown+" · Excluded "+result.excluded),"sub"));
  box.append(text(doc,"div",t("仅列出当前已加载且证据明确的作者。原生结果保持不变。","Only loaded authors with confirmed evidence are listed. Native results are unchanged."),"sub"));
  for(const item of result.matches.slice(0,20)){
   const b=button("@"+item.handle,()=>{
    const current=result?.matches.find(x=>x.handle===item.handle);
    if(!active||Date.now()>=active.expiresAt||activeRoute!==win.location.href+"|"+visibleViewerHandle(doc)||!current?.surface.isConnected)return;
    const id=globalThis.ZaneReplyCopilotContent?.postExtractor?.postIdentity(current.surface);
    if(id?.statusId===current.id)current.surface.scrollIntoView({block:"center"});
   },"small");b.dataset.xrhResult=item.handle;box.append(b);
  }
  if(result.matches.length>20)box.append(text(doc,"div",t("仅展示前20位已确认作者","Showing first 20 confirmed authors"),"sub"));
 }
 async function syncActive(){
  const owner=visibleViewerHandle(doc),href=win.location.href,key=href+"|"+(owner||"");
  if(key===activeRoute)return;activeRoute=key;const rev=++activeRev;clearFacts();renderResults();
  if(!owner)return;
  try{const a=await getActiveSearch(api,owner);if(disposed||rev!==activeRev||!a||a.owner!==visibleViewerHandle(doc)||href!==win.location.href||!Number.isFinite(a.expiresAt)||Date.now()>=a.expiresAt)return;active=a;opened=true;activeExpanded=true;
   expiryTimer=win.setTimeout(()=>{clearFacts();render();},Math.max(0,a.expiresAt-Date.now()));
   render();
   stopFacts=subscribeInsightFacts(win,packet=>{
    if(!active||Date.now()>=active.expiresAt||!packet||packet.owner!==active.owner||packet.href!==win.location.href||visibleViewerHandle(doc)!==active.owner){result=null;resultSignature="";renderResults();return;}
    result=summarize(packet.rows,active.filters,active.owner,win);
    const signature=JSON.stringify([result.matches.map(x=>[x.handle,x.id]),result.unknown,result.excluded]);
    if(signature!==resultSignature){resultSignature=signature;renderResults();}
   });renderResults();
  }catch{}
 }
 function button(label,action,cls){const n=text(doc,"button",label,cls);n.type="button";n.addEventListener("click",e=>{if(e.isTrusted)action();});return n;}
 function row(cls="row"){return text(doc,"div",undefined,cls);}
 function setTheme(){if(!host)return;const bg=win.getComputedStyle(doc.body).backgroundColor||"";const m=bg.match(/\d+/g),dark=m&&(+m[0]+ +m[1]+ +m[2])<380;host.style.color=dark?"#e7e9ea":"#0f1419";host.style.setProperty("--bg",dark?(bg==="rgba(0, 0, 0, 0)"?"#15202b":bg):"#fff");host.style.setProperty("--line",dark?"#536471":"#e1e8ed");host.style.setProperty("--muted",dark?"#a5b3c0":"#536471");host.style.setProperty("--hover",dark?"#273340":"#f1f5f9");}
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
  let ok=false;
  try{const c=await updateConfig(api,action);if(!disposed&&r===revision){config=c;error="";ok=true;}}
  catch{if(!disposed)error=t("保存失败，请重试","Save failed; retry");}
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
   win.location.assign(url);
  }catch{error=t("搜索条件无效或账号身份未知","Invalid search or unknown viewer");render();}
  finally{navigating=false;}
 }
 function edit(p){editing={id:p?.id||null,name:p?.name||"",filters:normalizeFilters(p?.filters||{...DEFAULT_FILTERS,blue:config.blue,language:config.language})};render();}
 function select(label,key,opts,parent){const l=text(doc,"label",label),s=doc.createElement("select");for(const [v,n] of opts){const o=text(doc,"option",n);o.value=String(v);s.append(o);}s.value=String(editing.filters[key]);s.addEventListener("change",()=>{editing.filters[key]=typeof editing.filters[key]==="number"?Number(s.value):s.value;preview();});l.append(s);parent.append(l);}
 function field(label,key,parent,type="text"){const l=text(doc,"label",label),n=doc.createElement("input");n.type=type;n.value=editing.filters[key];if(type==="number"){n.min="0";n.max="100000000";n.step="1";}n.addEventListener("input",()=>{editing.filters[key]=type==="number"?Number(n.value):n.value;preview();});l.append(n);parent.append(l);}
 function check(label,key,parent){const l=row(),n=doc.createElement("input");n.type="checkbox";n.checked=editing.filters[key];n.addEventListener("change",()=>{editing.filters[key]=n.checked;preview();});const w=text(doc,"label",label);w.prepend(n);l.append(w);parent.append(l);}
 function preview(){const p=root?.querySelector(".preview");if(p&&editing)p.textContent=buildQuery(editing.filters);}
 function render(){
  if(!root||disposed)return;setTheme();root.replaceChildren(text(doc,"style",STYLE));if(!config)return;
  if(!wide){const trigger=button(t("搜索助手","Search assistant"),()=>{opened=!opened;render();place();},"small");trigger.dataset.xrhAction="trigger";trigger.setAttribute("aria-expanded",String(opened));root.append(trigger);if(!opened)return;}
  const collapsed=active&&activeExpanded!==null?!activeExpanded:config.collapsed;
  const panel=text(doc,"section",undefined,wide?"panel":"panel popup");const title=row("row spread");
  const toggle=button(wide?(collapsed?"＋":"−"):"×",()=>{
   if(!wide){opened=false;render();return;}
   if(running)return;
   const before=activeExpanded,session=active;
   if(active)activeExpanded=collapsed;
   toggle.disabled=true;
   void change({kind:"prefs",collapsed:!collapsed}).then(ok=>{
    if(!ok&&!disposed&&active===session){activeExpanded=before;render();}
   });
  },"toggle");toggle.dataset.xrhAction="collapse";toggle.setAttribute("aria-label",wide?t(collapsed?"展开搜索助手":"折叠搜索助手",collapsed?"Expand search assistant":"Collapse search assistant"):t("关闭搜索助手","Close search assistant"));toggle.setAttribute("aria-expanded",String(wide?!collapsed:opened));
  title.append(text(doc,"strong",t("搜索助手","Search assistant")),toggle);panel.append(title);root.append(panel);
  if(wide&&collapsed)return;
  if(error)panel.append(text(doc,"div",error,"error"));
  const confirmed=text(doc,"div",undefined,"list confirmed");confirmed.dataset.xrhConfirmed="1";panel.append(confirmed);renderResults();
  if(editing){
   const f=text(doc,"div",undefined,"fields"),name=doc.createElement("input");name.placeholder=t("模块名称","Preset name");name.value=editing.name;name.maxLength=48;name.addEventListener("input",()=>{editing.name=name.value;});f.append(name);
   field(t("关键词（逗号分隔，任一匹配）","Keywords (comma separated, any match)"),"keywords",f);
   select(t("语言","Language"),"language",LANGS.map(v=>[v,v==="all"?t("不限","Any"):v]),f);
   select(t("时间范围","Time range"),"hours",[0,1,3,6,12,24,72,168,720].map(v=>[v,v?v+" h":t("不限","Any")]),f);
   field(t("最低点赞","Minimum likes"),"minLikes",f,"number");field(t("最低回复","Minimum replies"),"minReplies",f,"number");field(t("指定作者","Author"),"author",f);
   check(t("蓝 V","Blue checks"),"blue",f);check(t("排除回复","Exclude replies"),"excludeReplies",f);check(t("排除转发","Exclude reposts"),"excludeReposts",f);
   select(t("排序","Sort"),"sort",[["latest",t("最新","Latest")],["top",t("热门","Top")]],f);
   select(t("关注关系","Relationship"),"relationship",RELATIONS.map((v,i)=>[v,[t("不限","Any"),t("我尚未关注","Not following"),t("关注我但我未关注","Follows me, not followed"),t("我已关注","Following"),t("互关","Mutual")][i]]),f);
   f.append(text(doc,"div",buildQuery(editing.filters),"preview"));
   f.append(button(t("复制搜索语句","Copy query"),()=>{const q=buildQuery(editing.filters);if(!q)return;void win.navigator.clipboard.writeText(q).then(()=>{error=t("已复制搜索语句","Query copied");render();},()=>{error=t("复制失败，可手动选择语句","Copy failed; select the query manually");render();});},"small"));
   f.append(button(t("搜索","Search"),()=>navigate(editing.filters),"primary"));
   f.append(button(t("保存个人模块","Save preset"),()=>{const e=editing;if(!e.name.trim()){error=t("请输入模块名称","Enter a name");render();return;}editing=null;void change({kind:"save",item:{id:e.id||win.crypto.randomUUID(),name:e.name,filters:e.filters}});}));
   f.append(button(t("取消","Cancel"),()=>{editing=null;error="";render();}));panel.append(f);place();return;
  }
  const opts=row("row spread"),blue=doc.createElement("input");blue.type="checkbox";blue.checked=config.blue;blue.addEventListener("change",()=>void change({kind:"prefs",blue:blue.checked}));const bl=text(doc,"label",t("蓝 V 优先","Blue checks"));bl.prepend(blue);const lang=doc.createElement("select");for(const v of LANGS){const o=text(doc,"option",v==="all"?t("不限","Any"):v);o.value=v;lang.append(o);}lang.value=config.language;lang.addEventListener("change",()=>void change({kind:"prefs",language:lang.value}));opts.append(bl,lang);panel.append(opts);
  const cards=row("grid");for(const p of PRESETS){
   const f={...p.filters,blue:p.id==="new-blue"?true:config.blue,language:config.language};
   const b=button(zh?p.zh:p.en,()=>p.id==="same-topic"?edit({name:zh?p.zh:p.en,filters:f}):navigate(f),"item");b.dataset.xrhPreset=p.id;
   if(p.id==="new-blue"){b.append(text(doc,"div",t("仅确认尚未关注","Confirmed not following"),"sub"));}
   const tile=row("list");tile.append(b);const customize=button(t("调整条件","Customize"),()=>edit({name:zh?p.zh:p.en,filters:f}),"small");customize.dataset.xrhCustomize=p.id;tile.append(customize);cards.append(tile);
  }panel.append(cards);
  const h=row("row spread");h.append(text(doc,"strong",t("我的搜索","My searches")),button(t("＋ 新建","+ New"),()=>edit(),"small"));panel.append(h);
  const list=row("list");for(const p of config.saved){const r=row();r.append(button(p.name,()=>navigate(p.filters),"item"),button(t("编辑","Edit"),()=>edit(p),"small"),button("↑",()=>void change({kind:"move",id:p.id,direction:-1}),"small"),button("↓",()=>void change({kind:"move",id:p.id,direction:1}),"small"),button("×",()=>{if(win.confirm(t("删除此模块？","Delete this preset?")))void change({kind:"delete",id:p.id});},"small"));list.append(r);}panel.append(list);panel.append(button(t("自定义搜索","Custom search"),()=>edit()));place();
 }
 function place(){
  if(wide||!host||!anchor?.isConnected)return;
  const r=anchor.getBoundingClientRect(),w=Math.max(0,Math.min(350,win.innerWidth-16));host.style.position="fixed";host.style.zIndex="2147483000";const triggerWidth=host.getBoundingClientRect().width||100;const fitsRight=r.right+4+triggerWidth<=win.innerWidth-8;host.style.left=Math.max(8,Math.min(win.innerWidth-triggerWidth-8,fitsRight?r.right+4:r.right-triggerWidth))+"px";host.style.top=Math.max(4,fitsRight?r.top:r.bottom+4)+"px";host.style.visibility=r.bottom<0||r.top>win.innerHeight?"hidden":"visible";
  const p=root?.querySelector(".popup");if(p){p.style.width=w+"px";p.style.left=Math.max(8,Math.min(win.innerWidth-w-8,r.right-w))+"px";const top=Math.max(8,Math.min(win.innerHeight-100,r.bottom+(fitsRight?8:40)));p.style.top=top+"px";p.style.maxHeight=Math.max(80,Math.min(win.innerHeight*.7,win.innerHeight-top-8))+"px";}
 }
 function visible(n){if(!n||n.closest('[hidden],[aria-hidden="true"],[inert],[role="dialog"]'))return false;const rect=n.getBoundingClientRect();return rect.width>0&&rect.height>0;}
 function scan(){
  if(disposed||!config||!doc.body)return;
  // Avoid new DOM/layout work during reply composition.
  if(win.location.pathname==="/compose/post"||doc.querySelector('[role="dialog"] [data-testid="tweetTextarea_0"],[role="dialog"] [data-media-upload-dropzone] form,[role="dialog"] [contenteditable="true"][role="textbox"]')){if(host&&!host.hidden)host.hidden=true;return;}
  if(host?.hidden)host.hidden=false;
  void syncActive();
  const side=doc.querySelector('[data-testid="sidebarColumn"]');
  const inputs=[...doc.querySelectorAll(INPUT)].filter(visible);
  const input=inputs.find(n=>side?.contains(n))||inputs[0];
  if(!input){host?.remove();host=root=anchor=null;return;}
  const wrap=input.closest('[role="search"],[data-testid="SearchBox_Search"]')||input.parentElement;
  const isWide=!!(side&&side.contains(wrap)&&side.getBoundingClientRect().width>=290&&wrap!==side);
  if(input!==anchor||wide!==isWide||!host?.isConnected){
   host?.remove();anchor=input;wide=isWide;opened=!!active;host=doc.createElement("div");host.setAttribute("data-xrh-search-assistant","v1");host.dataset.xrhLayout=wide?"wide":"narrow";root=host.attachShadow({mode:"closed"});
   if(wide){host.style.margin="10px 0";wrap.after(host);}else doc.body.append(host);
   render();
  }else place();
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
   if(n.closest('article,[data-testid="cellInnerDiv"]')&&!n.closest('[role="dialog"]'))return false;
   return true;
  }))schedule();
 });observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["href","hidden","aria-hidden","inert","data-testid"]});
 const stopWatch=watchConfig(api,()=>void refresh());win.addEventListener("resize",schedule);const scroll=()=>{if(!wide&&host?.isConnected&&!host.hidden)schedule();};win.addEventListener("scroll",scroll,{passive:true,capture:true});win.addEventListener("popstate",schedule);win.navigation?.addEventListener("currententrychange",schedule);
 const escape=e=>{if(e.key==="Escape"&&!wide&&opened){opened=false;render();}};const outside=e=>{if(!wide&&opened&&host&&!e.composedPath().includes(host)){opened=false;render();}};doc.addEventListener("keydown",escape);doc.addEventListener("pointerdown",outside,true);void refresh();
 return()=>{disposed=true;revision++;activeRev++;clearFacts();observer.disconnect();stopWatch();if(timer!==null)win.clearTimeout(timer);win.removeEventListener("resize",schedule);win.removeEventListener("scroll",scroll,true);win.removeEventListener("popstate",schedule);win.navigation?.removeEventListener("currententrychange",schedule);doc.removeEventListener("keydown",escape);doc.removeEventListener("pointerdown",outside,true);host?.remove();};
}
