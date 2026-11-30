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
