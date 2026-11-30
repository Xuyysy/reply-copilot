import {createDiscoverySearchDiagnostic} from "./search-diagnostic.js";
if(document.body.dataset.role==="entry"){
 chrome.devtools.panels.create("新人流验收","","staging/discovery/diagnostic-panel.html",panel=>{
  let view=null;panel.onShown.addListener(w=>{view=w;});panel.onHidden.addListener(()=>{view?.stopDiscoveryDiagnostic?.();view=null;});
 });
}else if(document.body.dataset.role==="panel"){
 const $=id=>document.getElementById(id);
 const controls=()=>{const active=probe.active;$("start").disabled=active||!$("authorized").checked;$("stop").disabled=!active;for(const id of ["query","pages","authorized"])$(id).disabled=active;};
 const probe=createDiscoverySearchDiagnostic({network:chrome.devtools.network,notify:r=>{$("status").textContent=({waiting:"等待匹配的 Latest 网页请求",progress:"首屏已分析，请手动向下滚动",complete:"采样结束（不等于真实验收）",rejected:"响应不受支持或访问失败",stopped:"已停止"})[r.phase];$("report").textContent=JSON.stringify(r,null,2);controls();}});
 $("authorized").onchange=controls;
 $("start").onclick=()=>{try{probe.start({query:$("query").value,maxPages:Number($("pages").value),authorized:$("authorized").checked});}catch{$("status").textContent="无法启动，请检查授权和关键词。";controls();}};
 window.stopDiscoveryDiagnostic=()=>probe.stop();$("stop").onclick=window.stopDiscoveryDiagnostic;window.addEventListener("pagehide",window.stopDiscoveryDiagnostic,{once:true});controls();
}
