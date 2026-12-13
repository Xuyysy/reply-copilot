(()=>{"use strict";
 if(!["https://x.com","https://twitter.com"].includes(location.origin)||window.top!==window)return;
 const TAG="xrh-insights-page-v2",TTL=120000,LIMIT=500,MAX_BYTES=2000000;
 const allowed=new Set(["HomeTimeline","HomeLatestTimeline","SearchTimeline","TweetDetail","UserTweets","UserTweetsAndReplies","UserByScreenName","UserByRestId","Followers","Following","BlueVerifiedFollowers","UserOriginalsTimeline","UserRepliesTimeline","UserMedia"]);
 const rec=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
 const handle=v=>typeof v==="string"&&/^[a-z0-9_]{1,15}$/i.test(v)?v.toLowerCase():null;
 const id=v=>typeof v==="string"&&/^\d{1,25}$/.test(v)?v:null;
 const num=v=>{if(typeof v==="string"&&/^\d{1,15}$/.test(v))v=Number(v);return Number.isSafeInteger(v)&&v>=0?v:null;};
 const bool=v=>typeof v==="boolean"?v:null;
 const date=v=>{if(typeof v!=="string"||v.length>80)return null;const n=Date.parse(v);return Number.isFinite(n)&&n>=1142899200000&&n<=Date.now()+60000?n:null;};
 const agree=(...a)=>{const s=new Set(a.filter(v=>v!==null&&v!==undefined));return s.size===1?[...s][0]:null;};
 function user(v,fallbackId=null,local=false){
  if(!rec(v)||v.__typename&&v.__typename!=="User")return null;
  const c=v.core??{},l=v.legacy??{},r=v.relationship_perspectives??{},n=v.relationship_counts??{};
  const h=agree(handle(c.screen_name),handle(l.screen_name),handle(v.screen_name)),ids=[id(v.rest_id),id(l.id_str),id(v.id_str),id(fallbackId)].filter(Boolean),uid=agree(...ids);
  if(!h||(!uid&&(!local||ids.length>0)))return null;
  const row={handle:h,id:uid,following:agree(bool(r.following),bool(l.following),bool(v.following)),followsYou:agree(bool(r.followed_by),bool(l.followed_by),bool(v.followed_by)),followers:agree(num(n.followers),num(l.followers_count),num(v.followers_count)),followingCount:agree(num(n.following),num(l.friends_count),num(v.friends_count)),createdAt:agree(date(c.created_at),date(l.created_at),date(v.created_at))};
  return Object.keys(row).some(k=>!["handle","id"].includes(k)&&row[k]!==null)?row:null;
 }
 // Narrow public post-type evidence from the existing allowlisted loaded
 // Tweet row. Missing root or quote flag does not prove originality.
 function tweetKind(v,l,tid){
  const fields=[v,l,v.core??{}];
  if(fields.some(x=>rec(x.retweeted_status_result)||id(x.retweeted_status_id_str)||id(x.retweeted_status_id)))return "repost";
  if(fields.some(x=>id(x.in_reply_to_status_id_str)||id(x.in_reply_to_status_id)||id(x.in_reply_to_user_id_str)||id(x.in_reply_to_user_id)))return "reply";
  const conversations=fields.flatMap(x=>[id(x.conversation_id_str),id(x.conversation_id)]).filter(Boolean);
  if(conversations.some(x=>x!==tid))return "reply";
  if(fields.some(x=>x.is_quote_status===true||rec(x.quoted_status_result)||id(x.quoted_status_id_str)||id(x.quoted_status_id)))return "quote";
  return conversations.length>0&&conversations.every(x=>x===tid)&&fields.some(x=>x.is_quote_status===false)?"original":null;
 }
 function tweet(v){if(!rec(v)||v.__typename!=="Tweet")return null;const l=v.legacy??{},c=v.counts??{},tid=agree(id(v.rest_id),id(l.id_str));if(!tid)return null;
  return {id:tid,kind:tweetKind(v,l,tid),createdAt:agree(date(l.created_at),date(v.core?.created_at),date(v.created_at)),views:agree(num(v.views?.count),num(c.view_count)),replies:agree(num(l.reply_count),num(c.reply_count)),likes:agree(num(l.favorite_count),num(c.favorite_count)),reposts:agree(num(l.retweet_count),num(c.retweet_count)),bookmarks:agree(num(l.bookmark_count),num(c.bookmark_count))};
 }
 // Known public timeline wrappers only. No raw payloads leave this world.
 const keys=["data","user","user_result","user_results","result","results","tweet","tweet_results","tweetResult","core","timeline","timeline_v2","timelineV2","instructions","entries","entry","content","item","itemContent","items","moduleItems","home","home_timeline_urt","search_by_raw_query","search_timeline","threaded_conversation_with_injections_v2","tweets","legacy","retweeted_status_result","quoted_status_result"];
 function harvest(root,addU,addP,limit=10000,local=false){
  const seen=new Set(),stack=[[root,0]];
  while(stack.length&&limit-->0){const [v,d]=stack.pop();if(!v||typeof v!=="object"||d>30||seen.has(v))continue;seen.add(v);
   if(Array.isArray(v)){for(let i=Math.min(v.length,1500)-1;i>=0;i--)stack.push([v[i],d+1]);continue;}
   const u=user(v,null,local);if(u){addU(u);continue;}const p=tweet(v);if(p)addP(p);
   for(const k of keys)if(Object.hasOwn(v,k)&&v[k]&&typeof v[k]==="object")stack.push([v[k],d+1]);
  }
 }
 function viewer(){const h=new Set();for(const a of document.querySelectorAll('[data-testid="AppTabBar_Profile_Link"][href]')){try{const u=new URL(a.getAttribute("href"),location.origin);if(u.origin===location.origin&&/^\/[a-z0-9_]{1,15}\/?$/i.test(u.pathname))h.add(handle(u.pathname.split("/")[1]));}catch{}}if(h.size===1)return [...h][0];if(h.size>1)return null;
  const labels=new Set(["profile","个人资料","個人資料","プロフィール"]);for(const a of document.querySelectorAll('nav a[aria-label][href]')){if(!labels.has((a.getAttribute("aria-label")??"").normalize("NFKC").trim().toLowerCase())||a.closest('[hidden],[aria-hidden="true"],[inert]'))continue;try{const u=new URL(a.getAttribute("href"),location.origin);if(u.origin===location.origin&&/^\/[a-z0-9_]{1,15}\/?$/i.test(u.pathname))h.add(handle(u.pathname.split("/")[1]));}catch{}}return h.size===1?[...h][0]:null;}
 let active=false,owner=null,initialOwner=null,ownerChanged=false,generation=0,lastQuery=0,mode={},users=new Map(),posts=new Map(),hooks=null,xhrMeta=new WeakMap();
 let routerCache=null,routerMain=null,routerRetryAt=0;
 function clear(next){generation++;users.clear();posts.clear();owner=next;routerCache=null;routerMain=null;routerRetryAt=0;}
 function checkOwner(){const v=viewer();if(v!==owner){clear(v);if(initialOwner===null&&v)initialOwner=v;else if(v&&v!==initialOwner)ownerChanged=true;}return v;}
 function trim(map){const now=Date.now();for(const [k,v] of map)if(now-v.at>TTL)map.delete(k);while(map.size>LIMIT)map.delete(map.keys().next().value);}
 function put(map,key,row){map.delete(key);map.set(key,{...row,at:Date.now()});trim(map);}
 function valid(g,who){return active&&who!==null&&who===checkOwner()&&g===generation;}
 // Merge fragments only within one observation. Explicit false/zero are facts.
 // A conflicting stable identity invalidates the handle; a conflicting field
 // remains unknown for the rest of the snapshot, even after another fragment.
 const userFields=["following","followsYou","followers","followingCount","createdAt"],postFields=["createdAt","views","replies","likes","reposts","bookmarks","kind"];
 function collector(fields,keyOf){
  const rows=new Map(),conflicts=new Map(),invalid=new Set();
  return {add(row){
   const key=keyOf(row);if(invalid.has(key))return;
   const old=rows.get(key);
   if(!old){rows.set(key,{...row});return;}
   if(old.id&&row.id&&old.id!==row.id){rows.delete(key);invalid.add(key);return;}
   if(!old.id&&row.id)old.id=row.id;
   const bad=conflicts.get(key)??new Set();conflicts.set(key,bad);
   for(const k of fields){if(bad.has(k)||row[k]==null)continue;if(old[k]==null)old[k]=row[k];else if(old[k]!==row[k]){old[k]=null;bad.add(k);}}
  },rows,invalid};
 }
 function ingest(value,g,who){
  if(replyBusy()||!valid(g,who))return;const u=collector(userFields,r=>r.handle),p=collector(postFields,r=>r.id);
  harvest(value,r=>{if(mode.accounts||mode.relationships)u.add(r);},r=>{if(mode.posts)p.add(r);});
  for(const key of u.invalid)users.delete(key);
  for(const [key,row] of u.rows)put(users,key,row);
  for(const [key,row] of p.rows)put(posts,key,row);
 }
 function match(input){try{const raw=typeof input==="string"?input:input instanceof URL?input.href:input instanceof Request?input.url:null;if(!raw)return false;const u=new URL(raw,location.origin);return u.origin===location.origin&&/^\/i\/api\/graphql\/[^/]+\/[^/]+$/.test(u.pathname)&&allowed.has(u.pathname.split("/").pop());}catch{return false;}}
 async function readResponse(res,g,who){
  if(!valid(g,who)||!res.ok||!res.headers.get("content-type")?.includes("json")||Number(res.headers.get("content-length")||0)>MAX_BYTES)return;
  let reader;try{reader=res.clone().body?.getReader();if(!reader)return;const decoder=new TextDecoder();let body="",bytes=0;
   while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES||!valid(g,who)){void reader.cancel().catch(()=>{});return;}body+=decoder.decode(value,{stream:true});}
   body+=decoder.decode();if(!replyBusy()&&valid(g,who))ingest(JSON.parse(body),g,who);
  }catch{}finally{try{reader?.releaseLock();}catch{}}
 }
 function hook(){if(hooks)return;const fetch0=window.fetch,open0=XMLHttpRequest.prototype.open,send0=XMLHttpRequest.prototype.send;
  const f=function(...args){let who=null,g=generation;try{if(active&&match(args[0])){who=checkOwner();g=generation;}}catch{}const p=Reflect.apply(fetch0,this,args);if(who)void p.then(r=>readResponse(r,g,who),()=>{}).catch(()=>{});return p;};
  const o=function(...args){const result=Reflect.apply(open0,this,args);try{if(active&&match(args[1]))xhrMeta.set(this,true);else xhrMeta.delete(this);}catch{}return result;};
  const s=function(...args){try{if(active&&xhrMeta.has(this)){const who=checkOwner(),g=generation;if(who)this.addEventListener("load",()=>{if(replyBusy()||!valid(g,who)||this.status<200||this.status>=300)return;try{if((this.responseType===""||this.responseType==="text")&&this.responseText.length<=MAX_BYTES)ingest(JSON.parse(this.responseText),g,who);else if(this.responseType==="json")ingest(this.response,g,who);}catch{}},{once:true});}}catch{}return Reflect.apply(send0,this,args);};
  hooks={fetch0,open0,send0,f,o,s};window.fetch=f;XMLHttpRequest.prototype.open=o;XMLHttpRequest.prototype.send=s;
 }
 function unhook(){if(!hooks)return;const {fetch0,open0,send0,f,o,s}=hooks;if(window.fetch===f)window.fetch=fetch0;if(XMLHttpRequest.prototype.open===o)XMLHttpRequest.prototype.open=open0;if(XMLHttpRequest.prototype.send===s)XMLHttpRequest.prototype.send=send0;hooks=null;xhrMeta=new WeakMap();}
 // Narrow mounted-component snapshots and Relay User records; never query,
 // subscribe, export the store, or scan private-message/session objects.
 const property=(v,p)=>{if(!v)return null;const k=Object.getOwnPropertyNames(v).find(k=>k.startsWith(p));return k?Object.getOwnPropertyDescriptor(v,k)?.value:null;};
 // Modern X can mount the Relay provider above the local timeline fiber
 // after hydration on a full reload. Only inspect named router providers;
 // never navigate, subscribe or export the store. Bound all discovery.
 function routeSource(){
  if(!owner||ownerChanged||!/^\/(?:home\/?|search\/?|[A-Za-z0-9_]{1,15}(?:\/status\/\d+)?\/?)$/.test(location.pathname))return null;
  if(/^(?:\/messages|\/chat|\/i\/chat|\/settings)\b/.test(location.pathname))return null;
  const main=document.querySelector("main");
  if(!document.documentElement?.dataset?.appVersion&&!document.querySelector('[role="link"][data-href*="/status/"],article [data-engagement-action]'))return null;
  const sourceFor=r=>{try{
   const c=r?.options?.context;
   if(handle(c?.viewerScreenName)!==owner||typeof c.relayEnvironment?.getStore!=="function")return null;
   const src=c.relayEnvironment.getStore()?.getSource?.();
   return typeof src?.get==="function"?src:null;
  }catch{return null;}};
  const cached=routerMain===main?sourceFor(routerCache):null;if(cached)return cached;
  routerCache=null;routerMain=main;const now=Date.now();if(now<routerRetryAt)return null;routerRetryAt=now+1500;
  const roots=[],seen=new Set();
  const provider=n=>{for(const r of [n?.memoizedProps?.router,n?.memoizedProps?.value]){
   const src=sourceFor(r);if(src){routerCache=r;return src;}
  }return null;};
  for(const el of [main,document.querySelector("article"),document]){
   let f=property(el,"__reactFiber$")||property(el,"__reactContainer$");
   for(let i=0;i<64&&rec(f)&&!seen.has(f);i++,f=f.return){
    seen.add(f);const src=provider(f);if(src)return src;
    if(f.stateNode?.current)roots.push(f.stateNode.current);
    if(!f.return)roots.push(f);
   }
  }
  // Breadth-first visits providers near the root before feed children.
  const queued=new Set(roots),queue=[...queued];
  for(let i=0;i<512&&i<queue.length;i++){
   const n=queue[i];if(!rec(n))continue;
   const src=provider(n);if(src)return src;
   for(const k of [n.child,n.sibling])if(rec(k)&&!queued.has(k)&&queue.length<512){queued.add(k);queue.push(k);}
  }
  return null;
 }
 function pageRows(wanted,postIds){
  const u=collector(userFields,r=>r.handle),p=collector(postFields,r=>r.id),seen=new Set(),sources=new Set();let nodes=900,records=2500;
  const addU=r=>{if(wanted.has(r.handle))u.add(r);},addP=r=>{if(postIds.has(r.id))p.add(r);};
  const inspect=v=>harvest(v,addU,addP,120,true);
  // Direct canonical Tweet lookup avoids enumerating the entire store on
  // the common path. Only requested posts and their linked authors are read.
  function readTweet(src,r,tid){
   if(r?.__typename!=="Tweet"||id(r.rest_id)!==tid)return;
   const linked=v=>rec(v)&&typeof v.__ref==="string"?src.get(v.__ref):v;
   if(mode.posts){const row=tweet({__typename:"Tweet",rest_id:r.rest_id,created_at:r.created_at,core:linked(r.core),legacy:linked(r.legacy),views:linked(r.views),counts:linked(r.counts),conversation_id_str:r.conversation_id_str,conversation_id:r.conversation_id,is_quote_status:r.is_quote_status,in_reply_to_status_id_str:r.in_reply_to_status_id_str,in_reply_to_status_id:r.in_reply_to_status_id,in_reply_to_user_id_str:r.in_reply_to_user_id_str,in_reply_to_user_id:r.in_reply_to_user_id,retweeted_status_id_str:r.retweeted_status_id_str,retweeted_status_id:r.retweeted_status_id,retweeted_status_result:r.retweeted_status_result,quoted_status_id_str:r.quoted_status_id_str,quoted_status_id:r.quoted_status_id,quoted_status_result:r.quoted_status_result});if(row)addP(row);}
   if(!wanted.size)return;
   const core=linked(r.core),results=linked(core?.user_results),result=linked(results?.result),author=linked(result?.user)||result;
   if(author?.__typename!=="User")return;
   const row=user({__typename:"User",rest_id:author.rest_id,id_str:author.id_str,core:linked(author.core),legacy:linked(author.legacy),relationship_counts:linked(author.relationship_counts),relationship_perspectives:linked(author.relationship_perspectives)},null,true);
   if(row)addU(row);
  }
  function readDirect(src){
   if(!src)return;
   for(const tid of postIds){try{
    const r=src.get(btoa("Tweet:"+tid));
    if(r?.__typename==="Tweet"&&id(r.rest_id)===tid)readTweet(src,r,tid);
   }catch{}}
  }
  const globalSource=routeSource();
  readDirect(globalSource);
  const complete=()=>[...wanted].every(h=>{const r=u.rows.get(h);return r&&(!mode.relationships||r.following!==null&&r.followsYou!==null)&&(!mode.accounts||r.followers!==null);})&&(!mode.posts||[...postIds].every(t=>{const r=p.rows.get(t);return r&&r.views!==null&&r.replies!==null&&r.likes!==null&&r.reposts!==null&&r.bookmarks!==null;}));
  if(globalSource&&complete())return {u:u.rows,p:p.rows,invalid:u.invalid};
  function relay(env){if(!rec(env)||typeof env.getStore!=="function"||records<=0)return;try{const src=env.getStore()?.getSource?.();if(!src||sources.has(src))return;sources.add(src);const ids=src.getRecordIDs?.();if(!Array.isArray(ids))return;const linked=v=>rec(v)&&typeof v.__ref==="string"?src.get(v.__ref):v;
   if(src!==globalSource)readDirect(src);
   for(const key of ids){if(records--<=0)break;if(typeof key!=="string")continue;const r=src.get(key);
    if(r?.__typename==="Tweet"&&postIds.has(id(r.rest_id))){
     readTweet(src,r,id(r.rest_id));continue;
    }
    if(r?.__typename!=="User"||!wanted.size)continue;const row=user({__typename:"User",rest_id:r.rest_id,id_str:r.id_str,core:linked(r.core),legacy:linked(r.legacy),relationship_counts:linked(r.relationship_counts),relationship_perspectives:linked(r.relationship_perspectives)},key.match(/^(?:user:)?(\d+)$/i)?.[1]??null,true);if(row)addU(row);}
  }catch{}}
  // Nonstandard record keys can fall back to the existing shared bound.
  if(globalSource&&!complete())relay({getStore:()=>({getSource:()=>globalSource})});
  if(globalSource&&complete())return {u:u.rows,p:p.rows,invalid:u.invalid};
  function fiber(v){for(let i=0;i<14&&rec(v)&&nodes>0&&!seen.has(v);i++,v=v.return){seen.add(v);nodes--;inspect(v.memoizedProps);let h=v.memoizedState;for(let j=0;j<12&&rec(h);j++,h=h.next){const state=h.memoizedState;if(rec(state?.snapshot)){inspect(state.snapshot.data);relay(state.environment);}}}}
  for(const root of [...document.querySelectorAll('article,[data-testid="UserCell"],[data-testid="HoverCard"],[data-testid="UserName"]')].slice(0,80)){
   if(nodes<=0)break;inspect(property(root,"__reactProps$"));fiber(property(root,"__reactFiber$"));
   for(const el of [...root.querySelectorAll('[data-testid="User-Name"],a[href],time')].slice(0,10)){if(nodes<=0)break;inspect(property(el,"__reactProps$"));fiber(property(el,"__reactFiber$"));}
  }
  // Legacy Redux: inspect only entities.users, not the entire state.
  try{const root=document.querySelector("#react-root")?.firstElementChild;let v=property(root,"__reactProps$");for(let i=0;i<8&&rec(v);i++){if(typeof v.store?.getState==="function"){const bag=v.store.getState()?.entities?.users;const rows=bag?.entities??bag;if(rec(rows))for(const k of Object.keys(rows).slice(0,2500)){const row=user(rows[k],k.match(/^\d+$/)?.[0]??null,true);if(row)addU(row);}break;}v=v.props??v.children;}}catch{}
  return {u:u.rows,p:p.rows,invalid:u.invalid};
 }
 const select=(map,keys)=>[...keys].map(k=>map.get(k)).filter(Boolean);
 function replyBusy(){return location.pathname==="/compose/post"||Boolean(document.querySelector('[role="dialog"] [data-media-upload-dropzone] form,[role="dialog"] [data-testid="tweetTextarea_0"],[role="dialog"] [contenteditable="true"][role="textbox"]'));}
 function publish(m){if(replyBusy())return;const who=checkOwner();if(!who||m.owner!==who)return;
  const now=Date.now();if(now-lastQuery<500)return;lastQuery=now;trim(users);trim(posts);
  const wanted=new Set(m.handles.slice(0,150).map(handle).filter(Boolean)),ids=new Set(m.ids.slice(0,150).map(id).filter(Boolean));
  // After account switch, ignore potentially stale component store for this page.
  const page=!ownerChanged&&who===initialOwner?pageRows(wanted,ids):{u:new Map(),p:new Map(),invalid:new Set()};
  const merge=(a,b)=>{const out={...a};for(const [k,v] of Object.entries(b??{}))if(v!==null&&v!==undefined)out[k]=v;return out;};
  const u=[...wanted].map(k=>{const cached=users.get(k),local=page.u.get(k);if(page.invalid.has(k)||(!cached&&!local))return null;if(cached&&local&&cached.id&&local.id&&cached.id!==local.id)return null;return merge(local,cached);}).filter(Boolean);
  const p=[...ids].map(k=>{const cached=posts.get(k),local=page.p.get(k);if(!cached&&!local)return null;const row=merge(local,cached);if(cached?.kind&&local?.kind&&cached.kind!==local.kind)row.kind=null;return row;}).filter(Boolean);
  // Only enabled fields, only requested visible identities. Not a privileged channel.
  window.postMessage({tag:TAG,type:"result",nonce:m.nonce,owner:who,users:u.map(r=>({handle:r.handle,id:r.id,...(mode.relationships?{following:r.following??null,followsYou:r.followsYou??null}:{}),...(mode.accounts?{followers:r.followers??null,followingCount:r.followingCount??null,createdAt:r.createdAt??null}:{})})),posts:mode.posts?p.map(({at,...r})=>r):[]},location.origin);
 }
 window.addEventListener("message",e=>{const m=e.data;if(e.source!==window||e.origin!==location.origin||m?.tag!==TAG)return;
  if(m.type==="stop"){active=false;clear(null);unhook();return;}
  if(m.type==="query"&&typeof m.nonce==="string"&&m.nonce.length<=80&&Array.isArray(m.handles)&&Array.isArray(m.ids)&&m.handles.length<=150&&m.ids.length<=150&&handle(m.owner)===viewer()){
   const next={relationships:m.relationships===true,accounts:m.accounts===true,posts:m.posts===true};
   if(!Object.values(next).some(Boolean))return;
   if(JSON.stringify(next)!==JSON.stringify(mode)){clear(m.owner);mode=next;}active=true;checkOwner();if(initialOwner===null)initialOwner=owner;hook();try{publish(m);}catch{}
  }
 });
 window.addEventListener("pagehide",()=>{active=false;clear(null);unhook();});
})();