import test from "node:test";
import assert from "node:assert/strict";
import {parseCount,derivePostMetrics,joinedLabel,countLabel,createObservedBaseline,deriveReplySignals,postIdTime,originalPostDisplay,groupMetricCount} from "../staging/insights/metrics.js";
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

test("observed outlier baseline excludes current post, deduplicates and matches age and author",()=>{
 const history=createObservedBaseline(),now=1800000000000,n=value=>({value,approx:false});
 const row=(id,views,age=10,author="alice")=>({id:String(id),author,views:n(views),createdAt:now-age*60000,now});
 const current=row(99,10000);
 for(let i=1;i<=4;i++)history.observe(row(i,1000));
 history.observe(row(99,10000));history.observe(row(1,1000));history.observe(row(6,999999,10,"bob"));history.observe(row(7,999999,60));
 assert.equal(history.compare(current).multiple,null);assert.equal(history.compare(current).samples,4);
 history.observe(row(5,2000));const baseline=history.compare(current);assert.deepEqual(baseline,{multiple:10,median:1000,samples:5});
 assert.equal(history.compare({...current,views:{value:10000,approx:true}}).multiple,null);
 assert.equal(history.compare({...current,now:now+3*3600000}).multiple,null);
 const facts={...current,replies:n(4),likes:n(10),reposts:n(20),bookmarks:n(30)},metrics=derivePostMetrics(facts);
 const result=deriveReplySignals(facts,metrics,baseline,n(2000));assert.equal(result.hot,true);assert.equal(result.priority,true);assert.equal(result.propagation,5);assert.equal(result.bookmarkRate.value,.003);
 assert.equal(deriveReplySignals({...facts,replies:n(500)},derivePostMetrics({...facts,replies:n(500)}),baseline,n(0)).priority,false);
 assert.equal(deriveReplySignals({...facts,createdAt:now-600*60000},derivePostMetrics({...facts,createdAt:now-600*60000}),baseline,null).priority,false);
 assert.equal(deriveReplySignals(facts,metrics,{multiple:null,samples:0},null).hotKind,"reach");
 history.clear();assert.equal(history.compare(current).multiple,null);
});

test("first-observation breakout and reply opportunity work without author history",()=>{
 const now=1800000000000,n=value=>({value,approx:false}),no={multiple:null,samples:0};
 const row=(views,replies,age)=>({now,createdAt:now-age*60000,views:n(views),replies:n(replies)});
 const signal=(f,followers)=>deriveReplySignals(f,derivePostMetrics(f),no,followers);
 let s=signal(row(6000,40,90),n(2000));assert.equal(s.hotKind,"breakout");assert.equal(s.priority,true);
 s=signal(row(60000,600,240),null);assert.equal(s.hotKind,"reach");assert.equal(s.priority,false);
 s=signal(row(1200,20,60),null);assert.equal(s.priority,true);assert.equal(s.hot,false);
 assert.equal(signal(row(6000,200,90),n(2000)).priority,false);
 assert.equal(signal(row(6000,4,2000),n(2000)).hot,false);
 assert.equal(signal(row(6000,4,90),n(0)).hot,false);
 assert.equal(signal({...row(500,4,60),views:{value:500,approx:true}},n(300)).hot,false);
 assert.equal(signal({...row(1200,0,60),replies:null},null).priority,false);
});

test("sensitive default flags useful first-observation posts at low volumes but rejects thin evidence",()=>{
 const now=1800000000000,n=value=>({value,approx:false}),baseline={multiple:null,samples:0};
 const s=(v,r,a,followers)=>{const f={now,createdAt:now-a*60000,views:n(v),replies:r===null?null:n(r)};return deriveReplySignals(f,derivePostMetrics(f),baseline,followers===null?null:n(followers));};
 assert.equal(s(100,3,10,null).priority,true);
 assert.equal(s(600,8,5,500).hotKind,"breakout");
 assert.equal(s(600,8,5,500).priority,true);
 assert.equal(s(10000,250,120,null).hotKind,"reach");
 assert.equal(s(99,0,2,50).priority,false);
 assert.equal(s(499,0,2,100).hot,false);
 assert.equal(s(600,0,.5,100).hot,false);
 assert.equal(s(100,10,10,null).priority,false);
 assert.equal(s(600,0,5,10).hot,false);
 assert.equal(s(600,null,5,500).priority,false);
 assert.equal(s(600,1,361,500).priority,false);
});

