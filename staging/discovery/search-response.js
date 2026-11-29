import {validId,normalizeCandidate} from "./model.js";
// Decoder of already supplied structured, authorized viewer-bound responses only.
// No endpoint discovery, request, login, credential handling or live registration.
function obj(v){return v!==null&&typeof v==="object"&&!Array.isArray(v)}

function fail(code="schema_changed"){throw Error(code)}

function sameId(...values){const present=values.filter(x=>x!==undefined&&x!==null);if(!present.length||!present.every(validId)||new Set(present).size!==1)return null;return present[0]}

function agreed(values,check){const present=values.filter(v=>v!==undefined&&v!==null);return present.length&&present.every(check)&&new Set(present).size===1?present[0]:null}

function number(v){if(typeof v==="string"&&/^\d{1,16}$/.test(v))v=Number(v);return Number.isSafeInteger(v)&&v>=0?v:null}

function unwrap(v){return v?.__typename==="TweetWithVisibilityResults"?v.tweet:v}

function projectSearchTweet(raw,{ownerUserId,observedAt,individualWithoutType=false}){
 const t=unwrap(raw),l=t?.legacy,u=t?.core?.user_results?.result;
 if(!obj(t)||t.__typename!=="Tweet"||!obj(l)||!obj(u)||u.__typename!=="User")return null;
 const postId=sameId(t.rest_id,l.id_str),userId=sameId(u.rest_id,u.legacy?.id_str,l.user_id_str);
 if(!postId||!userId)fail("conflicting_post_identity");
 const handle=agreed([u.core?.screen_name,u.legacy?.screen_name],v=>typeof v==="string"&&/^[A-Za-z0-9_]{1,15}$/.test(v));
 const rawTypes=[u.verified_type,u.legacy?.verified_type,u.verification?.verified_type].filter(v=>v!==undefined&&v!==null);
 const type=agreed(rawTypes,v=>typeof v==="string");
 // Do not assume every paid check is individual. Absence semantics are an
 // optional source contract, disabled until independently validated live.
 const blue=agreed([u.is_blue_verified,u.legacy?.is_blue_verified],v=>typeof v==="boolean");
 const organizationFields=[u.is_verified_organization,u.legacy?.is_verified_organization].filter(v=>v!==undefined&&v!==null);
 const organizationAmbiguous=organizationFields.some(v=>v!==false);
 const verificationType=type==="Business"?"gold":type==="Government"?"grey":!organizationAmbiguous&&blue===true&&(type==="Blue"||type==="Individual"||individualWithoutType===true&&rawTypes.length===0)?"blue":blue===false&&rawTypes.length===0?"none":null;
 // The transport must establish that the response belongs to this viewer.
 // Never infer following=false from a missing property or follower count.
 const following=agreed([u.legacy?.following,u.relationship_perspectives?.following],v=>typeof v==="boolean");
 const followerValues=[u.relationship_counts?.followers,u.legacy?.followers_count].filter(v=>v!==undefined&&v!==null).map(number);
 const followers=followerValues.length&&followerValues.every(v=>v!==null&&v===followerValues[0])?followerValues[0]:null;
 const date=typeof l.created_at==="string"?Date.parse(l.created_at):NaN;
 const note=t.note_tweet?.note_tweet_results?.result;
 const text=typeof note?.text==="string"&&note.text.length?note.text:typeof l.full_text==="string"?l.full_text:null;
 const hasRepost=l.retweeted_status_id_str!=null||l.retweeted_status_result!=null||t.retweeted_status_result!=null;
 const hasReply=l.in_reply_to_status_id_str!=null||l.in_reply_to_user_id_str!=null;
 const quoted=unwrap(t.quoted_status_result?.result),hasQuote=l.is_quote_status===true||l.quoted_status_id_str!=null||t.quoted_status_result!=null;
 const quotedPostId=hasQuote?sameId(l.quoted_status_id_str,quoted?.rest_id,quoted?.legacy?.id_str):null;
 return {postId,author:{userId,handle,verificationType,isBlueVerified:blue,observedAt,followers},relationship:{ownerUserId,authorUserId:userId,following,evidence:following===null?null:"explicit_viewer_relationship",observedAt},kind:hasRepost?"repost":hasReply?"reply":hasQuote?"quote":"original",quotedPostId,createdAt:Number.isSafeInteger(date)?date:null,text,language:typeof l.lang==="string"?l.lang:null,likes:number(l.favorite_count),replies:number(l.reply_count),views:number(t.views?.count)};
}

