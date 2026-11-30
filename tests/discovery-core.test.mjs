import test from "node:test";
import {normalizeCandidate,selectFeed} from "../staging/discovery/model.js";
import {buildSearchPlan} from "../staging/discovery/query-plan.js";
import {collectDiscovery} from "../staging/discovery/collect.js";
const now=1795860000000;
function row(overrides={}){return {postId:"101",author:{userId:"20",handle:"alice",verificationType:"blue",isBlueVerified:true,observedAt:now,followers:500},relationship:{ownerUserId:"10",authorUserId:"20",following:false,evidence:"explicit_viewer_relationship",observedAt:now},kind:"original",text:"hello",createdAt:now-60000,likes:3,replies:1,views:100,...overrides}}

function equal(a,b){if(JSON.stringify(a)!==JSON.stringify(b))throw Error("assertion failed: "+JSON.stringify(a)+" != "+JSON.stringify(b))}

async function rejects(fn,message){let err;try{await fn()}catch(e){err=e}equal(err?.message,message)}
test("blue and explicit unfollow evidence", async()=>{equal(normalizeCandidate(row(),"10",now).authorUserId,"20");for(const type of ["gold","grey","none",null])equal(normalizeCandidate(row({author:{...row().author,verificationType:type}}),"10",now),null);equal(normalizeCandidate(row({author:{...row().author,isBlueVerified:false}}),"10",now),null);for(const following of [true,null,undefined])equal(normalizeCandidate(row({relationship:{...row().relationship,following}}),"10",now),null)});
test("scope and freshness", async()=>{equal(normalizeCandidate(row({relationship:{...row().relationship,ownerUserId:"11"}}),"10",now),null);equal(normalizeCandidate(row({relationship:{...row().relationship,authorUserId:"21"}}),"10",now),null);equal(normalizeCandidate(row({relationship:{...row().relationship,observedAt:now-900001}}),"10",now),null);equal(normalizeCandidate(row(),"20",now),null);equal(normalizeCandidate(row({kind:"repost"}),"10",now),null);equal(normalizeCandidate(row({createdAt:now+1}),"10",now),null)});
test("dedup, author cap, confirmed reply and expiry", async()=>{const a=normalizeCandidate(row(),"10",now),b=normalizeCandidate(row({postId:"102",createdAt:now-30000}),"10",now);equal(selectFeed([a,a,b],now).map(x=>x.postId),["102"]);equal(selectFeed([a,b],now,{repliedIds:new Set(["102"])}).map(x=>x.postId),["101"]);equal(selectFeed([a],a.eligibleUntil+1),[])});
test("query builder rejects operators", async()=>{equal(buildSearchPlan([["AI","Agent"]],{language:"en"})[0].query,'("AI" OR "Agent") filter:blue_verified -filter:replies -filter:retweets lang:en');await rejects(()=>buildSearchPlan([["from:alice"]]),"invalid_term")});
test("round robin, duplicate post and no fake completeness", async()=>{const plan=buildSearchPlan([["AI"],["创业"]]),calls=[];const provider={identify:async()=>"10",readPage:async a=>{calls.push(a.query);return {ownerUserId:"10",query:a.query,cursor:a.cursor,records:[row()],terminal:false,nextCursor:"next"}}};const r=await collectDiscovery({provider,ownerUserId:"10",plan,clock:()=>now,maxPages:2});equal(calls,plan.map(x=>x.query));equal(r.candidates.length,1);equal(r.reason,"page_limit")});
test("cursor cycle, identity drift, missing provider, cancellation", async()=>{const plan=buildSearchPlan([["AI"]]);const provider={identify:async()=>"10",readPage:async a=>({ownerUserId:"10",query:a.query,cursor:a.cursor,records:[],terminal:false,nextCursor:"next"})};await rejects(()=>collectDiscovery({provider,ownerUserId:"10",plan,clock:()=>now}),"invalid_pagination");let n=0;await rejects(()=>collectDiscovery({provider:{...provider,identify:async()=>++n>2?"11":"10"},ownerUserId:"10",plan,clock:()=>now}),"identity_changed");await rejects(()=>collectDiscovery({ownerUserId:"10",plan}),"source_unavailable");await rejects(()=>collectDiscovery({provider,ownerUserId:"10",plan,signal:{aborted:true}}),"cancelled")});
test("denied provider never falls through to another source", async()=>{const plan=buildSearchPlan([["AI"],["创业"]]);let reads=0;await rejects(()=>collectDiscovery({provider:{identify:async()=>"10",readPage:async()=>{reads++;throw Error("forbidden")}},ownerUserId:"10",plan}),"forbidden");equal(reads,1)});

test("unrestricted topics default to one bounded Latest search; language remains optional",()=>{
 equal(buildSearchPlan(),[{query:"filter:blue_verified -filter:replies -filter:retweets",sort:"latest"}]);
 equal(buildSearchPlan([],{language:"zh"}),[{query:"filter:blue_verified -filter:replies -filter:retweets lang:zh",sort:"latest"}]);
 equal(buildSearchPlan([["AI"]],{language:"en"})[0].query,'("AI") filter:blue_verified -filter:replies -filter:retweets lang:en');
});