test("modern canonical snowflake timestamp is exact and rejects short, future and overflow IDs",()=>{
 const now=Date.UTC(2026,11,2,4,0),created=now-600000,encode=t=>String((BigInt(t)-1288834974657n)<<22n);
 assert.equal(postIdTime(encode(created),now),created);
 for(const id of ["789","not-a-post","9223372036854775808",encode(now+120000)])assert.ok(Number.isNaN(postIdTime(id,now)));
});

test("own-original comparison excludes other kinds, respects missing counts and keeps the ordinary 24h limit",()=>{
 const now=1800000000000,n=value=>({value,approx:false});
 const row=(id,value,age=3000)=>({id:String(id),author:"viewer",createdAt:now-age*60000,now,views:n(value),likes:n(220),replies:n(36),reposts:n(18),bookmarks:n(26)});
 const own=createObservedBaseline({maxAge:30*1440}),ordinary=createObservedBaseline(),current=row(99,12400);
 for(let i=1;i<=5;i++){own.observe(row(i,3875));ordinary.observe(row(i,3875));}
 assert.equal(ordinary.compare(current).multiple,null);
 const result=originalPostDisplay(current,"original",own.compare(current),n(2000));
 assert.match(result.short,/原创透视/);assert.match(result.detail,/公开浏览量 12,400/);assert.match(result.detail,/可见互动率 2.42%/);assert.match(result.detail,/相对原创表现 3.2×/);assert.match(result.detail,/不是合格收益曝光/);
 assert.equal(originalPostDisplay(current,"reply",own.compare(current),null),null);
 assert.equal(originalPostDisplay(current,"quote",own.compare(current),null),null);
 assert.equal(originalPostDisplay(current,"repost",own.compare(current),null),null);
 const unknown=originalPostDisplay(current,"unknown",own.compare(current),null);assert.match(unknown.short,/类型待核实/);assert.doesNotMatch(unknown.detail,/相对原创表现 3.2/);
 assert.match(originalPostDisplay({...current,bookmarks:null},"original",own.compare(current),null).detail,/已知互动率（3\/4项） 2.21%/);
 own.forget("1");assert.equal(own.compare(current).samples,4);assert.equal(own.compare(current).multiple,null);
});

test("original chart data preserves unknown versus zero and actual comparable values",()=>{
 const n=value=>({value,approx:false}),facts={views:n(1200),likes:n(12),replies:n(0),reposts:null,bookmarks:{value:20,approx:true},now:1800000000000,createdAt:1799999400000};
 const model=originalPostDisplay(facts,"original",{multiple:3,median:400,samples:5},n(300)).panel;
 assert.deepEqual(model.interactions.map(r=>[r.label,r.value,r.approx]),[["点赞",12,false],["回复",0,false],["转发",null,false],["收藏",20,true]]);
 assert.equal(model.rate,"≈2.67%");assert.equal(model.rateLabel,"已知互动率（3/4项）");assert.deepEqual(model.comparison,{current:1200,median:400,samples:5});
 assert.equal(originalPostDisplay(facts,"unknown",{multiple:3,median:400,samples:5},null).panel.comparison,null);
 assert.equal(originalPostDisplay(facts,"original",{multiple:null,median:null,samples:4},null).panel.comparison,null);
});

test("low-view own-post rate and named group counts do not fabricate zeros",()=>{
 const n=value=>({value,approx:false}),facts={views:n(28),likes:n(2),replies:n(1),reposts:n(0),bookmarks:n(0),createdAt:1799999400000,now:1800000000000};
 const display=originalPostDisplay(facts,"unknown",null,n(2000));
 assert.equal(display.panel.rate,"10.71%");
 assert.equal(display.panel.rateLabel,"可见互动率");
 assert.equal(display.panel.lowViews,true);
 assert.equal(originalPostDisplay({...facts,bookmarks:null},"unknown",null,null).panel.rateLabel,"已知互动率（3/4项）");
 assert.equal(originalPostDisplay({...facts,views:n(0)},"unknown",null,null).panel.rate,null);
 const group="1 reply, 0 reposts, 2 likes, 0 bookmarks, 28 views";
 for(const [key,value] of Object.entries({replies:1,reposts:0,likes:2,bookmarks:0,views:28}))assert.deepEqual(groupMetricCount(group,key),n(value));
 assert.deepEqual(groupMetricCount("2 回复，1.2万 浏览，0 收藏","views"),{value:12000,approx:true});
 assert.deepEqual(groupMetricCount("2,000 likes, 12 views","likes"),n(2000));
 assert.equal(groupMetricCount("2 likes, 3 likes","likes"),null);
 assert.equal(groupMetricCount("28 views","bookmarks"),null);
 assert.equal(groupMetricCount("-2 likes","likes"),null);
});
