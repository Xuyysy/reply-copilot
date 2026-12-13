import {readSettings,writeSettings,RELATION_TOPICS,METRIC_TOPICS,validHelpTopic} from "./preferences.js";
import {RELATION_LEGEND,METRIC_LEGEND,badgeStyle} from "./presentation.js";
export function mountInsightSettings({doc,api,notify=()=>{}}){
 const anchor=doc.getElementById("save-behavior");if(!anchor||doc.getElementById("xrh-insights-settings"))return ()=>{};
 const section=doc.createElement("section");section.id="xrh-insights-settings";
 const heading=doc.createElement("h3");heading.textContent="账号与帖子洞察";const intro=doc.createElement("p");intro.className="muted";intro.textContent="每条帖子最多一个洞察标签；本人主页优先显示默认收起的原创透视卡片，可展开详细指标及图表，布局不足时保留紧凑标签。其他标签悬停查看详情，点击对应标记打开本页图例。开启功能时，仅在当前标签页读取 X 已显示及已加载的相关用户/帖子字段（包括正常网页响应的本地副本），不额外请求 X、不上传、不持久保存，关闭全部开关即停止。";section.append(heading,intro);
 const inputs={};let alive=true,busy=false,current=null;
 for(const [key,title,desc] of [["relationships","显示全站双向关注关系","缺少证据时显示未知；不自动访问账号。"],["accounts","显示账号基础洞察","粉丝数、关注数、粉关比、注册时间；仅使用当前 X 页面已加载资料。"],["posts","显示帖子流量洞察","平均流速、互动率、传播倍数、相对爆款及优先回复提示；本人主页增加原创透视（类型未知不进入原创基准），仅在当前标签页积累可比观察样本，数据不足不评分。"]]){
  const row=doc.createElement("label");row.className="toggle-row";const text=doc.createElement("span"),strong=doc.createElement("strong"),note=doc.createElement("small"),input=doc.createElement("input");strong.textContent=title;note.textContent=desc;text.append(strong,note);input.type="checkbox";input.id="xrh-insight-"+key;input.checked=true;input.disabled=true;inputs[key]=input;row.append(text,input);section.append(row);
  input.addEventListener("change",async()=>{if(!alive||busy||!current)return;busy=true;lock(true);try{current=await writeSettings(api,{...current,[key]:input.checked});notify("洞察设置已保存。");}catch{notify("洞察设置保存失败。",true);}finally{if(alive){render();lock(false);}busy=false;}});
 }
 const legend=doc.createElement("details");legend.id="xrh-insight-legend";legend.open=true;const summary=doc.createElement("summary");summary.textContent="标记与指标说明";summary.style.cssText="font-weight:650;cursor:pointer;margin:14px 0 8px;";legend.append(summary);
 for(const [heading,rows,topics] of [["关注关系",RELATION_LEGEND,RELATION_LEGEND.map(r=>RELATION_TOPICS[r[0]])],["账号与帖子数据",METRIC_LEGEND,METRIC_TOPICS]]){const h=doc.createElement("h4");h.textContent=heading;legend.append(h);for(const [index,[symbol,title,desc]] of rows.entries()){const line=doc.createElement("div"),badge=doc.createElement("span"),copy=doc.createElement("span");line.id="xrh-insight-help-"+topics[index];line.tabIndex=-1;line.style.cssText="display:flex;align-items:baseline;gap:8px;margin:6px 0;padding:4px;border-radius:6px;scroll-margin:24px;font-size:13px;line-height:1.5;";badge.style.cssText=badgeStyle(symbol);badge.textContent=symbol;copy.textContent=title+"："+desc;line.append(badge,copy);legend.append(line);}}section.append(legend);
 const lock=v=>Object.values(inputs).forEach(i=>i.disabled=v),render=()=>Object.keys(inputs).forEach(k=>inputs[k].checked=current[k]);
 anchor.before(section);
 const win=doc.defaultView;let highlighted=null;
 function locate(){const prefix="#xrh-insight-help-",hash=win?.location.hash??"";if(!hash.startsWith(prefix))return;const topic=hash.slice(prefix.length);if(!validHelpTopic(topic))return;doc.querySelector('button[data-panel="behavior"]')?.click();legend.open=true;if(highlighted){highlighted.style.outline="";highlighted.removeAttribute("data-help-highlight");}const target=topic==="overview"?legend:doc.getElementById("xrh-insight-help-"+topic);if(!target)return;highlighted=target;target.style.outline="2px solid #3b82f6";target.setAttribute("data-help-highlight","true");target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:"center",behavior:"instant"});}
 win?.addEventListener("hashchange",locate);locate();
 void readSettings(api).then(v=>{if(alive){current=v;render();lock(false);}},()=>notify("无法读取洞察设置。",true));
 return ()=>{alive=false;win?.removeEventListener("hashchange",locate);section.remove();};
}
