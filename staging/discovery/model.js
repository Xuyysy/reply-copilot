// Pure normalized evidence contract; no raw data acquisition.
export function validId(v){return typeof v==="string"&&/^[1-9]\d{0,19}$/.test(v)}

function isFresh(v,now,ttl){return Number.isSafeInteger(v)&&v>0&&v<=now&&now-v<=ttl}

function metric(v){return Number.isSafeInteger(v)&&v>=0?v:null}

export function normalizeCandidate(raw,ownerUserId,now,{maxAgeMs=3*3600000,evidenceTtlMs=15*60000}={}){
 if(!validId(ownerUserId)||!Number.isSafeInteger(now)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<=0||maxAgeMs>10800000||!Number.isSafeInteger(evidenceTtlMs)||evidenceTtlMs<=0||evidenceTtlMs>900000)throw Error("invalid_context");
 const a=raw?.author,r=raw?.relationship;
 if(!validId(raw?.postId)||!validId(a?.userId)||a.userId===ownerUserId||typeof a.handle!=="string"||!/^[A-Za-z0-9_]{1,15}$/.test(a.handle))return null;
 if(!authorEvidence(raw,ownerUserId,now,evidenceTtlMs))return null;
 if(raw.kind!=="original"&&raw.kind!=="quote")return null;
 if(!isFresh(raw.createdAt,now,maxAgeMs)||typeof raw.text!=="string"||!raw.text.trim()||raw.text.length>25000)return null;
 const quotedPostId=raw.kind==="quote"&&validId(raw.quotedPostId)&&raw.quotedPostId!==raw.postId?raw.quotedPostId:null;
 if(raw.kind==="quote"&&!quotedPostId)return null;
 return Object.freeze({ownerUserId,verificationType:a.verificationType,isBlueVerified:a.isBlueVerified,verificationObservedAt:a.observedAt,following:r.following,relationshipEvidence:r.evidence,relationshipObservedAt:r.observedAt,postId:raw.postId,authorUserId:a.userId,handle:a.handle,text:raw.text,kind:raw.kind,quotedPostId,createdAt:raw.createdAt,eligibleUntil:Math.min(a.observedAt+evidenceTtlMs,r.observedAt+evidenceTtlMs,raw.createdAt+maxAgeMs),language:typeof raw.language==="string"&&/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(raw.language)?raw.language:null,followers:metric(a.followers),likes:metric(raw.likes),replies:metric(raw.replies),views:metric(raw.views),url:"https://x.com/"+a.handle+"/status/"+raw.postId});
}

export function selectFeed(candidates,now,{mode="latest",language=null,limit=30,maxPerAuthor=1,repliedIds=new Set()}={}){
 if(!Array.isArray(candidates)||!Number.isSafeInteger(now)||!["latest","opportunity"].includes(mode)||!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(maxPerAuthor)||maxPerAuthor<1||maxPerAuthor>3)throw Error("invalid_filter");
 const unique=new Map();
 for(const c of candidates){if(!c||!validId(c.postId)||!validId(c.authorUserId)||!Number.isSafeInteger(c.eligibleUntil)||c.eligibleUntil<now||repliedIds.has(c.postId)||language&&c.language!==language)continue; const previous=unique.get(c.postId);if(previous&&previous.authorUserId!==c.authorUserId)throw Error("conflicting_post_identity");if(!previous)unique.set(c.postId,c);}
 const score=c=>{const age=Math.max(5,(now-c.createdAt)/60000);return 30*Math.exp(-age/90)+Math.min(25,5*Math.log1p((c.views??0)/age))+((c.likes!==null&&c.replies!==null)?15*(c.likes+1)/(c.likes+1+4*(c.replies+1)):0);};
 const sorted=[...unique.values()].sort((a,b)=>(mode==="opportunity"?score(b)-score(a):0)||b.createdAt-a.createdAt||a.postId.localeCompare(b.postId));
 const counts=new Map(),out=[];
 for(const c of sorted){const n=counts.get(c.authorUserId)??0;if(n>=maxPerAuthor)continue;counts.set(c.authorUserId,n+1);out.push(c);if(out.length>=limit)break;}return out;
}

export function authorEvidence(raw,owner,now,ttl=900000){
 const a=raw?.author,r=raw?.relationship;
 return validId(owner)&&validId(a?.userId)&&a.userId!==owner&&a.verificationType==="blue"&&a.isBlueVerified===true&&isFresh(a.observedAt,now,ttl)&&r?.ownerUserId===owner&&r?.authorUserId===a.userId&&r.following===false&&r.evidence==="explicit_viewer_relationship"&&isFresh(r.observedAt,now,ttl);
}

export function revalidateCandidate(c,owner,now){
 if(c?.ownerUserId!==owner||!Number.isSafeInteger(c.eligibleUntil)||c.eligibleUntil<now)return null;
 const raw={postId:c.postId,author:{userId:c.authorUserId,handle:c.handle,verificationType:c.verificationType,isBlueVerified:c.isBlueVerified,observedAt:c.verificationObservedAt,followers:c.followers},relationship:{ownerUserId:c.ownerUserId,authorUserId:c.authorUserId,following:c.following,evidence:c.relationshipEvidence,observedAt:c.relationshipObservedAt},createdAt:c.createdAt,kind:c.kind,quotedPostId:c.quotedPostId,text:c.text,language:c.language,likes:c.likes,replies:c.replies,views:c.views};
 const v=normalizeCandidate(raw,owner,now);
 return v?Object.freeze({...v,eligibleUntil:Math.min(v.eligibleUntil,c.eligibleUntil)}):null;
}
