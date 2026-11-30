import {validId,normalizeCandidate,selectFeed,authorEvidence} from "./model.js";
// Injected provider only. No default network transport, no retries or bypass.
export async function collectDiscovery({provider,ownerUserId,plan,clock=Date.now,signal,maxPages=6,maxRowsPerPage=100,filterOptions={}}){
 if(!provider||typeof provider.identify!=="function"||typeof provider.readPage!=="function")throw Error("source_unavailable");
 if(!validId(ownerUserId)||!Array.isArray(plan)||plan.length<1||plan.length>6||!Number.isInteger(maxPages)||maxPages<1||maxPages>12||!Number.isInteger(maxRowsPerPage)||maxRowsPerPage<1||maxRowsPerPage>100)throw Error("invalid_context");
 const sources=plan.map(p=>{if(typeof p?.query!=="string"||p.query.length>400||p.sort!=="latest")throw Error("invalid_search_plan");return {query:p.query,cursor:null,seen:new Set(),terminal:false};});
 if(new Set(sources.map(x=>x.query)).size!==sources.length)throw Error("invalid_search_plan");
 const check=async()=>{if(signal?.aborted)throw Error("cancelled");const owner=await provider.identify({signal});if(signal?.aborted)throw Error("cancelled");if(owner!==ownerUserId)throw Error("identity_changed");};
 const accepted=new Map(),identities=new Map(),blockedAuthors=new Set();let pages=0,unknownOrRejected=0;
 await check();
 while(pages<maxPages&&sources.some(x=>!x.terminal)){
 for(const source of sources){if(pages>=maxPages)break;if(source.terminal)continue;
 await check();const page=await provider.readPage({ownerUserId,query:source.query,cursor:source.cursor,sort:"latest",signal});
 await check();
 if(page?.ownerUserId!==ownerUserId||page.query!==source.query||page.cursor!==source.cursor||!Array.isArray(page.records)||page.records.length>maxRowsPerPage||typeof page.terminal!=="boolean")throw Error("response_mismatch");
 const next=page.nextCursor;
 if(page.terminal?next!==null:typeof next!=="string"||!next.length||next.length>2048||next===source.cursor||source.seen.has(next))throw Error("invalid_pagination");
 const now=clock();
 for(const row of page.records){if(validId(row?.postId)&&validId(row?.author?.userId)){const prev=identities.get(row.postId);if(prev&&prev!==row.author.userId)throw Error("conflicting_post_identity");identities.set(row.postId,row.author.userId);}
 if(validId(row?.author?.userId)&&!authorEvidence(row,ownerUserId,now,filterOptions.evidenceTtlMs)){blockedAuthors.add(row.author.userId);for(const [id,old] of accepted)if(old.authorUserId===row.author.userId)accepted.delete(id);}
 const c=normalizeCandidate(row,ownerUserId,now,filterOptions);
 if(!c||blockedAuthors.has(c.authorUserId)){unknownOrRejected++;if(validId(row?.postId))accepted.delete(row.postId);continue;}
 accepted.set(c.postId,c);}
 pages++;source.terminal=page.terminal;if(!page.terminal){source.seen.add(next);source.cursor=next;}
 }}
 await check();
 const now=clock();
 return {ownerUserId,pages,unknownOrRejected,reason:sources.every(s=>s.terminal)?"source_exhausted":"page_limit",candidates:selectFeed([...accepted.values()],now,{...filterOptions,limit:100,maxPerAuthor:3}),checkpoints:sources.map(s=>({query:s.query,terminal:s.terminal,cursor:s.terminal?null:s.cursor}))};
}
