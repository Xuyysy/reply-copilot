import {createRelationshipPreference} from "./preference.js";
export function mountRelationshipSetting({doc,chromeApi,notify=()=>{}}){
 const anchor=doc.getElementById("save-behavior");if(!anchor||doc.getElementById("show-relationship-badges"))return ()=>{};
 const row=doc.createElement("label");row.className="toggle-row";const text=doc.createElement("span"),heading=doc.createElement("strong"),note=doc.createElement("small");
 heading.textContent="显示全站双向关注关系";note.textContent="默认开启，即时保存。仅依据 X 当前页面的原生关系证据；未知不等于未关注。";text.append(heading,note);
 const input=doc.createElement("input");input.type="checkbox";input.id="show-relationship-badges";input.checked=true;input.disabled=true;row.append(text,input);anchor.before(row);
 const pref=createRelationshipPreference(chromeApi);let alive=true,saving=false,current=true;
 const off=pref.subscribe(value=>{if(alive){current=value;input.checked=value;input.disabled=saving;}});
 const change=async()=>{if(!alive||saving)return;saving=true;input.disabled=true;try{await pref.write(input.checked);current=await pref.read();if(alive){input.checked=current;notify("关注关系显示设置已保存。");}}catch{if(alive){input.checked=current;notify("设置保存失败，请重试。",true);}}finally{saving=false;if(alive)input.disabled=false;}};
 input.addEventListener("change",change);
 return ()=>{alive=false;off();input.removeEventListener("change",change);row.remove();};
}
