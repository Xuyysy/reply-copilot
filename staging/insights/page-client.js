// Untrusted page-world messages are display-only, never passed to extension
// storage, service worker, AI, navigation or account actions.
const TAG="xrh-insights-page-v2",TTL=120000;
const handle=v=>typeof v==="string"&&/^[a-z0-9_]{1,15}$/i.test(v)?v.toLowerCase():null;
const id=v=>typeof v==="string"&&/^\d{1,25}$/.test(v)?v:null;
const number=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const bool=v=>typeof v==="boolean"?v:null;
const date=v=>Number.isSafeInteger(v)&&v>=1142899200000&&v<=Date.now()+60000?v:null;
const kind=v=>["original","quote","reply","repost"].includes(v)?v:null;
export function createPageClient(win,onChange){
 const enabled=["https://x.com","https://twitter.com"].includes(win.location?.origin)&&typeof win.postMessage==="function";
 let owner=null,pending=null,users=new Map(),posts=new Map(),last=0,disposed=false,lastContent="",lastAt=0;
 const send=m=>{if(enabled)try{win.postMessage({tag:TAG,...m},win.location.origin);}catch{}};
 function clear(notify=true){owner=null;pending=null;users.clear();posts.clear();last=0;lastContent="";lastAt=0;if(notify)send({type:"stop"});}
 function request(who,handles,ids,settings){
  if(!enabled||disposed||!handle(who))return;
  if(owner!==who){clear();owner=who;}
  const now=Date.now();if(now-last<1500)return;last=now;
  const hs=[...new Set(handles.filter(handle))].slice(0,150),ps=[...new Set(ids.filter(id))].slice(0,150);
  if(!hs.length&&!ps.length)return;
  const nonce=win.crypto.randomUUID();pending={nonce,owner,hs:new Set(hs),ps:new Set(ps),at:now,settings:{relationships:settings.relationships===true,accounts:settings.accounts===true,posts:settings.posts===true}};
  send({type:"query",nonce,owner,handles:hs,ids:ps,...pending.settings});
 }
 function receive(e){
  if(disposed||!pending||e.source!==win||e.origin!==win.location.origin)return;
  const m=e.data,p=pending;if(m?.tag!==TAG||m.type!=="result"||m.nonce!==p.nonce||m.owner!==owner||p.owner!==owner||Date.now()-p.at>5000||!Array.isArray(m.users)||!Array.isArray(m.posts)||m.users.length>150||m.posts.length>150)return;
  pending=null;const u=new Map(),t=new Map();
  for(const r of m.users){if(!r||!p.hs.has(handle(r.handle))||(r.id!==null&&!id(r.id)))continue;const h=handle(r.handle);
   if(u.has(h)){u.set(h,null);continue;}
   u.set(h,{id:r.id,following:p.settings.relationships?bool(r.following):null,followsYou:p.settings.relationships?bool(r.followsYou):null,followers:p.settings.accounts?number(r.followers):null,followingCount:p.settings.accounts?number(r.followingCount):null,createdAt:p.settings.accounts?date(r.createdAt):null});}
  if(p.settings.posts)for(const r of m.posts){if(!r||!p.ps.has(id(r.id)))continue;if(t.has(r.id)){t.set(r.id,null);continue;}t.set(r.id,{kind:kind(r.kind),createdAt:date(r.createdAt),views:number(r.views),replies:number(r.replies),likes:number(r.likes),reposts:number(r.reposts),bookmarks:number(r.bookmarks)});}
  const content=JSON.stringify([[...u],[...t]]);users=u;posts=t;lastAt=Date.now();if(content!==lastContent){lastContent=content;onChange();}
 }
 if(enabled)win.addEventListener("message",receive);
 return {request,clear,user:h=>Date.now()-lastAt<=TTL?users.get(h)??null:null,post:k=>Date.now()-lastAt<=TTL?posts.get(k)??null:null,dispose(){disposed=true;clear();if(enabled)win.removeEventListener("message",receive);}};
}
