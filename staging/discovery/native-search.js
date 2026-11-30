import {buildSearchPlan} from "./query-plan.js";
// Explicit native navigation only. No requests, DOM extraction, capture, or
// assumptions that X search hints prove verification or following status.
export function buildNativeSearchLinks(topics=[],language="all"){
 if(!["all","zh","en"].includes(language))throw Error("invalid_preference");
 return buildSearchPlan(topics,{language:language==="all"?null:language}).map((p,i)=>{
  const url=new URL("https://x.com/search");
  url.searchParams.set("q",p.query);
  url.searchParams.set("src","typed_query");
  url.searchParams.set("f","live");
  return Object.freeze({url:url.href,label:i===0?"在 X 中搜索候选帖子":"打开第 "+(i+1)+" 组搜索"});
 });
}

/** Native-only discovery queries. Exclusion operators are hints, not proof.
 * Never silently broaden the query, navigate, paginate, or issue a request. */
export function buildNativeDiscoveryLinks(topics=[],language="all"){
 const base=buildNativeSearchLinks(topics,language);
 const make=(entry,variant,label)=>{
  const u=new URL(entry.url);
  if(variant==="priority")u.searchParams.set("q",u.searchParams.get("q")+" -filter:follows -filter:nativeretweets");
  return Object.freeze({url:u.href,label,variant});
 };
 const results=base.flatMap((entry,i)=>[
  make(entry,"priority",(topics.length?"第 "+(i+1)+" 组 · ":"")+"优先发现未关注账号"),
  make(entry,"compatibility",(topics.length?"第 "+(i+1)+" 组 · ":"")+"兼容搜索（关注关系待确认）")
 ]);
 // Optional keyword starters are explicitly labeled and never replace unrestricted search.
 if(!topics.length){
  const starters=language==="zh"?[["AI","人工智能"],["编程","开发"],["健身","生活"]]:language==="en"?[["AI","agents"],["coding","software"],["fitness","life"]]:[["AI","人工智能","agents"],["编程","coding","software"],["健身","fitness","生活"]];
  for(const words of starters)results.push(make(buildNativeSearchLinks([words],language)[0],"priority","关键词探索 · "+words.join(" / ")));
 }
 return Object.freeze(results);
}
export function matchNativeDiscoverySearch(href,topics=[],language="all"){
 try{
  const u=new URL(href);
  if(!["https://x.com","https://twitter.com"].includes(u.origin)||u.username||u.password||u.pathname!=="/search"||u.searchParams.getAll("q").length!==1||u.searchParams.getAll("f").length!==1||u.searchParams.get("f")!=="live")return null;
  return buildNativeDiscoveryLinks(topics,language).find(e=>new URL(e.url).searchParams.get("q")===u.searchParams.get("q"))??null;
 }catch{return null;}
}
