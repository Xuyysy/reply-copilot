// Derived, explainable metrics; never treat unavailable numbers as zero.
export function parseCount(raw){
 if(typeof raw!=="string")return null;
 const s=raw.normalize("NFKC").trim();
 // A Latin suffix must be a complete unit: 2 bookmarks is 2, not 2B.
 const matches=[...s.matchAll(/(?:\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*([kKmMbB](?![A-Za-z])|[万億亿]))?/g)];
 if(matches.length!==1||/[+\-−]\s*$/.test(s.slice(0,matches[0].index)))return null;
 const token=matches[0][0].trim(),unit=(matches[0][1]??"").toLowerCase(),n=Number(token.replace(/[kKmMbB万億亿\s,]/g,""));
 if(!Number.isFinite(n)||n<0||(!unit&&!Number.isInteger(n)))return null;
 const multiplier={k:1e3,m:1e6,b:1e9,万:1e4,億:1e8,亿:1e8}[unit]??1;
 const value=Math.round(n*multiplier);return Number.isSafeInteger(value)?{value,approx:Boolean(unit)}:null;
}
const valid=n=>n&&Number.isSafeInteger(n.value)&&n.value>=0;
export function derivePostMetrics({views,replies,likes,reposts,bookmarks,createdAt,now=Date.now(),previous=null}){
 const age=(now-createdAt)/60000;
 const v=valid(views)?views.value:null,r=valid(replies)?replies.value:null;
 const pace=v!==null&&Number.isFinite(age)&&age>=1&&age<=43200?v/age:null;
 const interactions=[replies,likes,reposts,bookmarks],rate=v!==null&&v>=100&&interactions.every(valid)?interactions.reduce((a,x)=>a+x.value,0)/v:null;
 const ratio=v!==null&&r!==null&&r>0?v/r:null;
 let recent=null;if(v!==null&&!views.approx&&previous&&Number.isSafeInteger(previous.views)&&now-previous.at>=120000&&now-previous.at<=1800000&&v-previous.views>=10)recent=(v-previous.views)/((now-previous.at)/60000);
 const opportunity=pace!==null&&age<=60&&v>=100&&pace>=50&&r!==null&&r<=15&&(r===0||ratio>=100);
 return {pace,rate,ratio,recent,opportunity,ratioApprox:Boolean(views?.approx||replies?.approx),approx:Boolean(views?.approx||interactions.some(x=>x?.approx))};
}
export function countLabel(n){if(!valid(n))return "";const v=n.value;const k=v>=1e6?(v/1e6).toFixed(1)+"M":v>=1e3?(v/1e3).toFixed(1)+"K":String(v);return (n.approx?"≈":"")+k.replace(/\.0(?=[KM])/,"");}
export function joinedLabel(raw,now=Date.now()){
 if(typeof raw!=="string")return null;const s=raw.normalize("NFKC").trim();
 let y,m;const en=s.match(/^Joined\s+([A-Za-z]+)\s+(\d{4})$/i),zh=s.match(/^(?:(?:加入于|加入於|注册于|註冊於)\s*)?(\d{4})年\s*(\d{1,2})月(?:加入|注册|に登録)?$/);
 if(en){const names=["january","february","march","april","may","june","july","august","september","october","november","december"];m=names.findIndex(x=>x===en[1].toLowerCase()||x.slice(0,3)===en[1].toLowerCase())+1;y=Number(en[2]);}else if(zh){y=Number(zh[1]);m=Number(zh[2]);}
 if(!(y>=2006&&m>=1&&m<=12))return null;const date=Date.UTC(y,m-1,1);if(date>now)return null;return {year:y,month:m};
}