export function decodeSearchPage(body,{ownerUserId,query,cursor=null,observedAt,individualWithoutType=false}={}){
 if(!validId(ownerUserId)||typeof query!=="string"||!query.length||query.length>400||!(cursor===null||typeof cursor==="string"&&cursor.length>0&&cursor.length<=2048)||!Number.isSafeInteger(observedAt)||observedAt<=0||typeof individualWithoutType!=="boolean")fail("invalid_context");
 if(!obj(body)||body.errors!==undefined&&(!Array.isArray(body.errors)||body.errors.length))fail();
 const instructions=body.data?.search_by_raw_query?.search_timeline?.timeline?.instructions;
 if(!Array.isArray(instructions)||!instructions.length||instructions.length>100)fail();
 const records=[];let nextCursor=null,terminal=false,entries=0,unknown=0;
 function item(piece,entryId){
  if(!obj(piece)||typeof entryId!=="string"||!entryId.length||entryId.length>256)fail();
  const type=agreed([piece.itemType,piece.__typename],v=>typeof v==="string");
  // A real search response includes an explicitly identified feedback prompt.
  // Skip only this known UI item, never follow its callback endpoints.
  if(type==="TimelinePrompt"&&/^relevanceprompt-\d+$/.test(entryId)&&piece.content?.contentType==="TimelineRelevancePrompt"&&piece.tweet_results===undefined)return;
  if(type!=="TimelineTweet")fail();
  if(piece.promotedMetadata!=null)return;
  const raw=piece.tweet_results?.result;
  if(!obj(raw))fail();
  if(["TweetUnavailable","TweetTombstone"].includes(raw.__typename)){unknown++;return;}
  const record=projectSearchTweet(raw,{ownerUserId,observedAt,individualWithoutType});if(!record)fail();
  const match=/^(?:tweet|conversationthread-\d+-tweet)-([1-9]\d{0,19})$/.exec(entryId);
  if(!match||match[1]!==record.postId)fail("conflicting_post_identity");
  records.push(record);if(records.length>100)fail("page_capacity");
 }
 for(const ins of instructions){
  if(!obj(ins))fail();
  if(ins.type==="TimelineTerminateTimeline"){if(ins.direction!=="Bottom"||terminal)fail("invalid_pagination");terminal=true;continue;}
  if(ins.type!=="TimelineAddEntries"||!Array.isArray(ins.entries))fail();
  for(const entry of ins.entries){
   if(++entries>250)fail("page_capacity");
   const c=entry?.content;if(!obj(c))fail();
   const kind=agreed([c.entryType,c.__typename],v=>typeof v==="string");
   if(kind==="TimelineTimelineCursor"){
    if(c.cursorType==="Top")continue;
    if(c.cursorType!=="Bottom"||nextCursor!==null||typeof c.value!=="string"||!c.value.length||c.value.length>2048||c.value===cursor)fail("invalid_pagination");
    nextCursor=c.value;continue;
   }
   if(kind==="TimelineTimelineItem"){item(c.itemContent,entry.entryId);continue;}
   // Only explicit timeline item modules, not recursive walking of nested tweets.
   if(kind==="TimelineTimelineModule"&&Array.isArray(c.items)&&c.items.length<=100&&c.items.length){
    for(const row of c.items){if(++entries>250)fail("page_capacity");item(row?.item?.itemContent,row?.entryId);}continue;
   }
   fail();
  }
 }
 if(terminal===(nextCursor!==null))fail("invalid_pagination");
 return {ownerUserId,query,cursor,records,terminal,nextCursor,unavailableCount:unknown};
}

// Offline aggregate readiness check. The hypothesis is NOT a live eligibility rule.
// No identities, text, raw response, query, cursor, or credentials leave this function.
export function assessSearchEvidence(body,context){
 const strict=decodeSearchPage(body,{...context,individualWithoutType:false});
 const hypothesis=decodeSearchPage(body,{...context,individualWithoutType:true});
 const counts={rows:strict.records.length,unavailable:strict.unavailableCount,strictBlue:0,gold:0,grey:0,ordinary:0,unknownVerification:0,following:0,notFollowing:0,unknownRelationship:0,strictEligibleRows:0,additionalHypotheticalBlueRows:0,additionalHypotheticalEligibleRows:0};
 for(let i=0;i<strict.records.length;i++){
  const row=strict.records[i],alternate=hypothesis.records[i];
  const type=row.author.verificationType;
  counts[type==="blue"?"strictBlue":type==="gold"?"gold":type==="grey"?"grey":type==="none"?"ordinary":"unknownVerification"]++;
  counts[row.relationship.following===true?"following":row.relationship.following===false?"notFollowing":"unknownRelationship"]++;
  const eligible=normalizeCandidate(row,strict.ownerUserId,context.observedAt)!==null;
  if(eligible)counts.strictEligibleRows++;
  if(type!=="blue"&&alternate.author.verificationType==="blue"){
   counts.additionalHypotheticalBlueRows++;
   if(normalizeCandidate(alternate,strict.ownerUserId,context.observedAt))counts.additionalHypotheticalEligibleRows++;
  }
 }
 return Object.freeze({kind:"offline_schema_assessment",terminal:strict.terminal,counts:Object.freeze(counts)});
}
