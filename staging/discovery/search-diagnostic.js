import {decodeSearchPage,assessSearchEvidence} from "./search-response.js";
// Test-only observer of explicitly requested native browser responses. No requests,
// credentials, HAR export, raw-body persistence or product feed integration.
const MAX_BYTES=2*1024*1024,WINDOW_MS=90000;
const origins=new Set(["https://x.com","https://twitter.com","https://www.x.com","https://www.twitter.com"]);
function parse(url){try{const u=new URL(url);return origins.has(u.origin)&&!u.username&&!u.password?u:null;}catch{return null;}}
export function matchSearchRequest(request,expectedQuery){
 if(request?.method!=="GET"||typeof request.url!=="string"||request.url.length>32768)return null;
 const u=parse(request.url);if(!u||!/^\/i\/api\/graphql\/[A-Za-z0-9_-]{8,100}\/SearchTimeline$/.test(u.pathname)||u.searchParams.getAll("variables").length!==1)return null;
 let v;try{v=JSON.parse(u.searchParams.get("variables"));}catch{return null;}
 if(!v||v.rawQuery!==expectedQuery)return null;
 if(v.product!=="Latest")return {latest:false};
 const cursor=v.cursor??null;
 if(cursor!==null&&(typeof cursor!=="string"||!cursor.length||cursor.length>2048))return null;
 return {latest:true,cursor};
}
function sameSearchPage(url,query){const u=parse(url);return u?.pathname==="/search"&&u.searchParams.get("q")===query&&u.searchParams.get("f")==="live";}
function summarize(body,context){
 const page=decodeSearchPage(body,context),hypothesis=decodeSearchPage(body,{...context,individualWithoutType:true});
 const evidence=assessSearchEvidence(body,context),languages={zh:0,en:0,other:0,unknown:0},fresh={zh:0,en:0,other:0,unknown:0};
 for(const row of hypothesis.records){
  if(row.author.verificationType!=="blue"||row.relationship.following!==false)continue;
  const key=row.language==="zh"?"zh":row.language==="en"?"en":!row.language||["und","zxx"].includes(row.language)?"unknown":"other";
  languages[key]++;if(Number.isSafeInteger(row.createdAt)&&row.createdAt<=context.observedAt&&context.observedAt-row.createdAt<=10800000)fresh[key]++;
 }
 return {nextCursor:page.nextCursor,terminal:page.terminal,summary:{counts:evidence.counts,hypotheticalLanguages:languages,hypotheticalFresh3h:fresh,hasNext:page.nextCursor!==null,terminal:page.terminal}};
}
export function createDiscoverySearchDiagnostic({network,notify,clock=Date.now,schedule=(f,ms)=>setTimeout(f,ms),unschedule=id=>clearTimeout(id)}){
 let active=null;
 function report(s,phase,reason){notify({phase,reason,pages:s.pages.slice(),nonLatestMatches:s.nonLatest,ownerVerified:false,badgeVerified:false,historyComplete:false});}
 function finish(s,phase,reason){if(active!==s)return;active=null;network.onRequestFinished.removeListener(s.listener);network.onNavigated.removeListener(s.navigate);if(s.timer!==null)unschedule(s.timer);report(s,phase,reason);}
 function stop(reason="stopped"){if(active)finish(active,"stopped",reason);}
 function start({query,maxPages=1,authorized=false}={}){
  if(active||authorized!==true||typeof query!=="string"||!query.trim()||query.length>400||![1,2].includes(maxPages))throw Error("invalid_context");
  const s={query:query.trim(),maxPages,pages:[],nonLatest:0,cursor:null,seen:new Set(),busy:false,deadline:clock()+WINDOW_MS,timer:null};active=s;
  s.navigate=url=>{if(s.pages.length||!sameSearchPage(url,s.query))stop("navigation");};
  s.listener=entry=>{
   if(active!==s)return;
   if(clock()>=s.deadline){stop("timeout");return;}
   const match=matchSearchRequest(entry?.request,s.query);if(!match)return;
   if(!match.latest){s.nonLatest++;return;}
   if(match.cursor!==s.cursor||s.busy)return;
   const reject=reason=>finish(s,"rejected",reason),status=entry.response?.status;
   if(status!==200){reject(({401:"unauthenticated",403:"forbidden",429:"rate_limited"})[status]??"source_error");return;}
   if(entry.response?.content?.size>MAX_BYTES||typeof entry.getContent!=="function"){reject("body_unavailable");return;}
   s.busy=true;
   try{entry.getContent((body,encoding)=>{
    if(active!==s)return;
    if(clock()>=s.deadline){stop("timeout");return;}
    if(encoding||typeof body!=="string"||!body.length||body.length>MAX_BYTES||new TextEncoder().encode(body).length>MAX_BYTES){reject("invalid_body");return;}
    try{
     // Synthetic viewer sentinel is never accepted as account identity.
     const result=summarize(JSON.parse(body),{ownerUserId:"1",query:s.query,cursor:s.cursor,observedAt:clock()});
     if(result.nextCursor!==null&&s.seen.has(result.nextCursor)){reject("invalid_pagination");return;}
     s.pages.push(result.summary);
     if(result.terminal||s.pages.length===s.maxPages){finish(s,"complete",result.terminal?"explicit_terminal":"sample_limit");return;}
     s.cursor=result.nextCursor;s.seen.add(s.cursor);s.busy=false;report(s,"progress","await_next_native_page");
    }catch{reject("schema_changed");}
   });}catch{reject("body_unavailable");}
  };
  try{network.onRequestFinished.addListener(s.listener);network.onNavigated.addListener(s.navigate);s.timer=schedule(()=>stop("timeout"),WINDOW_MS);}
  catch{finish(s,"rejected","devtools_unavailable");return;}
  report(s,"waiting","await_native_latest");
 }
 return {start,stop,get active(){return active!==null;}};
}
