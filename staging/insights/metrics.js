// The timestamp in a canonical X Snowflake is local evidence, not a network lookup.
// Restrict fallback to modern-sized IDs and plausible non-future timestamps.
export function postIdTime(id,now=Date.now()){
 if(typeof id!=="string"||!/^\d{18,19}$/.test(id))return NaN;
 try{const n=BigInt(id);if(n>=1n<<63n)return NaN;
  const t=Number(n>>22n)+1288834974657;
  return t>=Date.UTC(2011,0,1)&&t<=now+60000?t:NaN;
 }catch{return NaN;}
}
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

const HISTORY_TTL=2*60*60*1000;
const exactCount=n=>valid(n)&&!n.approx;
function comparableAge(a,b){return a>=5&&b>=5&&a<=1440&&b<=1440&&a/b>=0.8&&a/b<=1.25;}
// Only observations already made in this tab, never an account-wide claim.
export function createObservedBaseline(){
 const rows=new Map();
 return {clear(){rows.clear();},observe(facts){
  const {id,author,views,createdAt,now}=facts,age=(now-createdAt)/60000;
  if(typeof id!=="string"||!/^\d{1,25}$/.test(id)||typeof author!=="string"||!Number.isFinite(now)||!Number.isFinite(createdAt)||!exactCount(views)||!comparableAge(age,age))return;
  for(const [k,v] of rows)if(now-v.at>HISTORY_TTL||now<v.at)rows.delete(k);
  rows.delete(id);rows.set(id,{id,author,views:views.value,age,at:now});
  while(rows.size>500)rows.delete(rows.keys().next().value);
 },compare(facts){
  const {id,author,views,createdAt,now}=facts,age=(now-createdAt)/60000;
  if(!author||!exactCount(views)||!Number.isFinite(now)||!Number.isFinite(createdAt)||!comparableAge(age,age))return {multiple:null,median:null,samples:0};
  const counts=[...rows.values()].filter(r=>r.id!==id&&r.author===author&&now-r.at>=0&&now-r.at<=HISTORY_TTL&&comparableAge(age,r.age)).map(r=>r.views).sort((a,b)=>a-b);
  const n=counts.length;if(n<5)return {multiple:null,median:null,samples:n};
  const m=Math.floor(n/2),median=n%2?counts[m]:(counts[m-1]+counts[m])/2;
  return {multiple:median>=100?views.value/median:null,median,samples:n};
 }};
}
export function deriveReplySignals(facts,metrics,baseline,followers){
 const age=(facts.now-facts.createdAt)/60000,v=valid(facts.views)?facts.views.value:null,r=valid(facts.replies)?facts.replies.value:null;
 const propagation=v!==null&&valid(followers)&&followers.value>0?v/followers.value:null;
 const rate=n=>v!==null&&v>=100&&valid(n)?{value:n.value/v,approx:Boolean(n.approx||facts.views.approx)}:null;
 const ageOK=Number.isFinite(age)&&age>=5&&age<=1440;
 const relative=ageOK&&exactCount(facts.views)&&v>=1000&&baseline?.samples>=5&&Number.isFinite(baseline.multiple)&&baseline.multiple>=3;
 // Rounded counts need a safety margin. These are heuristic signals, not an algorithm score.
 const lowerV=v===null?null:v*(facts.views.approx?.9:1),upperR=r===null?null:r*(facts.replies.approx?1.1:1);
 const lowerP=propagation===null?null:propagation*(facts.views.approx?.9:1)/(followers?.approx?1.1:1);
 const lowerPace=metrics.pace===null?null:metrics.pace*(facts.views?.approx?.9:1);
 const earlyAge=Number.isFinite(age)&&age>=1&&age<=1440;
 const breakout=earlyAge&&lowerV!==null&&lowerV>=500&&valid(followers)&&followers.value>=50&&lowerP>=1&&lowerPace>=5;
 const highReach=earlyAge&&lowerV!==null&&lowerV>=10000&&lowerPace>=25;
 const hot=Boolean(relative||breakout||highReach),hotKind=relative?"relative":breakout?"breakout":highReach?"reach":null;
 const lowCompetition=upperR!==null&&upperR<=150&&lowerV!==null&&(upperR===0||lowerV/upperR>=20);
 const moving=metrics.recent!==null?metrics.recent>=3:lowerPace!==null&&lowerPace>=3;
 const priority=Boolean(Number.isFinite(age)&&age>=1&&age<=360&&lowerV!==null&&lowerV>=100&&lowCompetition&&moving);
 return {hot,hotKind,priority,propagation,propagationApprox:Boolean(facts.views?.approx||followers?.approx),bookmarkRate:rate(facts.bookmarks),repostRate:rate(facts.reposts),replyRate:rate(facts.replies)};
}
