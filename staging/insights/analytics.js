import {HISTORY_REVISION,SESSION_KEY,HISTORY_CLEAR,HISTORY_READ,FIELDS,observationStats} from "./history.js";
const $=id=>document.getElementById(id),root=$("content"),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const labels={views:"公开浏览",likes:"点赞",replies:"回复",reposts:"转发",bookmarks:"收藏",quotes:"引用",followers:"粉丝"};
const fmt=n=>n==null?"未知":(n.approx?"≈":"")+n.value.toLocaleString("zh-CN");
const numeric=n=>n==null?"—":n.toFixed(2);
let ctx=null,rows=[],current=null,comparison=null,preview=null,requestSeq=0,mode="single",days=30,sort="views";
const last=r=>r.points.at(-1);
const card=title=>{const n=el("section",null,"card");n.append(el("h2",title));root.append(n);return n;};
function tiles(items){const n=el("section",null,"tiles");for(const [k,v] of items){if(v==null)continue;const t=el("div",null,"tile");t.append(el("small",k),el("div",v,"value"));n.append(t);}if(n.children.length)root.append(n);}
function bar(parent,label,value,max,display){const line=el("div",null,"line");line.append(el("span",label),el("strong",display));parent.append(line);if(value==null)return;const track=el("div",null,"track"),fill=el("div",null,"fill");fill.style.width=(max>0?100*value/max:0)+"%";track.append(fill);parent.append(track);}
function curve(parent,points){
 const data=points.filter(p=>p.views).sort((a,b)=>a.at-b.at);if(data.length<2){parent.append(el("p","至少需要两次不同时间的真实观测，暂无增长曲线。","muted"));return;}
 const first=data[0].at,end=data.at(-1).at,max=Math.max(1,...data.map(p=>p.views.value)),ns="http://www.w3.org/2000/svg";
 const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 600 200");svg.setAttribute("role","img");svg.setAttribute("aria-label","真实观察浏览量曲线");
 const pointsXY=data.map(p=>[20+560*(p.at-first)/Math.max(1,end-first),180-160*p.views.value/max]);
 const path=document.createElementNS(ns,"polyline");path.setAttribute("points",pointsXY.map(p=>p.join(",")).join(" "));path.setAttribute("fill","none");path.setAttribute("stroke","currentColor");path.setAttribute("stroke-width","2");svg.append(path);
 for(let i=0;i<data.length;i++){const c=document.createElementNS(ns,"circle");c.setAttribute("cx",pointsXY[i][0]);c.setAttribute("cy",pointsXY[i][1]);c.setAttribute("r","3");c.setAttribute("fill","currentColor");const title=document.createElementNS(ns,"title");title.textContent=new Date(data[i].at).toLocaleString()+" · "+fmt(data[i].views);c.append(title);svg.append(c);}parent.append(svg);
 parent.append(el("p",new Date(first).toLocaleString()+" — "+new Date(end).toLocaleString()+" · "+data.length+" 个观测点","muted"));
}
function single(){
 const r=current,stored=last(r),p=preview&&preview.at>=stored.at?preview:stored,s=observationStats(r.points),c=comparison,counts=["likes","replies","reposts","bookmarks"],known=counts.filter(k=>p[k]);const rate=p.views?.value>0&&known.length?known.reduce((sum,k)=>sum+p[k].value,0)/p.views.value*100:null;
 tiles([["公开浏览量",p.views?fmt(p.views):null],[known.length===4?"可见互动率":"已知互动率 "+known.length+"/4项",rate==null?null:(p.views.approx||known.some(k=>p[k].approx)?"≈":"")+numeric(rate)+"%"],["传播倍数",p.views&&p.followers?.value>0?(p.views.approx||p.followers.approx?"≈":"")+numeric(p.views.value/p.followers.value)+"×":null],["近期流速",s.recent==null?null:numeric(s.recent)+"/m"],["峰值观察流速",s.peak==null?null:numeric(s.peak)+"/m"],["同龄本人帖排名",c?c.rank+" / "+c.total:null]]);
 if(r.points.filter(p=>p.views).length>=2){const trend=card("真实浏览增长曲线");curve(trend,r.points);if(s.recent!=null)trend.append(el("p","最近 "+numeric(s.minutes)+" 分钟增加 "+s.delta+" 浏览"+(s.acceleration==null?"":"；速度变化率 "+numeric(s.acceleration)+"/m²"),"muted"));}
 const keys=[...counts,"quotes"].filter(k=>p[k]);if(keys.length){const interactions=card("互动构成与每千浏览效率"),max=Math.max(0,...keys.map(k=>p[k].value));for(const k of keys)bar(interactions,labels[k],p[k].value,max,fmt(p[k])+(p.views?.value>0?" · "+(p[k].approx||p.views.approx?"≈":"")+numeric(p[k].value/p.views.value*1000)+"/千浏览":""));}
 if(c&&stored.views){const compare=card("同龄历史比较（本人主页已观察帖）"),max=Math.max(c.median,stored.views.value);bar(compare,"历史中位数",c.median,max,String(c.median));bar(compare,"当前已记录快照",stored.views.value,max,fmt(stored.views));compare.append(el("p","样本 "+c.samples+" 条其他帖子；类型未统一确认，不等于原创全量排名。","muted"));}
 if(!root.children.length)root.append(el("p","暂无可显示的公开指标，正常浏览后会按实际数据更新。","muted"));
 if(preview&&p===preview)root.append(el("p","当前页面可见指标；历史曲线和排名仅使用实际保存的观测。","muted"));
 const link=el("a","返回 X 原帖");link.href="https://x.com/"+ctx.owner+"/status/"+ctx.id;link.target="_blank";link.rel="noopener noreferrer";root.append(link);
}
function account(){const now=Date.now(),list=rows.filter(r=>r.createdAt&&r.createdAt>=now-days*86400000);const v=list.map(r=>last(r).views).filter(Boolean);tiles([["观察帖子",String(list.length)],["已知累计浏览",v.length?(v.some(n=>n.approx)?"≈":"")+v.reduce((s,n)=>s+n.value,0).toLocaleString():null],["浏览数据覆盖",list.length?v.length+"/"+list.length:null]]);
 const c=card("本人主页已观察帖排行"),controls=el("div",null,"line");
 const select=(values,current,onchange)=>{const n=el("select");for(const [value,label] of values){const o=el("option",label);o.value=String(value);o.selected=String(value)===String(current);n.append(o);}n.onchange=()=>onchange(n.value);return n;};
 const columns=FIELDS.slice(0,-1).filter(k=>list.some(r=>last(r)[k]));if(!columns.includes(sort))sort=columns[0]??"views";
 controls.append(select([[7,"近7天"],[30,"近30天"],[90,"近90天"]],days,v=>{days=Number(v);render();}));if(columns.length)controls.append(select(columns.map(k=>[k,labels[k]]),sort,v=>{sort=v;render();}));c.append(controls);
 const scroll=el("div",null,"scroll"),table=el("table"),header=el("tr");for(const k of ["帖子","发帖日期",...columns.map(k=>labels[k])])header.append(el("th",k));const head=el("thead");head.append(header);table.append(head);const body=el("tbody");
 for(const r of [...list].sort((a,b)=>(last(b)[sort]?.value??-1)-(last(a)[sort]?.value??-1)).slice(0,100)){const row=el("tr"),td=el("td"),link=el("button","分析 "+r.id.slice(-6));link.onclick=()=>{void refresh(r.id,true);};td.append(link);row.append(td,el("td",new Date(r.createdAt).toLocaleDateString()));for(const k of columns)row.append(el("td",last(r)[k]?fmt(last(r)[k]):""));body.append(row);}table.append(body);scroll.append(table);c.append(scroll);c.append(el("p","按发布日期筛选；累计浏览是已观察帖最新值之和，并非区间新增浏览。未知数据不计入总量。","muted"));
}
function render(){root.replaceChildren();$("single").setAttribute("aria-pressed",String(mode==="single"));$("account-tab").setAttribute("aria-pressed",String(mode==="account"));if(!ctx||!current){root.append(el("p","请从自己的 X 主页点击「查看完整分析」进入。"));return;}if(mode==="single")single();else account();}
function reset(message){requestSeq++;ctx=null;current=null;comparison=null;preview=null;rows=[];$("account").textContent="";$("status").textContent=message;render();}
async function refresh(id,goSingle=false){
 if(!ctx)return;
 const seq=++requestSeq;
 try{
  const result=await chrome.runtime.sendMessage({type:HISTORY_READ,token:location.hash.slice(1),id});
  if(seq!==requestSeq)return;
  if(!result?.ok||!result.selected?.points?.length)throw Error("unavailable");
  current=result.selected;rows=result.rows;comparison=result.comparison;preview=result.preview?.point??null;
  ctx={...ctx,id};if(goSingle)mode="single";
  $("status").textContent=result.historyUnavailable?"本地历史暂不可用，当前指标仍可查看。":"本地已记录 "+rows.length+" 条本人主页帖子 · IndexedDB；不主动请求 X。";render();
 }catch{if(seq===requestSeq)$("status").textContent="本地历史读取失败或会话已过期，请从 X 重新打开。";}
}
async function load(){
 const key=location.hash.slice(1);if(!/^[a-f0-9-]{36}$/.test(key)){render();return;}
 const ses=(await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY]?.[key];
 if(!ses||ses.expires<Date.now()){reset("分析会话已过期或清除，请从 X 重新打开。");return;}
 ctx=ses;$("account").textContent="@"+ctx.owner+" · 本机可见数据";await refresh(ctx.id);
}
$("single").onclick=()=>{mode="single";render();};$("account-tab").onclick=()=>{mode="account";render();};
$("clear").onclick=async()=>{if(!confirm("清除本机所有账号的原创历史和临时分析会话？如记录开关仍开启，之后会重新积累。"))return;const r=await chrome.runtime.sendMessage({type:HISTORY_CLEAR});if(r?.ok){reset("本地历史已清除。");}else $("status").textContent="清除失败，请重试。";};
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==="local"&&Object.hasOwn(changes,HISTORY_REVISION)&&ctx)void refresh(ctx.id);
 if(area==="session"&&Object.hasOwn(changes,SESSION_KEY)){
  const token=location.hash.slice(1);if(!changes[SESSION_KEY].newValue?.[token])reset("分析会话已清除或过期。");
 }
});
void load().catch(()=>reset("本地数据读取失败，请从 X 主页重新进入。"));
