// Minimal independent Userscripts UI. Shared auth/credits remain in the session.
// Source-only Staging acceptance candidate, not a release.
export const warning="[TEST DRAFT — DO NOT SEND] ";
export async function autoDraft({session,post,requestId,isCurrent,isEmpty,present,insert}){
 const v=session.view();
 const eligible=()=>isCurrent()&&isEmpty();
 if(v.auth.status!=="connected"||v.busy||v.blocked||v.recoveryRequired||!eligible())return false;
 await session.generate({requestId,sourceText:post.sourceText,sourceUrl:post.sourceUrl,replyStyle:"natural-friendly"},async result=>{
  if(!eligible())return false;
  return await present(result)===true&&eligible();
 });
 if(!eligible()||!session.view().result?.replyEligible)return false;
 let inserted=false;
 await session.useCandidate(result=>{
  if(eligible())inserted=insert(warning+result.replies[result.defaultStyle])===true;
 });
 return inserted;
}
export function startMinimal({session,api,gm,location=window.location}){
 const A=api.composerAdapter, selector='[data-testid="tweetTextarea_0"][contenteditable="true"],textarea[data-testid="tweetTextarea_0"][aria-label]';
 const hidden='[hidden],[inert],[aria-hidden="true"]',quote='[data-slot="embedded-tweet-frame"],[data-testid="quoteTweet"],[data-testid="card.wrapper"]';
 const visible=n=>!!(n?.isConnected&&!n.closest(hidden)&&n.getClientRects().length&&getComputedStyle(n).visibility!=="hidden");
 const editors=()=>[...document.querySelectorAll(selector)].filter(e=>visible(e)&&!e.closest("article,"+quote)&&!e.disabled&&!e.readOnly&&e.getAttribute("aria-disabled")!=="true"&&e.getAttribute("aria-readonly")!=="true");
 const route=()=>{const u=new URL(location.href),ids=u.searchParams.getAll("in_reply_to"),compose=["/compose/post","/compose/tweet"].includes(u.pathname);return {compose,id:ids.length===1?ids[0]:null,invalid:ids.length>1||ids.some(id=>!/^\d+$/.test(id))||u.searchParams.has("quote")||u.searchParams.has("quote_tweet_id")||!!u.hash};};
 let active=null,init=null;
 function scope(s,e){
  const r=route(),dialog=e.closest('[role="dialog"]'),root=dialog|| (r.compose?e.closest('[data-testid="primaryColumn"],main'):null);
  if(!root||!visible(root)||r.invalid||(r.id&&r.id!==s.post.statusId)||(!r.compose&&location.href!==s.url))return null;
  let matched=r.id===s.post.statusId;
  for(const a of root.querySelectorAll("article")){
   if(!visible(a)||a.closest(quote)||a.parentElement?.closest("article")||!(a.compareDocumentPosition(e)&4))continue;
   if(api.postExtractor.postIdentity(a)?.statusId!==s.post.statusId)return null;
   matched=true;
  }
  return matched?root:null;
 }
 function hasMedia(s){
  return [...s.root.querySelectorAll('input[type="file"],[data-testid="attachments"],[data-testid="mediaPreview"],img[src^="blob:"],video[src^="blob:"],img[src*="pbs.twimg.com/media/"],[data-slot="embedded-tweet-frame"]')].some(n=>{
   if(n.closest("[data-rc-minimal]"))return false;
   if(n.localName==="input")return !!n.files?.length;
   if(!visible(n)||n.matches('[data-testid="attachments"]')&&!n.children.length)return false;
   const a=n.closest("article");return !(a&&!a.contains(s.editor)&&(a.compareDocumentPosition(s.editor)&4));
  });
 }
 function current(s,focus=false){
  return active===s&&document.visibilityState==="visible"&&document.hasFocus()&&location.href===s.boundUrl&&scope(s,s.editor)===s.root&&editors().filter(e=>!s.baseline.has(e)).length===1&&editors().includes(s.editor)&&!hasMedia(s)&&(!focus||document.activeElement===s.editor);
 }
 function stop(){
  const s=active;active=null;if(!s)return;
  clearTimeout(s.timer);s.observer.disconnect();s.host?.remove();
  if(s.editor)session.setEditor(null);
 }
 function label(s,text){if(active===s&&s.status)s.status.textContent=text;}
 function show(s){
  if(active!==s||!s.host?.isConnected)return;
  const v=session.view(),a=v.auth;s.actions.replaceChildren();
  if(v.blocked){label(s,"会话异常，请重新打开页面");return;}
  const button=(text,fn)=>{
   const b=document.createElement("button");b.type="button";b.textContent=text;b.disabled=s.busy||v.busy;
   b.addEventListener("mousedown",e=>e.preventDefault());
   b.addEventListener("click",e=>{e.stopPropagation();if(e.isTrusted&&active===s&&!s.busy)void action(s,fn);});s.actions.append(b);
  };
  if(a.status==="identity-review")button("确认账号 "+(a.accountLabel||""),()=>session.confirmIdentity(a.ownerId));
  else if(a.status==="pending"){
   if(a.deviceCode&&a.verificationUrl){const link=document.createElement("a");link.href=a.verificationUrl;link.target="_blank";link.rel="noopener noreferrer";link.textContent="授权 · "+a.deviceCode;s.actions.append(link);}
   button("检查授权",()=>session.pollBinding());
  }else if(a.status==="exchange-outcome-unknown")button("恢复授权",()=>session.retryExchange());
  else if(["idle","expired","cancelled"].includes(a.status))button("绑定账号",()=>session.beginBinding());
  else if(a.status==="connected"&&v.recoveryRequired)button("恢复上一条结算",()=>session.recoverSettlement());
  else if(a.status==="connected"&&!s.started&&!s.touched)button("生成回复",()=>{});
  if(a.status==="connected"&&!v.recoveryRequired&&v.result?.replyEligible)button("复制回复",()=>session.useCandidate(result=>gm.setClipboard(warning+result.replies[result.defaultStyle],"text")));
  if(a.status==="connected"&&!v.recoveryRequired)button("退出",()=>session.logout());
 }
 async function action(s,fn){
  if(!current(s))return;s.busy=true;show(s);
  try{await fn();if(active!==s)return;label(s,"就绪");}
  catch{label(s,"操作未完成，请检查账号或结算");}
  finally{if(active===s){s.busy=false;show(s);maybeGenerate(s);}}
 }
 function mount(s){
  const anchor=s.editor.parentElement;
  if(!anchor||anchor===s.root||anchor.closest('[contenteditable="true"]'))return false;
  const host=document.createElement("div");host.setAttribute("data-rc-minimal","");host.setAttribute("data-zane-reply-copilot","");
  host.style.cssText="display:block;width:100%;box-sizing:border-box;margin:4px 0";
  const sh=host.attachShadow({mode:"closed"}),style=document.createElement("style");
  style.textContent=":host{font:13px system-ui;color:inherit}.bar{border:1px solid #87939c66;border-radius:8px;padding:6px;overflow-wrap:anywhere}.actions{display:flex;gap:4px;flex-wrap:wrap}button,a{font:inherit;color:inherit;padding:6px;min-height:36px;box-sizing:border-box}";
  const bar=document.createElement("div");bar.className="bar";s.status=document.createElement("div");s.status.setAttribute("role","status");s.status.textContent="X Reply Helper · 初始化";s.actions=document.createElement("div");s.actions.className="actions";
  bar.append(s.status,s.actions);sh.append(style,bar);anchor.after(host);s.host=host;s.shadow=sh;return true;
 }
 const empty=s=>!s.touched&&!A.hasContent(s.editor);
 async function present(s,result){
  if(!current(s,true)||!empty(s)||!s.host.isConnected)return false;
  label(s,result.recommendation==="reply"?warning+result.replies[result.defaultStyle]:"当前建议："+result.reason);
  return new Promise(resolve=>{
   let frame=0,count=0,done=false;
   const finish=ok=>{if(done)return;done=true;clearTimeout(timeout);cancelAnimationFrame(frame);resolve(ok);};
   const timeout=setTimeout(()=>finish(false),8000);
   function check(){
    if(!current(s,true)||!empty(s)||!s.host.isConnected){finish(false);return;}
    const r=s.status.getBoundingClientRect(),v=window.visualViewport,left=v?.offsetLeft||0,top=v?.offsetTop||0;
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    const shown=visible(s.status)&&r.width>0&&r.height>0&&r.left>=left&&r.top>=top&&r.right<=left+(v?.width||window.innerWidth)&&r.bottom<=top+(v?.height||window.innerHeight)&&hit===s.host;
    count=shown?count+1:0;if(count>=2){finish(true);return;}frame=requestAnimationFrame(check);
   }
   frame=requestAnimationFrame(check);
  });
 }
 async function maybeGenerate(s){
  if(active!==s||!s.ready||s.started||s.busy||!current(s,true)||!empty(s))return;
  const v=session.view();if(v.auth.status!=="connected"||v.busy||v.blocked||v.recoveryRequired)return;
  s.started=true;s.busy=true;show(s);label(s,"正在生成…");
  const requestId=crypto.randomUUID();
  try{
   const inserted=await autoDraft({session,post:s.post,requestId,isCurrent:()=>current(s,true),isEmpty:()=>empty(s),present:r=>present(s,r),insert:text=>{
    if(!current(s,true)||!empty(s))return false;
    s.applying=true;try{return A.focusEmpty(s.editor)&&A.insertOnce(s.editor,requestId,text,()=>current(s,true)&&empty(s));}finally{s.applying=false;}
   }});
   if(active!==s)return;
   if(inserted){await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(active!==s)return;const r=session.view().result?.result;label(s,r&&A.verifyReadback(s.editor,warning+r.replies[r.defaultStyle])?"测试草稿已填入 · 请勿发送":"写入未确认，请检查草稿");}
   else if(s.touched)label(s,"已有草稿，未覆盖");
  }catch{label(s,"未完成，请检查草稿或恢复结算");}
  finally{if(active===s){s.busy=false;show(s);}}
 }
 function reconcile(s){
  if(active!==s)return;
  if(s.editor){if(!current(s)){stop();return;}if(s.ready)void maybeGenerate(s);return;}
  const list=editors().filter(e=>!s.baseline.has(e));if(list.length!==1)return;
  const e=list[0],root=scope(s,e);if(!root)return;
  s.editor=e;s.root=root;s.boundUrl=location.href;clearTimeout(s.timer);
  if(!mount(s)){stop();return;}
  s.touched=!empty(s)||hasMedia(s);
  if(s.touched)label(s,"已有草稿，未覆盖");
  session.setEditor(s.touched?null:s.post.statusId);
  init??=Promise.resolve().then(()=>session.initialize());
  init.then(()=>{if(active!==s)return;s.ready=true;show(s);void maybeGenerate(s);}).catch(()=>label(s,"初始化失败"));
 }
 document.addEventListener("click",e=>{
  if(!e.isTrusted||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  const c=api.replyDetector.findReplyControl(e.target,e),a=c?.closest("article");
  if(!a||c.closest(quote)||a.parentElement?.closest("article")||api.postExtractor.isQuoteContent(c,a)||!(c.getAttribute("data-testid")==="reply"||c.closest('[data-engagement-action="reply"]')))return;
  const post=api.postExtractor.extractPost(a),id=api.replyDetector.replyTargetId(c);
  if(!post.ok||(id&&id!==post.statusId)||active?.post.statusId===post.statusId&&active.editor?.isConnected)return;
  stop();const s=active={post,url:location.href,baseline:new Set(editors()),touched:false,started:false,busy:false,editor:null};
  s.observer=new MutationObserver(records=>{if(records.some(r=>!r.target.closest?.("[data-rc-minimal]")))reconcile(s);});s.observer.observe(document.documentElement,{childList:true,subtree:true});
  s.timer=setTimeout(()=>{if(active===s&&!s.editor)stop();},7000);queueMicrotask(()=>reconcile(s));
 },true);
 for(const type of ["beforeinput","input","compositionstart","change"])document.addEventListener(type,e=>{
  const s=active;if(!s||s.applying||!s.editor)return;
  if(e.target===s.editor||s.root.contains(e.target)&&e.target.matches?.('input[type="file"]')){s.touched=true;session.setEditor(null);label(s,"已有草稿，未覆盖");}
 },true);
 document.addEventListener("focusin",()=>{if(active)reconcile(active);},true);
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible")stop();});
 window.addEventListener("pagehide",stop);window.addEventListener("popstate",()=>{if(active)reconcile(active);});
}
