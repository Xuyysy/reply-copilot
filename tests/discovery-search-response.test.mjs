import test from "node:test";
import {decodeSearchPage,assessSearchEvidence} from "../staging/discovery/search-response.js";
const now=1795860000000;
const context={"ownerUserId":"10","query":"AI","observedAt":1795860000000};
function tweet(id="101",patch={}){const user={__typename:"User",rest_id:"20",is_blue_verified:true,verified_type:"Individual",legacy:{screen_name:"alice",following:false}};return {__typename:"Tweet",rest_id:id,legacy:{id_str:id,user_id_str:"20",created_at:new Date(now-1000).toISOString(),full_text:"original"},core:{user_results:{result:user}},...patch}}

function envelope(tweets,{terminal=false,next="next"}={}){return {data:{search_by_raw_query:{search_timeline:{timeline:{instructions:[{type:"TimelineAddEntries",entries:[...tweets.map(t=>({entryId:"tweet-"+(t.tweet?.rest_id??t.rest_id),content:{entryType:"TimelineTimelineItem",itemContent:{itemType:"TimelineTweet",tweet_results:{result:t}}}})),...(terminal?[]:[{entryId:"cursor-bottom",content:{entryType:"TimelineTimelineCursor",cursorType:"Bottom",value:next}}])]},...(terminal?[{type:"TimelineTerminateTimeline",direction:"Bottom"}]:[])]}}}}}}

function equal(a,b){if(JSON.stringify(a)!==JSON.stringify(b))throw Error("assertion failed "+JSON.stringify(a)+" != "+JSON.stringify(b))}

function throws(fn,code){let err;try{fn()}catch(e){err=e}equal(err?.message,code)}
test("explicit evidence and wrapper",()=>{const p=decodeSearchPage(envelope([{__typename:"TweetWithVisibilityResults",tweet:tweet()}]),context);equal(p.records[0].author.verificationType,"blue");equal(p.records[0].relationship.following,false);equal(p.records[0].views,null);equal(p.nextCursor,"next")});
test("gold grey and absent type stay out of blue",()=>{for(const [type,want] of [["Business","gold"],["Government","grey"],[undefined,null],["unexpected",null]]){const t=tweet();t.core.user_results.result.verified_type=type;equal(decodeSearchPage(envelope([t]),context).records[0].author.verificationType,want)}});
test("missing or conflicting relationship never becomes false",()=>{const t=tweet();delete t.core.user_results.result.legacy.following;equal(decodeSearchPage(envelope([t]),context).records[0].relationship.following,null);t.core.user_results.result.legacy.following=false;t.core.user_results.result.relationship_perspectives={following:true};equal(decodeSearchPage(envelope([t]),context).records[0].relationship.following,null)});
test("quotes are one timeline item, full note and metrics preserved",()=>{const t=tweet();t.quoted_status_result={result:tweet("102")};t.legacy.is_quote_status=true;t.note_tweet={note_tweet_results:{result:{text:"long note"}}};t.views={count:"1234"};const p=decodeSearchPage(envelope([t]),context);equal(p.records.length,1);equal(p.records[0].quotedPostId,"102");equal(p.records[0].text,"long note");equal(p.records[0].views,1234)});
test("reject mismatched IDs and malformed pagination",()=>{const t=tweet();t.legacy.id_str="999";throws(()=>decodeSearchPage(envelope([t]),context),"conflicting_post_identity");throws(()=>decodeSearchPage(envelope([]),{...context,cursor:"next"}),"invalid_pagination");equal(decodeSearchPage(envelope([],{terminal:true}),context).terminal,true);throws(()=>decodeSearchPage({data:{}},context),"schema_changed")});
test("promoted and nested non-candidates",()=>{const b=envelope([tweet()]);b.data.search_by_raw_query.search_timeline.timeline.instructions[0].entries[0].content.itemContent.promotedMetadata={};equal(decodeSearchPage(b,context).records.length,0);const c=envelope([tweet()]);c.data.search_by_raw_query.search_timeline.timeline.instructions[0].entries[0].content.itemContent.itemType="TimelineUser";throws(()=>decodeSearchPage(c,context),"schema_changed")});

