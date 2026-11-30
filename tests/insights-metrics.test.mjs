import test from "node:test";
import assert from "node:assert/strict";
import {parseCount,derivePostMetrics,joinedLabel,countLabel} from "../staging/insights/metrics.js";
test("count parsing preserves rounded estimates and refuses ambiguity",()=>{
 assert.deepEqual(parseCount("12,800 Followers"),{value:12800,approx:false});
 assert.deepEqual(parseCount("1.2万 粉丝"),{value:12000,approx:true});
 assert.deepEqual(parseCount("0 replies"),{value:0,approx:false});
 assert.deepEqual(parseCount("2 bookmarks"),{value:2,approx:false});
 assert.deepEqual(parseCount("3 mentions"),{value:3,approx:false});
 assert.deepEqual(parseCount("2B bookmarks"),{value:2000000000,approx:true});
 assert.deepEqual(parseCount("2.5M views"),{value:2500000,approx:true});
 assert.equal(parseCount("-2 likes"),null);
 assert.equal(parseCount("Follow"),null);assert.equal(parseCount("2 likes and 3 replies"),null);
 assert.equal(countLabel(parseCount("12.8K")),"≈12.8K");
 assert.deepEqual(joinedLabel("Joined November 2022",Date.UTC(2026,10,30)),{year:2022,month:11});
 assert.equal(joinedLabel("Joined next year"),null);
});
test("average, interval, public interaction ratio and opportunity are distinct",()=>{
 const n=v=>({value:v,approx:false}),now=1800000000000;
 const v={now,createdAt:now-10*60000,views:n(20000),replies:n(8),likes:n(100),reposts:n(10),bookmarks:n(2)};
 const a=derivePostMetrics(v);assert.equal(a.pace,2000);assert.equal(a.recent,null);assert.equal(a.ratio,2500);assert.equal(a.rate,120/20000);assert.equal(a.opportunity,true);
 assert.equal(derivePostMetrics({...v,previous:{views:19800,at:now-120000}}).recent,100);
 assert.equal(derivePostMetrics({...v,views:{value:20000,approx:true},previous:{views:19800,at:now-120000}}).recent,null);
 assert.equal(derivePostMetrics({...v,replies:null}).ratio,null);assert.equal(derivePostMetrics({...v,replies:null}).rate,null);assert.equal(derivePostMetrics({...v,replies:null}).opportunity,false);
 assert.equal(derivePostMetrics({...v,views:n(10)}).rate,null);
 const approximateLikes=derivePostMetrics({...v,likes:{value:100,approx:true}});assert.equal(approximateLikes.approx,true);assert.equal(approximateLikes.ratioApprox,false);
 const approximateReplies=derivePostMetrics({...v,replies:{value:8,approx:true}});assert.equal(approximateReplies.ratioApprox,true);
 assert.equal(derivePostMetrics({...v,createdAt:NaN}).pace,null);
});
