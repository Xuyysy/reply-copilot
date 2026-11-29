import {createDiscoveryPreference,createDiscoveryLanguagePreference} from "./preference.js";
// Staging only: preference preview, not a live provider.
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
 card.append(title,label,languageLabel,languageStatus,status);dashboard.prepend(card);
 const pref=createDiscoveryPreference(chromeApi);let alive=true,current=false,saving=false;
 const update=value=>{if(!alive)return;current=value;input.checked=value;input.disabled=saving;status.textContent=value?"已保存开启偏好；真实数据源尚未验收，时间线暂不启用。":"已关闭；不会启动新人时间线。";};
 const unsubscribe=pref.subscribe(update);
 const change=async()=>{if(saving||!alive)return;saving=true;input.disabled=true;const requested=input.checked;try{await pref.write(requested);if(alive)update(await pref.read());}catch{if(alive){input.checked=current;status.textContent="设置保存失败，请重试。";}}finally{saving=false;if(alive)input.disabled=false;}};
 input.addEventListener("change",change);
 const languagePref=createDiscoveryLanguagePreference(chromeApi);let currentLanguage="all",savingLanguage=false;
 const updateLanguage=value=>{if(!alive)return;currentLanguage=value;languageSelect.value=value;languageSelect.disabled=savingLanguage;};
 const unsubscribeLanguage=languagePref.subscribe(updateLanguage);
 const changeLanguage=async()=>{if(savingLanguage||!alive)return;savingLanguage=true;languageSelect.disabled=true;const requested=languageSelect.value;
  try{await languagePref.write(requested);if(alive){updateLanguage(await languagePref.read());languageStatus.textContent="语言设置已保存；仅影响发现新人。";}}
  catch{if(alive){languageSelect.value=currentLanguage;languageStatus.textContent="语言设置保存失败，请重试。";}}
  finally{savingLanguage=false;if(alive)languageSelect.disabled=false;}
 };
 languageSelect.addEventListener("change",changeLanguage);
 return ()=>{alive=false;unsubscribe();unsubscribeLanguage();input.removeEventListener("change",change);languageSelect.removeEventListener("change",changeLanguage);card.remove()};
}