test("offline aggregate detects absent type hypothesis without enabling live classification",()=>{
 const a=tweet("101"),b=tweet("102"),c=tweet("103"),d=tweet("104"),e=tweet("105");
 delete a.core.user_results.result.verified_type;a.core.user_results.result.legacy.following=false;
 b.core.user_results.result.verified_type="Business";c.core.user_results.result.verified_type="Government";
 delete d.core.user_results.result.verified_type;d.core.user_results.result.is_verified_organization=true;
 delete e.core.user_results.result.verified_type;delete e.core.user_results.result.legacy.following;
 const payload=envelope([a,b,c,d,e]);const report=assessSearchEvidence(payload,context);
 equal(report.counts.rows,5);equal(report.counts.strictBlue,0);equal(report.counts.gold,1);equal(report.counts.grey,1);equal(report.counts.unknownRelationship,1);equal(report.counts.additionalHypotheticalBlueRows,2);equal(report.counts.additionalHypotheticalEligibleRows,1);
 equal(decodeSearchPage(payload,context).records[0].author.verificationType,null);
 equal(decodeSearchPage(payload,{...context,individualWithoutType:true}).records[3].author.verificationType,null);
 equal(Object.keys(report).sort(),["counts","kind","terminal"]);equal(JSON.stringify(report).includes("alice"),false);equal(JSON.stringify(report).includes("next"),false);
});

test("observed rebuilt search envelope: known relevance prompt, promoted item, nested verification and relationship counts",()=>{
 const a=tweet("101"),b=tweet("102"),c=tweet("103");
 for(const t of [a,b,c]){
  const u=t.core.user_results.result;delete u.verified_type;delete u.legacy;u.core={screen_name:"example"};u.verification={verified:false};u.relationship_perspectives={following:false};u.relationship_counts={followers:500,following:12};
 }
 b.core.user_results.result.verification.verified_type="Business";
 c.core.user_results.result.relationship_perspectives.following=true;
 const payload=envelope([a,b,c]);const entries=payload.data.search_by_raw_query.search_timeline.timeline.instructions[0].entries;
 entries.splice(1,0,{entryId:"relevanceprompt-0",content:{__typename:"TimelineTimelineItem",entryType:"TimelineTimelineItem",itemContent:{__typename:"TimelinePrompt",itemType:"TimelinePrompt",content:{contentType:"TimelineRelevancePrompt"}}}});
 const ad=structuredClone(entries[0]);ad.entryId="promoted-tweet-101-example";ad.content.itemContent.promotedMetadata={};entries.splice(1,0,ad);
 const parsed=decodeSearchPage(payload,context);
 equal(parsed.records.length,3);equal(parsed.records[0].author.followers,500);equal(parsed.records[0].author.verificationType,null);equal(parsed.records[1].author.verificationType,"gold");equal(parsed.records[2].relationship.following,true);equal(parsed.nextCursor,"next");
 const report=assessSearchEvidence(payload,context);equal(report.counts.additionalHypotheticalBlueRows,2);equal(report.counts.additionalHypotheticalEligibleRows,1);
 const prompt=entries.find(e=>e.entryId==="relevanceprompt-0");prompt.content.itemContent.content.contentType="UnknownPrompt";throws(()=>decodeSearchPage(payload,context),"schema_changed");
});
test("conflicting follower counts remain unknown rather than overriding",()=>{
 const t=tweet();const u=t.core.user_results.result;u.relationship_counts={followers:20};u.legacy.followers_count=21;
 equal(decodeSearchPage(envelope([t]),context).records[0].author.followers,null);
 u.legacy.followers_count=20;equal(decodeSearchPage(envelope([t]),context).records[0].author.followers,20);
});
