// Original implementation; no requests or page access.
export const ORIGINS = new Set(["https://x.com","https://twitter.com"]);
export const LANGS = ["all","zh","en","ja","ko","es","fr","de","pt","id"];
export const RELATIONS = ["all","not-following","incoming","following","mutual"];
export const DEFAULT_FILTERS=Object.freeze({keywords:"",language:"zh",blue:true,hours:24,minLikes:0,minReplies:0,excludeReplies:true,excludeReposts:true,sort:"latest",relationship:"all",author:"",creatorFocus:false});
const preset=(id,zh,en,filters)=>Object.freeze({id,zh,en,filters:Object.freeze({...DEFAULT_FILTERS,creatorFocus:true,...filters})});
export const PRESETS=Object.freeze([
 preset("new-blue","发现新蓝 V","Discover new blue checks",{relationship:"not-following"}),
 preset("hot-original","寻找热门原创","Popular originals",{minLikes:100,sort:"top"}),
 preset("early-hot","发现潜力热帖","Emerging posts",{hours:3,minLikes:10}),
 preset("active-blue","活跃蓝 V","Active blue checks",{hours:6}),
 preset("same-topic","同领域创作者","Same-topic creators",{hours:168}),
 preset("historic-hot","历史爆款","Past popular posts",{hours:720,minLikes:1000,sort:"top"})
]);
// Curated broad topics, not a guarantee of revenue or originality. Only
// add the implicit scope to supported languages and unqualified searches.
const creatorTopics={zh:["原创者收益","创作者","自媒体","涨粉","内容创作","个人IP","AI","编程","独立开发","创业","副业","商业"],en:["creator revenue","creator economy","content creation","audience growth","monetization","AI","coding","indie hacker","build in public","startup","side hustle","business"],ja:["クリエイター","収益化","情報発信","AI","プログラミング","個人開発","起業","副業"]};
const allowedHours=[0,1,3,6,12,24,72,168,720];
const integer=(v,d=0)=>Number.isSafeInteger(v)&&v>=0&&v<=100000000?v:d;
const clean=(v,n)=>typeof v==="string"?v.trim().slice(0,n):"";
const bool=(v,d)=>typeof v==="boolean"?v:d;
export function normalizeFilters(v={}){
 const f=v&&typeof v==="object"?v:{};
 const author=clean(f.author,16).replace(/^@/,"");
 return {keywords:clean(f.keywords,240),language:LANGS.includes(f.language)?f.language:"zh",blue:bool(f.blue,true),hours:allowedHours.includes(f.hours)?f.hours:24,minLikes:integer(f.minLikes),minReplies:integer(f.minReplies),excludeReplies:bool(f.excludeReplies,true),excludeReposts:bool(f.excludeReposts,true),sort:f.sort==="top"?"top":"latest",relationship:RELATIONS.includes(f.relationship)?f.relationship:"all",creatorFocus:bool(f.creatorFocus,false),author:/^[a-zA-Z0-9_]{1,15}$/.test(author)?author:""};
}
export function buildQuery(input){
 const f=normalizeFilters(input),p=[];
 // Keywords are literal comma-separated alternatives; raw operators are not inferred.
 const terms=f.keywords.split(/[,，\n]+/).map(x=>x.trim().replace(/["\\\u0000-\u001f]/g,"")).filter(Boolean).slice(0,12).map(x=>'"'+x+'"');
 if(terms.length)p.push(terms.length===1?terms[0]:"("+terms.join(" OR ")+")");
 else if(f.creatorFocus&&!f.author){const topics=f.language==="all"?[...creatorTopics.zh.slice(0,6),...creatorTopics.en.slice(0,6),"AI","编程","coding","创业","startup"]:creatorTopics[f.language];if(topics?.length)p.push("("+topics.map(x=>'"'+x+'"').join(" OR ")+")");}
 if(f.blue)p.push("filter:blue_verified");
 if(f.language!=="all")p.push("lang:"+f.language);
 if(f.hours)p.push("within_time:"+f.hours+"h");
 if(f.minLikes)p.push("min_faves:"+f.minLikes);
 if(f.minReplies)p.push("min_replies:"+f.minReplies);
 if(f.excludeReplies)p.push("-filter:replies");
 if(f.excludeReposts)p.push("-filter:nativeretweets");
 if(f.author)p.push("from:"+f.author);
 // X safe-search is a first line of defense, not a complete adult classifier.
 if(p.length)p.push("filter:safe");
 return p.join(" ");
}
export function searchUrl(input,origin="https://x.com"){
 if(!ORIGINS.has(origin))throw Error("Unsupported origin");
 const f=normalizeFilters(input),q=buildQuery(f);
 if(!q)throw Error("Empty search");
 const u=new URL("/search",origin);
 u.searchParams.set("q",q);u.searchParams.set("src","typed_query");
 if(f.sort==="latest")u.searchParams.set("f","live");
 return u.href;
}
export function normalizeConfig(v){
 const o=v&&typeof v==="object"?v:{},seen=new Set(),saved=[];
 for(const item of Array.isArray(o.saved)?o.saved.slice(0,50):[]){
  if(!item||typeof item.id!=="string"||!/^[a-z0-9-]{1,64}$/i.test(item.id)||seen.has(item.id))continue;
  const name=clean(item.name,48);if(!name)continue;seen.add(item.id);
  saved.push({id:item.id,name,filters:normalizeFilters(item.filters)});
 }
 return {schemaVersion:1,uiLanguage:o.uiLanguage==="en"?"en":"zh",collapsed:o.collapsed===true,blue:bool(o.blue,true),creatorFocus:bool(o.creatorFocus,true),language:LANGS.includes(o.language)?o.language:"zh",saved};
}
export function classify({blue,following,followsYou,self=false},filters){
 const f=normalizeFilters(filters);
 if(self)return "excluded";
 if(f.blue&&blue===false)return "excluded";
 const a=following,b=followsYou;
 if((f.relationship==="not-following"||f.relationship==="incoming")&&a===true)return "excluded";
 if((f.relationship==="following"||f.relationship==="mutual")&&a===false)return "excluded";
 if((f.relationship==="incoming"||f.relationship==="mutual")&&b===false)return "excluded";
 if(f.blue&&blue!==true)return "unknown";
 if(f.relationship!=="all"&&typeof a!=="boolean")return "unknown";
 if((f.relationship==="incoming"||f.relationship==="mutual")&&b!==true)return "unknown";
 return "match";
}
