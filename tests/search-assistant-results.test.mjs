import test from "node:test";import assert from "node:assert/strict";import {nativeBlue,summarize,resultStillOwnsPost,followedExclusion,sensitivePost,politicalText,adultText} from "../staging/search-assistant/results.js";import {mergeSearchRelationship} from "../staging/insights/relationships.js";
function fixture(handle,blue,following,id="1"){
 const badge={closest:s=>s==="article"?surface:null,getAttribute:k=>k==="fill"?blue:null,style:{},querySelector:()=>null,querySelectorAll:()=>[]};
 const name={isConnected:true,querySelectorAll:()=>blue?[badge]:[]};
 const surface={isConnected:true,contains:x=>x===name,identity:{statusId:id,sourceUrl:"https://x.com/"+handle+"/status/"+id}};
 return {surface,name,handle,following,followsYou:null};
}
test("only explicit owned blue badge is confirmed; absence is unknown",()=>{const a=fixture("alice","#1d9bf0",false);assert.equal(nativeBlue(a.name,a.surface),true);const b=fixture("bob",null,false);assert.equal(nativeBlue(b.name,b.surface),null);});
test("strict candidates require canonical author and explicit not-following, deduplicate",()=>{globalThis.ZaneReplyCopilotContent={postExtractor:{postIdentity:s=>s.identity}};try{const rows=[fixture("alice","#1d9bf0",false),fixture("alice","#1d9bf0",false,"2"),fixture("bob","#1d9bf0",true),fixture("carol","#1d9bf0",null),fixture("dave",null,false),fixture("viewer","#1d9bf0",false),fixture("eve","#1d9bf0",false)];rows[6].surface.identity.sourceUrl="https://x.com/other/status/1";const r=summarize(rows,{blue:true,relationship:"not-following"},"viewer");assert.deepEqual(r.matches.map(x=>x.handle),["alice"]);assert.equal(r.unknown,2);assert.equal(r.excluded,2);assert.equal(r.total,5);}finally{delete globalThis.ZaneReplyCopilotContent;}});

test("current native relationship evidence rejects missing and contradictory observations",()=>{
 assert.deepEqual(mergeSearchRelationship([{following:false,followsYou:null},{following:true,followsYou:true}]),{following:null,followsYou:true});
 assert.deepEqual(mergeSearchRelationship([{following:null,followsYou:null,followingConflict:true},{following:false,followsYou:false}]),{following:null,followsYou:false});
 assert.deepEqual(mergeSearchRelationship([{following:null,followsYou:null},{following:false,followsYou:null}]),{following:false,followsYou:null});
 assert.deepEqual(mergeSearchRelationship([]),{following:null,followsYou:null});
});
test("non-blue and contradictory badge colors are not confirmed",()=>{
 const gold=fixture("gold","#e2b719",false);assert.equal(nativeBlue(gold.name,gold.surface),false);
 const blue=fixture("blue","#1d9bf0",false);assert.equal(nativeBlue(blue.name,blue.surface,{getComputedStyle:()=>({fill:"rgb(226,183,25)"})}),null);
 assert.equal(nativeBlue(blue.name,blue.surface,{getComputedStyle:()=>({display:"none",fill:"#1d9bf0"})}),null);
});
test("unknown result reasons distinguish badge and relationship evidence; duplicates count once",()=>{
 globalThis.ZaneReplyCopilotContent={postExtractor:{postIdentity:s=>s.identity}};
 try{
  const rows=[fixture("alice","#1d9bf0",null),fixture("bob",null,false),fixture("carol",null,null),fixture("dave","#1d9bf0",false),fixture("dave","#1d9bf0",true,"2")];
  const r=summarize(rows,{blue:true,relationship:"not-following"},"viewer");
  assert.equal(r.total,4);assert.equal(r.unknown,4);assert.equal(r.matches.length,0);assert.deepEqual(r.unknownReasons,{blue:2,relationship:2,conflict:1});assert.deepEqual(r.candidates.map(x=>x.handle),["alice"]);
 }finally{delete globalThis.ZaneReplyCopilotContent;}
});

test("candidate list excludes badge-unknown, known followed and conflicting duplicates; stale identity cannot locate",()=>{
 globalThis.ZaneReplyCopilotContent={postExtractor:{postIdentity:s=>s.identity}};
 try{
  const rows=[fixture("alice","#1d9bf0",null),fixture("bob",null,null),fixture("carol","#1d9bf0",true),fixture("dave","#1d9bf0",false),fixture("dave","#1d9bf0",null,"2"),fixture("eve","#1d9bf0",null)];
  rows[5].surface.identity.sourceUrl="https://x.com/eve/status/999";
  const r=summarize(rows,{blue:true,relationship:"not-following"},"viewer");
  assert.deepEqual(r.candidates.map(x=>x.handle),["alice"]);assert.equal(r.matches.length,0);
  const row=r.candidates[0];assert.equal(resultStillOwnsPost(row),true);
  row.surface.identity.sourceUrl="https://x.com/other/status/1";assert.equal(resultStillOwnsPost(row),false);
  row.surface.identity.sourceUrl="https://x.com/alice/status/1";row.surface.isConnected=false;assert.equal(resultStillOwnsPost(row),false);
 }finally{delete globalThis.ZaneReplyCopilotContent;}
});

test("only positive consistent display relationship can additionally exclude followed authors",()=>{
 const f={relationship:"not-following"};
 assert.equal(followedExclusion({following:null,displayFollowing:true},f),true);
 assert.equal(followedExclusion({following:false,displayFollowing:true},f),false);
 assert.equal(followedExclusion({following:null,displayFollowing:true,followingConflict:true},f),false);
 assert.equal(followedExclusion({following:null,displayFollowing:false},f),false);
 assert.equal(followedExclusion({following:true},{relationship:"all"}),false);
});
test("safe fallback detects native sensitive warning and explicit adult solicitation but not ordinary company or discussion",()=>{
 const n=value=>({closest:()=>null,getAttribute:()=>null,textContent:value});
 const article=(warning,copy)=>({querySelectorAll:s=>s.includes("tweetText")?(copy?[n(copy)]:[]):(warning?[n(warning)]:[])});
 assert.equal(sensitivePost(article("This media may contain sensitive material",null)),true);
 assert.equal(sensitivePost(article(null,"成人电影研究：讨论行业监管")),false);
 assert.equal(sensitivePost(article(null,"成人视频，完整版私信")),true);
 assert.equal(sensitivePost(article(null,"企业发布 AI 新产品，点击链接")),false);
});

test("creator noise rules cover Chinese and English without generic technology exceptions or generic policy false positives",()=>{for(const s of ["总统大选结果，AI分析","国会候选人竞选拉票","Presidential election coverage","Prime minister faces impeachment"])assert.equal(politicalText(s),true,s);for(const s of ["AI产品发布，新订阅政策","X 创作者收益政策更新","business campaign metrics","president of our company released a product"])assert.equal(politicalText(s),false,s);for(const s of ["成人视频合集","NＳＦＷ clips","福利视频完整版私信","OnlyFans link in bio","色情视频 免费领取"])assert.equal(adultText(s),true,s);for(const s of ["如何过滤涉黄内容","成人电影研究：讨论行业监管","AI 编程教程，主页链接","成人教育课程"])assert.equal(adultText(s),false,s);});
