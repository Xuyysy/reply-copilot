import {buildNativeDiscoveryLinks} from "./native-search.js";
import {createDiscoveryPreference,createDiscoveryLanguagePreference,createDiscoveryTopicsPreference,parseDiscoveryTopics} from "./preference.js";
// Staging-only independent discovery pilot; native search remains manual fallback.
export function mountDiscoveryToggle({document:doc=globalThis.document,chromeApi=globalThis.chrome}={}){
 const dashboard=doc.getElementById("dashboard");if(!dashboard||doc.getElementById("discovery-preference"))return ()=>{};
 const card=doc.createElement("section");card.id="discovery-preference";card.className="dashboard-card quick-settings";
 const title=doc.createElement("h2");title.textContent="发现新人";
 const label=doc.createElement("label");label.className="setting-row";label.textContent="启用蓝 V 新人时间线";
 const input=doc.createElement("input");input.type="checkbox";input.setAttribute("role","switch");input.disabled=true;label.append(input);
 const status=doc.createElement("p");status.className="muted-note";status.setAttribute("role","status");status.textContent="正在读取本机设置…";
 const languageLabel=doc.createElement("label");languageLabel.className="setting-row";languageLabel.textContent="帖子语言";
 const languageSelect=doc.createElement("select");languageSelect.setAttribute("aria-label","帖子语言");languageSelect.disabled=true;
 for(const [value,name] of [["all","不限"],["zh","仅中文"],["en","仅英文"]]){const option=doc.createElement("option");option.value=value;option.textContent=name;languageSelect.append(option);}
 languageLabel.append(languageSelect);
 const languageStatus=doc.createElement("p");languageStatus.className="muted-note";languageStatus.setAttribute("role","status");languageStatus.textContent="语言设置仅影响发现新人，不影响 AI 回复语言。";
 const advanced=doc.createElement("details");const summary=doc.createElement("summary");summary.textContent="高级筛选 · 不限主题";advanced.append(summary);
 const topicsLabel=doc.createElement("label");topicsLabel.textContent="感兴趣的关键词（可选）";
 const topicsInput=doc.createElement("textarea");topicsInput.setAttribute("aria-label","新人流关键词");topicsInput.rows=3;topicsInput.maxLength=1500;topicsInput.placeholder="例如：AI, Agent（留空不限主题）";topicsInput.disabled=true;topicsLabel.append(topicsInput);
 const topicsSave=doc.createElement("button");topicsSave.type="button";topicsSave.textContent="保存关键词";topicsSave.disabled=true;
 const topicsStatus=doc.createElement("p");topicsStatus.className="muted-note";topicsStatus.setAttribute("role","status");topicsStatus.textContent="留空即不限主题。想筛选特定领域时再填写，逗号分隔关键词，每行一组。";
 advanced.append(topicsLabel,topicsSave,topicsStatus);
 const native=doc.createElement("div");native.hidden=true;native.setAttribute("aria-label","X 原生搜索辅助入口");
 const entryStatus=doc.createElement("p");entryStatus.className="muted-note";entryStatus.setAttribute("role","status");entryStatus.textContent="首页入口状态尚未检查。";
 const checkEntry=doc.createElement("button");checkEntry.type="button";checkEntry.textContent="检查首页入口";
 card.append(title,label,languageLabel,languageStatus,advanced,status,checkEntry,entryStatus,native);dashboard.prepend(card);
 const pref=createDiscoveryPreference(chromeApi);let alive=true,current=false,saving=false,searchLanguage=null,searchTopics=null;
 let checkRevision=0;
 async function checkHome(){
  const revision=++checkRevision;entryStatus.textContent="正在检查当前标签页…";
  const messages={ready:"首页入口已挂载。",native_search:"原生搜索增强已挂载。",waiting_home:"未识别到可用的 X 首页布局，请打开 X 首页。",waiting_settings:"正在读取发现新人设置。",disabled:"当前页面发现新人已关闭。",initializing:"入口正在初始化，请稍后检查。",initialization_failed:"入口初始化失败，请重新加载插件并刷新 X 首页。",inactive:"当前页面已离开。"};
  let result;try{const [tab]=await chromeApi.tabs.query({active:true,currentWindow:true});if(Number.isInteger(tab?.id))result=await chromeApi.tabs.sendMessage(tab.id,{type:"XRH_DISCOVERY_ENTRY_STATUS_V1"});}catch{}
  if(alive&&revision===checkRevision)entryStatus.textContent=Object.hasOwn(messages,result?.status)?messages[result.status]:"无法确认入口状态，请打开 X 首页并刷新后检查。";
 }
 checkEntry.addEventListener("click",checkHome);
 function updateNative(){
  native.replaceChildren();native.hidden=true;
  if(!alive||!current||searchLanguage===null||searchTopics===null)return;
  let entries;try{entries=buildNativeDiscoveryLinks(searchTopics,searchLanguage);}catch{return;}
  const note=doc.createElement("p");note.className="muted-note";note.textContent="直接打开 X 最新搜索；搜索候选不保证全部为未关注蓝 V。优先模式与兼容模式均由 X 加载。";native.append(note);
  for(const entry of entries){const a=doc.createElement("a");a.href=entry.url;a.textContent=entry.label;a.target="_blank";a.rel="noopener noreferrer";a.style.display="block";native.append(a);}
  native.hidden=false;
 }
 const update=value=>{if(!alive)return;current=value;input.checked=value;input.disabled=saving;status.textContent=value?"已开启。打开 X 首页的「发现新人」选择原生搜索策略；仅增强当前页面结果。":"已关闭；不会启动新人时间线。";updateNative();if(value)void checkHome();else{checkRevision++;entryStatus.textContent="发现新人已关闭。";}};
 const unsubscribe=pref.subscribe(update);
 const change=async()=>{if(saving||!alive)return;saving=true;input.disabled=true;const requested=input.checked;try{await pref.write(requested);if(alive)update(await pref.read());}catch{if(alive){input.checked=current;status.textContent="设置保存失败，请重试。";}}finally{saving=false;if(alive)input.disabled=false;}};
 input.addEventListener("change",change);
 const languagePref=createDiscoveryLanguagePreference(chromeApi);let currentLanguage="all",savingLanguage=false;
 const updateLanguage=value=>{if(!alive)return;currentLanguage=value;languageSelect.value=value;languageSelect.disabled=savingLanguage;searchLanguage=value;updateNative();};
 const unsubscribeLanguage=languagePref.subscribe(updateLanguage);
 const changeLanguage=async()=>{if(savingLanguage||!alive)return;savingLanguage=true;languageSelect.disabled=true;const requested=languageSelect.value;
  try{await languagePref.write(requested);if(alive){updateLanguage(await languagePref.read());languageStatus.textContent="语言设置已保存；仅影响发现新人。";}}
  catch{if(alive){languageSelect.value=currentLanguage;languageStatus.textContent="语言设置保存失败，请重试。";}}
  finally{savingLanguage=false;if(alive)languageSelect.disabled=false;}
 };
 languageSelect.addEventListener("change",changeLanguage);
 const topicsPref=createDiscoveryTopicsPreference(chromeApi);let dirty=false,savingTopics=false;
 const updateTopics=value=>{if(!alive)return;summary.textContent=value.length?"高级筛选 · 已选 "+value.length+" 组主题":"高级筛选 · 不限主题";if(!dirty||savingTopics)topicsInput.value=value.map(g=>g.join(", ")).join("\n");topicsInput.disabled=savingTopics;topicsSave.disabled=savingTopics;searchTopics=value;updateNative();};
 const unsubscribeTopics=topicsPref.subscribe(updateTopics);
 const editTopics=()=>{dirty=true;};
 const saveTopics=async()=>{if(!alive||savingTopics)return;try{
  const value=parseDiscoveryTopics(topicsInput.value);savingTopics=true;topicsSave.disabled=true;topicsInput.disabled=true;
  await topicsPref.write(value);dirty=false;if(alive){updateTopics(await topicsPref.read());topicsStatus.textContent=value.length?"主题筛选已保存。":"已恢复不限主题。";}
 }catch{if(alive)topicsStatus.textContent="保存失败：每行 1–5 个有效关键词，最多 6 行。";}
 finally{savingTopics=false;if(alive){topicsInput.disabled=false;topicsSave.disabled=false;}}};
 topicsInput.addEventListener("input",editTopics);topicsSave.addEventListener("click",saveTopics);
 return ()=>{alive=false;checkRevision++;checkEntry.removeEventListener("click",checkHome);unsubscribe();unsubscribeLanguage();unsubscribeTopics();topicsInput.removeEventListener("input",editTopics);topicsSave.removeEventListener("click",saveTopics);input.removeEventListener("change",change);languageSelect.removeEventListener("change",changeLanguage);card.remove()};
}
