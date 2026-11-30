import {renderDiscovery} from "./view.js";
import {normalizeDiscoveryLanguage} from "./preference.js";
import {buildNativeSearchLinks,buildNativeDiscoveryLinks} from "./native-search.js";
// An injected native-home adapter owns route/layout evidence. Never guess a home
// root from arbitrary articles. No registration until live provider acceptance.
export function mountDiscoveryHome({document:doc,preference,languagePreference=null,topicsPreference=null,sourceReady=false,nativeSearchOnly=false,onStatus=()=>{},locateHome,subscribeNavigation,subscribeIdentity,createController,getPlan,render=renderDiscovery,clock=Date.now,timers={set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)}}){
 // Static readiness is supplied by the trusted extension composition root, not storage or page data.
 if(sourceReady!==true)return ()=>{};
 if(!doc||![locateHome,subscribeNavigation,subscribeIdentity,render,...(nativeSearchOnly?[]:[createController,getPlan])].every(f=>typeof f==="function")||typeof preference?.subscribe!=="function")throw Error("invalid_home_contract");
 let enabled=false,disposed=false,mount=null,offNavigation=null,offIdentity=null,languageReady=!languagePreference,topicsReady=!topicsPreference,topicsKey=null,topics=[],language="all";
 const hideClass="xrh-discovery-native-hidden-v1";
 const report=status=>{try{onStatus(status);}catch{}};
 function close(m){
  const run=m.run;m.run=null;
  if(run){
   if(run.timer!==null)timers.clear(run.timer);
   run.panel.remove();m.timeline.classList.remove(hideClass);
   try{Promise.resolve(run.controller?.setEnabled(false)).catch(()=>{});}catch{}
  }
  m.entry.setAttribute("aria-expanded","false");m.entry.removeAttribute("aria-controls");m.entry.style.borderBottomColor="transparent";
 }
 function detach(){
  const m=mount;mount=null;if(!m)return;
  close(m);m.entry.removeEventListener("click",m.open);
  m.tabs.removeEventListener("click",m.nativeClick,true);doc.removeEventListener("keydown",m.keydown,true);m.entry.remove();
 }
 function active(m,run){return !disposed&&enabled&&mount===m&&m.run===run&&m.tabs.isConnected&&m.timeline.isConnected&&run.panel.isConnected}
 function draw(m,run,state){
  if(!active(m,run))return;
  if(run.timer!==null){timers.clear(run.timer);run.timer=null;}
  const now=clock();run.state=state;render(run.content,state,{now,limit:run.visible,manualSearchLinks:run.manualSearchLinks,onClose:()=>{if(active(m,run)){close(m);m.entry.focus();}},onRefresh:()=>{if(!active(m,run)||state?.status==="loading")return;close(m);void open(m);},onMore:()=>{if(active(m,run)){run.visible+=15;draw(m,run,run.state);}}});
  if(state?.status==="ready"){
   const expiries=(state.posts??[]).map(p=>p?.eligibleUntil).filter(t=>Number.isSafeInteger(t)&&t>=now);
   if(expiries.length)run.timer=timers.set(()=>draw(m,run,state),Math.max(1,Math.min(...expiries)-now+1));
  }
 }
 async function open(m){
  if(!enabled||!languageReady||!topicsReady||disposed||mount!==m||!m.timeline.isConnected)return;
  if(m.run){close(m);return;}
  // Only own class and own nodes are touched; never overwrite native visibility attributes.
  if(m.timeline.classList.contains(hideClass))return;
  const panel=doc.createElement("section"),style=doc.createElement("style"),content=doc.createElement("div");
  panel.setAttribute("aria-label","发现新人");panel.className="xrh-discovery-panel-v1";
  const panelId="xrh-discovery-panel-v1";if(!doc.getElementById(panelId)){panel.id=panelId;m.entry.setAttribute("aria-controls",panelId);}
  panel.tabIndex=-1;
  style.textContent=".xrh-discovery-native-hidden-v1{display:none!important}.xrh-discovery-panel-v1{padding:12px;min-width:0;color:inherit}.xrh-discovery-panel-v1 section{padding:12px 0;border-bottom:1px solid currentColor}.xrh-discovery-panel-v1 p{overflow-wrap:anywhere}";
  panel.append(style,content);m.timeline.before(panel);m.timeline.classList.add(hideClass);
  m.entry.setAttribute("aria-expanded","true");m.entry.style.borderBottomColor="currentColor";
  const run={panel,content,controller:null,timer:null,state:null,visible:15,language:language==="all"?null:language,manualSearchLinks:buildNativeSearchLinks(topics,language)};m.run=run;
  if(nativeSearchOnly){
   const heading=doc.createElement("h2"),note=doc.createElement("p");heading.textContent="发现新人 · X 原生最新搜索";note.textContent="优先搜索未关注蓝 V；若结果少可手动切换兼容搜索或关键词探索。关注关系、认证类型和帖子类型无法确认时保留待确认标记。";content.append(heading,note);
   for(const item of buildNativeDiscoveryLinks(topics,language)){const a=doc.createElement("a");a.href=item.url;a.textContent=item.label;a.style.cssText="display:block;padding:10px 0";a.dataset.xrhDiscoverySearch="true";content.append(a);}
   const back=doc.createElement("button");back.type="button";back.textContent="返回原生时间线";back.addEventListener("click",()=>{close(m);m.entry.focus();});content.append(back);return;
  }
  draw(m,run,{status:"loading",posts:[]});
  try{
   const controller=await createController(state=>{if(state?.status!=="idle")draw(m,run,state);});
   if(!active(m,run)){try{await controller?.setEnabled?.(false);}catch{}return;}
   run.controller=controller;
   if(!run.controller||typeof run.controller.setEnabled!=="function"||typeof run.controller.refresh!=="function")throw Error("source_unavailable");
   await run.controller.setEnabled(true);
   if(!active(m,run))return;
   const plan=await getPlan({language:run.language});
   if(!Array.isArray(plan)||!plan.length){if(active(m,run))draw(m,run,{status:"blocked",posts:[],reason:"topics_required"});return;}
   if(!active(m,run))return;
   await run.controller.refresh(plan,{language:run.language});
  }catch(error){
   if(active(m,run))draw(m,run,{status:"blocked",posts:[],reason:error?.message==="storage_unavailable"?"storage_unavailable":"source_unavailable"});
  }
 }
 function sync(){
  if(disposed||!enabled)return;
  if(!languageReady||!topicsReady){report("waiting_settings");return;}
  let target=null;try{target=locateHome()}catch{}
  const tabs=target?.tabs,timeline=target?.timeline;
  if(!tabs?.isConnected||!timeline?.isConnected||tabs.ownerDocument!==doc||timeline.ownerDocument!==doc||tabs===timeline||timeline.contains(tabs)||tabs.contains(timeline)){detach();report("waiting_home");return;}
  if(mount?.tabs===tabs&&mount.timeline===timeline&&tabs.contains(mount.entry)&&(!mount.run||(mount.run.panel.parentElement===timeline.parentElement&&timeline.classList.contains(hideClass)))){if(mount.selection!==target.selection){close(mount);mount.selection=target.selection;}if(tabs.firstElementChild!==mount.entry)tabs.prepend(mount.entry);report("ready");return;}
  detach();
  const entry=doc.createElement("button");entry.type="button";entry.textContent="发现新人";entry.className="xrh-discovery-entry-v1";entry.setAttribute("aria-expanded","false");
  // Independent disclosure: do not spoof native ARIA tabs or mutate X selection.
  entry.style.cssText="font:inherit;color:inherit;background:transparent;border:0;border-bottom:2px solid transparent;padding:8px 12px;min-height:44px;min-width:max-content;flex:0 0 auto;white-space:nowrap;cursor:pointer;align-self:stretch;";
  const style=target.selection&&doc.defaultView?.getComputedStyle(target.selection);if(style){entry.style.fontSize=style.fontSize;entry.style.fontWeight=style.fontWeight;}
  const m={tabs,timeline,selection:target.selection,entry,run:null,open:null,nativeClick:null,keydown:null};
  m.open=()=>{void open(m)};
  m.nativeClick=e=>{if(!entry.contains(e.target))close(m);};
  m.keydown=e=>{if(e.key==="Escape"&&m.run&&(entry.contains(e.target)||m.run.panel.contains(e.target))){e.preventDefault();close(m);entry.focus();}};
  entry.addEventListener("click",m.open);tabs.addEventListener("click",m.nativeClick,true);doc.addEventListener("keydown",m.keydown,true);
  mount=m;tabs.prepend(entry);if(tabs.scrollWidth>tabs.clientWidth)tabs.scrollLeft=0;report("ready");
 }
 function disable(){
  enabled=false;detach();
  offNavigation?.();offIdentity?.();offNavigation=null;offIdentity=null;
 }
 const offTopics=topicsPreference?.subscribe(value=>{
  if(disposed)return;
  const key=JSON.stringify(value),changed=topicsKey!==null&&key!==topicsKey;topicsKey=key;topics=Array.isArray(value)?value:[];topicsReady=true;
  if(changed&&mount?.run){const m=mount;close(m);void open(m);}
  else sync();
 });
 const offLanguage=languagePreference?.subscribe(value=>{
  if(disposed)return;
  const next=normalizeDiscoveryLanguage(value),changed=next!==language;language=next;languageReady=true;
  if(changed&&mount?.run){const m=mount;close(m);void open(m);}
  else sync();
 });
 const offPreference=preference.subscribe(value=>{
  if(disposed)return;
  if(value!==true){disable();report("disabled");return;}
  if(enabled){sync();return;}
  enabled=true;
  try{
   offNavigation=subscribeNavigation(sync);
   offIdentity=subscribeIdentity(()=>{detach();sync();});
   sync();
  }catch{disable();report("initialization_failed");}
 });
 return ()=>{if(disposed)return;disposed=true;offPreference?.();offLanguage?.();offTopics?.();disable();};
}
