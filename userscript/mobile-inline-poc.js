// Local mock PoC only: no network, credentials, storage or posting.
const api=globalThis.ZaneReplyCopilotContent,A=api.composerAdapter;
// The ordinary mock artifact leaves this null. Only the separately guarded
// local integration harness supplies a private LocalMvpSession instance.
const localMvp=null;
let mvpInit=null;
const mark='data-rc-ios-poc',hidden='[hidden],[inert],[aria-hidden="true"]',quote='[data-slot="embedded-tweet-frame"],[data-testid="quoteTweet"],[data-testid="card.wrapper"]';
const selector='[data-testid="tweetTextarea_0"][contenteditable="true"],textarea[aria-label]';
const styles=[['natural','自然'],['light_humor','轻幽默'],['thoughtful','深度']];
let active=null,serial=0,queued=false;
const visible=n=>Boolean(n?.isConnected&&!n.closest(hidden)&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
const raw=e=>e.localName==='textarea'?e.value:(e.innerText??e.textContent??'');
const eligible=e=>visible(e)&&!e.closest('article,'+quote)&&!e.disabled&&!e.readOnly&&e.getAttribute('aria-disabled')!=='true'&&e.getAttribute('aria-readonly')!=='true'&&(e.localName!=='textarea'||e.matches('[data-testid="tweetTextarea_0"]')||(e.closest('form')&&e.closest('[data-media-upload-dropzone]')));
function route(){const u=new URL(location.href),ids=u.searchParams.getAll('in_reply_to'),compose=['/compose/post','/compose/tweet'].includes(u.pathname);return {compose,id:compose&&ids.length===1?ids[0]:null,invalid:compose&&(ids.length>1||(ids.length===1&&!/^\d+$/.test(ids[0]))||u.searchParams.has('quote')||u.searchParams.has('quote_tweet_id')||u.hash)};}
function scopeFor(e){const d=e.closest('[role="dialog"]');return d?(visible(d)?d:null):route().compose?(e.closest('[data-testid="primaryColumn"]')||e.closest('main')):null;}
function association(s,e){
 if(!eligible(e)||s.baseline.has(e))return null;
 const scope=scopeFor(e),r=route();if(!scope||r.invalid||(r.id&&r.id!==s.post.statusId)||(!r.compose&&location.href!==s.initialUrl))return null;
 const editors=[...scope.querySelectorAll(selector)].filter(eligible);if(editors.length!==1||editors[0]!==e)return null;
 let matched=false;
 for(const article of scope.querySelectorAll('article')){if(!visible(article)||article.closest(quote)||article.parentElement?.closest('article')||article.contains(e)||!(article.compareDocumentPosition(e)&4))continue;const id=api.postExtractor.postIdentity(article)?.statusId;if(id!==s.post.statusId)return null;matched=true;}
 return matched||r.id===s.post.statusId?scope:null;
}
function media(e,scope){for(const n of scope.querySelectorAll('input[type="file"],[data-testid="attachments"],[data-testid="mediaPreview"],img[src*="pbs.twimg.com/media/"],img[src^="blob:"],video[src^="blob:"],[data-slot="embedded-tweet-frame"]')){if(n.closest(`[${mark}]`))continue;if(n.localName==='input'){if(n.files?.length)return true;continue;}if(!visible(n))continue;const a=n.closest('article');if(a&&!a.contains(e)&&(a.compareDocumentPosition(e)&4))continue;if(n.matches('[data-testid="attachments"]')&&!n.children.length)continue;return true;}return false;}
function current(s,focus=false){if(active!==s||!s.editor||document.visibilityState!=='visible'||!document.hasFocus()||location.href!==s.boundUrl||association(s,s.editor)!==s.scope||media(s.editor,s.scope))return false;const all=[...document.querySelectorAll(selector)].filter(e=>eligible(e)&&!s.baseline.has(e));return all.length===1&&all[0]===s.editor&&(!focus||document.activeElement===s.editor);}
// Read-only readiness check; never click or enable a native submit control.
function nativeSendReady(s){const e=s.editor,scope=e.closest('form')||s.scope,dialog=e.closest('[role="dialog"]');const nodes=[...scope.querySelectorAll('[data-testid="tweetButton"],[data-testid="tweetButtonInline"],button[type="submit"],input[type="submit"]')].filter(n=>visible(n)&&!n.closest(`article,${quote},[${mark}]`)&&n.closest('[role="dialog"]')===dialog&&(!e.closest('form')||n.closest('form')===scope)&&n.matches('button,input,[role="button"]'));return nodes.length===1&&!nodes[0].matches(':disabled,[aria-disabled="true"]')&&!nodes[0].closest('[aria-disabled="true"]');}
function dispose(){const s=active;active=null;if(!s)return;if(localMvp&&s.editor)localMvp.setEditor(null);clearTimeout(s.expiry);clearTimeout(s.timer);s.observer?.disconnect();s.host?.remove();}
function state(s,key,label){s.state=key;s.label=label;render(s);}
function render(s){if(!s.host)return;if(localMvp)renderMvp(s);s.host.dataset.state=s.state;s.status.textContent=s.label;s.status.title=s.label;for(const b of s.buttons){b.disabled=!s.result||s.busy||s.touched;b.setAttribute('aria-pressed',String(b.dataset.style===s.selected));}s.copy.disabled=!s.result;s.retry.disabled=s.busy||s.touched;const fallback=s.state==='copy-only'&&s.result?.replies[s.selected];s.fallback.hidden=!fallback;if(fallback&&s.fallback.value!==fallback)s.fallback.value=fallback;}
function mount(s){if(s.host?.isConnected)return;const e=s.editor;let anchor=e.parentElement;if(!anchor||anchor===s.scope||anchor.matches('form,[role="dialog"],main'))anchor=e;if(!s.scope.contains(anchor)||anchor.closest('[contenteditable="true"]'))return;const host=document.createElement('div');host.setAttribute(mark,'');host.setAttribute('data-zane-reply-copilot','');host.style.cssText='display:block;min-width:0;width:100%;max-width:100%;box-sizing:border-box;margin:6px 0;position:static;';const sh=host.attachShadow({mode:'open'}),css=document.createElement('style');css.textContent=':host{color-scheme:light dark;font:12px system-ui;color:inherit}.bar{display:flex;flex-wrap:wrap;align-items:center;gap:3px;min-width:0;border:1px solid #7c8b9b66;border-radius:10px;padding:3px;box-sizing:border-box}.status{font-size:11px;flex:1 1 100%;overflow-wrap:anywhere;padding:2px 5px}button{font:600 12px system-ui;min-height:44px;padding:4px 8px;border:0;border-radius:7px;background:transparent;color:inherit;touch-action:manipulation;cursor:pointer}button[aria-pressed=true]{background:#1d9bf026;color:#1d9bf0} .fallback{box-sizing:border-box;width:100%;min-width:0;max-width:100%;min-height:76px;resize:vertical;font:16px system-ui;color:inherit;background:transparent;border:1px solid #7c8b9b66;border-radius:6px;padding:6px;user-select:text;-webkit-user-select:text}.fallback[hidden]{display:none}button[hidden]{display:none}button[data-style]{white-space:normal;overflow-wrap:anywhere;max-width:100%;text-align:left}button:disabled{opacity:.4}button:focus-visible{outline:2px solid #1d9bf0}';const bar=document.createElement('div');bar.className='bar';bar.setAttribute('role','group');bar.setAttribute('aria-label','X Reply Helper 测试工具栏');s.status=document.createElement('span');s.status.className='status';s.status.setAttribute('role','status');s.status.setAttribute('aria-live','polite');bar.append(s.status);const button=(label,action,key)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.action=action;if(key)b.dataset.style=key;b.addEventListener('mousedown',ev=>ev.preventDefault());b.addEventListener('click',ev=>{ev.stopPropagation();if(ev.isTrusted&&active===s)act(s,action,key);});bar.append(b);return b;};s.buttons=styles.map(([k,l])=>button(l,'style',k));s.retry=button('↻','retry');s.retry.setAttribute('aria-label','重新模拟生成');s.copy=button('复制','copy');button('×','close').setAttribute('aria-label','关闭 AI 测试工具栏');s.fallback=document.createElement('textarea');s.fallback.className='fallback';s.fallback.readOnly=true;s.fallback.hidden=true;s.fallback.setAttribute('aria-label','可手动选择的测试草稿');s.fallback.setAttribute('data-action','manual-copy');bar.append(s.fallback);
 if(localMvp){
  s.retry.hidden=true;
  s.binding=document.createElement('div');s.binding.style.cssText='flex:1 1 100%;overflow-wrap:anywhere;padding:2px 5px';
  s.binding.setAttribute('data-action','binding-info');bar.append(s.binding);
  s.mControls=Object.fromEntries([
   ['bind','绑定账号'],['poll','检查授权'],['exchange','恢复授权'],['confirm','确认账号'],
   ['generate','生成 AI 回复'],['recover','恢复上一条结算'],['abandon','结束旧请求（不重试）'],['logout','退出登录']
  ].map(([action,label])=>[action,button(label,action)]));
 }
 sh.append(css,bar);anchor.after(host);s.host=host;render(s);}
function renderMvp(s){
 if(!s.mControls)return;
 const v=localMvp.view(),a=v.auth;
 const result=v.result?.replyEligible?v.result.result:null;
 s.result=result?{defaultStyle:result.defaultStyle,replies:Object.fromEntries(styles.map(([key])=>[key,'[TEST DRAFT — DO NOT SEND] '+result.replies[key]]))}:null;
 const preview=s.presentation?.recommendation==="reply"?s.presentation:null;
 for(const b of s.buttons){
  const text=s.result?.replies[b.dataset.style]||(preview?'[TEST DRAFT — DO NOT SEND] '+preview.replies[b.dataset.style]:'');
  b.hidden=!text;
  b.textContent=styles.find(([k])=>k===b.dataset.style)[1]+(text?' · '+text:'');
 }
 s.copy.hidden=!s.result;
 const actions={
  bind:['idle','expired','cancelled'].includes(a.status),
  poll:a.status==='pending',
  exchange:a.status==='exchange-outcome-unknown',
  confirm:a.status==='identity-review',
  generate:a.status==='connected'&&!v.recoveryRequired&&!v.result,
  recover:a.status==='connected'&&v.recoveryRequired,
  abandon:a.status==='connected'&&v.recoveryRequired&&s.recoveryChecked===true,
  logout:['connected','identity-review','revocation-required'].includes(a.status)&&!v.recoveryRequired
 };
 for(const [key,b] of Object.entries(s.mControls)){
  b.hidden=!actions[key];b.disabled=!s.mReady||s.busy||v.busy||v.blocked||(key==='generate'&&s.touched);
 }
 s.binding.replaceChildren();
 if(a.deviceCode&&a.verificationUrl){
  const info=document.createElement('span');info.textContent='绑定码：'+a.deviceCode+' · ';
  const link=document.createElement('a');link.href=a.verificationUrl;link.textContent='打开授权页面';link.target='_blank';link.rel='noopener noreferrer';
  s.binding.append(info,link);
 }else if(a.status==='identity-review'){
  s.binding.textContent='确认账号：'+(a.accountLabel||'请在官网核对已验证账号');
 }else if(a.status==='connected'){
  s.binding.textContent='已连接账号：'+(a.accountLabel||'已验证');
 }
 s.binding.hidden=!s.binding.textContent;
}
function mvpLabel(s){
 const v=localMvp.view(),a=v.auth;
 if(v.blocked)return '本地测试：会话已变化或存储异常，请重新打开页面';
 if(v.recoveryRequired)return '本地测试：请先恢复上一条结算';
 if(a.status==='identity-review')return '本地测试：请确认账号身份';
 if(a.status==='pending')return '本地测试：完成网页授权后检查';
 if(a.status==='exchange-outcome-unknown')return '本地测试：请恢复原授权';
 if(a.status==='connected')return s.touched?'本地测试：已有草稿，未覆盖':'本地测试：打开回复框自动生成 AI 回复';
 return '本地测试：请绑定账号';
}
// One automatic attempt per trusted reply opening. The first binding still
// requires explicit account confirmation; never auto-recover an uncertain request.
function maybeAutoGenerate(s){
 const v=localMvp.view();
 if(s.autoStarted||!s.mReady||s.busy||s.touched||v.busy||v.blocked||v.recoveryRequired||v.auth.status!=='connected'||v.result||!current(s,true)||A.hasContent(s.editor))return;
 s.autoStarted=true;
 void mvpAction(s,'generate');
}
function startMvp(s){
 localMvp.setEditor(s.post.statusId);
 if(!mvpInit)mvpInit=Promise.resolve().then(()=>localMvp.initialize());
 mvpInit.then(()=>{
  if(active!==s)return;s.mReady=true;state(s,s.touched?'protected':'mvp-idle',mvpLabel(s));maybeAutoGenerate(s);
 }).catch(()=>{if(active===s)state(s,'error','本地测试：初始化失败，停止操作');});
}
// Rendering opportunity is a client-side visibility check, not a claim
// that photons reached a human. Never ACK merely because data arrived.
function presentMvp(s,result){
 if(!current(s)||s.touched||!s.host?.isConnected)return Promise.resolve(false);
 s.presentation=result;
 state(s,'presenting',result.recommendation==='reply'?'本地测试：候选已生成 · 展示后确认额度':'本地测试：'+(result.recommendation==='quote'?'建议引用':'建议跳过')+' · '+result.reason);
 return new Promise(resolve=>{
  let settled=false,frame=0,consecutive=0;
  const done=ok=>{if(settled)return;settled=true;clearTimeout(timer);cancelAnimationFrame(frame);resolve(ok);};
  const timer=setTimeout(()=>done(false),8000);
  const valid=()=>active===s&&s.presentation===result&&!s.touched&&current(s)&&s.host?.isConnected;
  const visibleTarget=n=>{
   if(!visible(n)||n.hidden)return false;
   const r=n.getBoundingClientRect(),v=window.visualViewport;
   const left=v?.offsetLeft||0,top=v?.offsetTop||0,right=left+(v?.width||window.innerWidth),bottom=top+(v?.height||window.innerHeight);
   if(r.width<=0||r.height<=0||r.left<left||r.right>right||r.top<top||r.bottom>bottom)return false;
   const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
   return hit===s.host||hit?.getRootNode()===s.host.shadowRoot;
  };
  function check(){
   if(!valid()){done(false);return;}
   const shown=result.recommendation==='reply'?s.buttons.some(visibleTarget):visibleTarget(s.status);
   consecutive=shown?consecutive+1:0;
   if(consecutive>=2){done(true);return;}
   frame=requestAnimationFrame(check);
  }
  frame=requestAnimationFrame(check);
 });
}
async function mvpAction(s,action,key){
 if(action==='style'||action==='copy'){
  if(s.busy||!s.result)return;
  try{
   await localMvp.useCandidate(async result=>{
    if(active!==s)return;
    s.result={defaultStyle:result.defaultStyle,replies:Object.fromEntries(styles.map(([k])=>[k,'[TEST DRAFT — DO NOT SEND] '+result.replies[k]]))};
    if(action==='style'){apply(s,key,true);return;}
    await copyCandidate(s);
   });
   if(active===s)render(s);
  }catch(error){if(active===s)state(s,'error',error?.code==='BUSY'?'本地测试：另一标签页正在处理，请稍后再试':mvpLabel(s));}
  return;
 }
 if(!s.mReady||s.busy||!s.mControls?.[action]||s.mControls[action].hidden||s.mControls[action].disabled)return;
 if(action==='generate'&&(s.touched||!current(s)||A.hasContent(s.editor)))return;
 if(action==='generate')s.autoStarted=true;
 s.busy=true;state(s,'loading','本地测试：处理中…');
 try{
  const a=localMvp.view().auth;
  if(action==='bind')await localMvp.beginBinding();
  else if(action==='poll')await localMvp.pollBinding();
  else if(action==='exchange')await localMvp.retryExchange();
  else if(action==='confirm')await localMvp.confirmIdentity(a.ownerId);
  else if(action==='recover'){s.recoveryChecked=true;await localMvp.recoverSettlement();}
  else if(action==='abandon')await localMvp.recoverSettlement({abandon:true});
  else if(action==='logout')await localMvp.logout();
  else if(action==='generate'){
   await localMvp.generate({requestId:crypto.randomUUID(),sourceText:s.post.sourceText,sourceUrl:s.post.sourceUrl,replyStyle:'natural-friendly'},result=>presentMvp(s,result));
   s.presentation=null;
  }
  if(active!==s)return;
  if(action==='confirm'&&!s.touched&&current(s))localMvp.setEditor(s.post.statusId);
  s.busy=false;
  const v=localMvp.view();
  if(!v.recoveryRequired)s.recoveryChecked=false;
  if(action==='generate'&&v.result?.replyEligible&&!s.touched&&current(s)){
   s.selected=v.result.result.defaultStyle;state(s,'candidates','本地测试：请选择回复 · 不会自动发送');
   // Presentation and the existing server receipt have already completed.
   // Reuse the exact same leased candidate path as a manual selection.
   // Do not refocus an editor after the user has moved elsewhere.
   if(current(s,true)&&!A.hasContent(s.editor)){
    await localMvp.useCandidate(result=>{
     if(active!==s||s.touched||s.applied!==null||!current(s,true)||A.hasContent(s.editor))return;
     apply(s,result.defaultStyle);
    });
   }
  }else if(action==='generate'&&v.result&&!v.result.replyEligible){
   state(s,'protected','本地测试：当前建议不是直接回复');
  }else state(s,s.touched?'protected':'mvp-idle',mvpLabel(s));
  if(action==='confirm')maybeAutoGenerate(s);
 }catch(error){
  s.presentation=null;
  if(active!==s)return;s.busy=false;
  state(s,'error',error?.code==='PRESENTATION_RELEASED'?'本地测试：未确认展示，额度预占已释放，可重新生成':error?.code==='DELIVERY_ALREADY_CONFIRMED'?'本地测试：旧请求已确认结算，请核对额度':error?.code==='POLL_TOO_EARLY'?'本地测试：请稍后再次检查授权':error?.code==='BUSY'?'本地测试：另一标签页正在处理，请稍后再试':mvpLabel(s));
 }
}
function mock(s){const zh=/\p{Script=Han}/u.test(s.post.sourceText)&&!/[\u3040-\u30ff]/.test(s.post.sourceText);const prefix=zh?'【测试草稿，请勿发送】':'[TEST DRAFT — DO NOT SEND] ';const first=zh?['这是一条自然风格模拟回复。','模拟幽默回复，认真测试中。','这是一条深度风格模拟回复。']:['Natural reply for local testing.','A tiny mock joke for testing.','A thoughtful mock reply for testing.'];const texts=(++s.generationCount%2===1)?first:first.map(t=>t+(zh?'（再次模拟）':' (second mock)'));return {defaultStyle:'natural',replies:Object.fromEntries(styles.map(([k],i)=>[k,prefix+texts[i]]))};}
function apply(s,key,manual=false){
 if(!s.result||s.touched||s.busy||!current(s)){state(s,'protected','测试：草稿或目标变化，未覆盖');return;}
 const e=s.editor,text=s.result.replies[key],prev=s.applied;
 if((prev===null&&A.hasContent(e))||(prev!==null&&(raw(e)!==prev||!A.verifyReadback(e,prev)))){s.touched=true;state(s,'protected','测试：已有草稿，未覆盖');return;}
 s.selected=key;
 if(manual&&document.activeElement!==e)e.focus({preventScroll:true});
 if(!current(s,true)){state(s,'copy-only','测试：编辑器未聚焦 · 可复制');return;}
 const id=`${s.id}:${++s.revision}`;s.operation=id;s.busy=true;s.applying=true;let accepted=false;
 try{if(prev===null){accepted=A.focusEmpty(e)&&A.insertOnce(e,id,text,()=>current(s,true)&&!s.touched);}else if(e.localName==='textarea'){const setter=Object.getOwnPropertyDescriptor(e.ownerDocument.defaultView.HTMLTextAreaElement.prototype,'value')?.set;if(setter&&current(s,true)&&raw(e)===prev&&(e.maxLength<0||text.length<=e.maxLength)){setter.call(e,text);e.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,inputType:'insertReplacementText',data:text}));accepted=e.value===text;}}else{const sel=window.getSelection(),r=document.createRange();r.selectNodeContents(e);if(sel&&current(s,true)&&raw(e)===prev){sel.removeAllRanges();sel.addRange(r);const d=new DataTransfer();d.setData('text/plain',text);const ev=new ClipboardEvent('paste',{bubbles:true,cancelable:true,composed:true,clipboardData:d});e.dispatchEvent(ev);accepted=ev.defaultPrevented;if(!accepted&&e.contains(sel.anchorNode))sel.collapseToEnd();}}}catch{accepted=false;}finally{s.applying=false;}
 if(!accepted){s.applied=null;s.busy=false;state(s,'copy-only','测试：原生写入未确认 · 可复制');return;}
 state(s,'verifying','测试：确认原生草稿…');const deadline=performance.now()+650;function verify(){if(active!==s||s.operation!==id)return;if(s.touched){s.busy=false;s.applied=null;state(s,'protected','测试：检测到用户草稿，未覆盖');return;}if(!current(s)||raw(e)!==text||!A.verifyReadback(e,text)){s.busy=false;s.applied=null;state(s,'copy-only','测试：未确认写入 · 请勿发送，可复制');return;}if(!nativeSendReady(s)){if(performance.now()<deadline){requestAnimationFrame(verify);return;}s.busy=false;s.applied=null;state(s,'copy-only','测试：原生提交按钮未就绪 · 可复制');return;}s.busy=false;s.applied=text;if(s.host)s.host.dataset.elapsedMs=String(Math.round(performance.now()-s.startedAt));state(s,'filled','测试草稿已填入 · 请勿发送');}requestAnimationFrame(()=>requestAnimationFrame(verify));
}
function generate(s){if(s.busy||s.touched||!current(s))return;s.busy=true;state(s,'loading','本地模拟生成中 · 无网络请求');const op=++s.revision;s.timer=setTimeout(()=>{if(active!==s||op!==s.revision)return;s.busy=false;s.result=mock(s);s.selected=s.result.defaultStyle;if(!current(s)||s.touched){state(s,'protected','测试：草稿或目标变化，未覆盖');return;}apply(s,s.selected);},500);}
async function act(s,a,key){if(a==='close'){dispose();return;}if(localMvp)return mvpAction(s,a,key);if(a==='style'){apply(s,key,true);return;}if(a==='retry'){generate(s);return;}if(a==='copy')return copyCandidate(s);}
async function copyCandidate(s){if(s.result){if(active!==s||!s.editor?.isConnected||location.href!==s.boundUrl||association(s,s.editor)!==s.scope)return;try{const text=s.result.replies[s.selected];if(typeof GM!=='undefined'&&typeof GM.setClipboard==='function')await GM.setClipboard(text,'text');else await navigator.clipboard.writeText(text);if(active===s)state(s,s.state,'测试草稿已复制 · 请勿发送');}catch{if(active===s)state(s,'copy-only','复制失败，请手动选择草稿');}}}
function reconcile(){const s=active;if(!s||document.visibilityState!=='visible')return;if(s.editor){if(!s.editor.isConnected||location.href!==s.boundUrl||association(s,s.editor)!==s.scope){dispose();return;}if(!s.host?.isConnected)mount(s);if(localMvp&&s.mReady)maybeAutoGenerate(s);return;}const r=route();if(r.invalid||(r.id&&r.id!==s.post.statusId)||(!r.compose&&location.href!==s.initialUrl)){dispose();return;}const all=[...document.querySelectorAll(selector)].filter(e=>eligible(e)&&!s.baseline.has(e));if(all.length!==1)return;const e=all[0],scope=association(s,e);if(!scope)return;s.editor=e;s.scope=scope;s.boundUrl=location.href;clearTimeout(s.expiry);mount(s);if(!s.host?.isConnected){dispose();return;}if(s.touched||A.hasContent(e)||media(e,scope)){s.touched=true;state(s,'protected','测试：已有草稿，未覆盖');if(localMvp)startMvp(s);return;}if(localMvp){startMvp(s);return;}generate(s);}
function schedule(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;reconcile();});}
function activate(ev){if(!ev.isTrusted||ev.button!==0||ev.metaKey||ev.ctrlKey||ev.altKey||ev.shiftKey)return;const c=api.replyDetector.findReplyControl(ev.target,ev),a=c?.closest('article');if(!a||c.closest(quote)||a.parentElement?.closest('article')||api.postExtractor.isQuoteContent(c,a))return;const p=api.postExtractor.extractPost(a);if(!p.ok)return;const rid=api.replyDetector.replyTargetId(c);if(rid&&rid!==p.statusId)return;if(c.getAttribute('data-testid')!=='reply'&&c.getAttribute('data-engagement-action')!=='reply'&&c.closest('[data-engagement-action]')?.getAttribute('data-engagement-action')!=='reply')return;if(active?.post.statusId===p.statusId&&active.editor?.isConnected)return;dispose();const s=active={id:`ios-${Date.now()}-${++serial}`,post:{statusId:p.statusId,sourceText:p.sourceText,sourceUrl:p.sourceUrl},initialUrl:location.href,baseline:new Set(document.querySelectorAll(selector)),editor:null,scope:null,host:null,touched:false,applied:null,result:null,selected:'natural',busy:false,generationCount:0,revision:0,operation:null,startedAt:performance.now(),state:'waiting',label:'测试：等待原生回复框'};s.observer=new MutationObserver(records=>{if(active!==s)return;if(records.some(r=>!r.target.closest?.(`[${mark}]`)&&([...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&!n.closest?.(`[${mark}]`))||!s.host?.isConnected)))schedule();});s.observer.observe(document.documentElement,{childList:true,subtree:true});s.expiry=setTimeout(()=>{if(active===s&&!s.editor)dispose();},7000);schedule();}
function edit(ev){const s=active;if(!s||s.applying)return;const e=ev.target?.closest?.(selector);if((e&&(e===s.editor||!s.baseline.has(e)))||(ev.target?.matches?.('input[type="file"]')&&s.scope?.contains(ev.target))){s.touched=true;if(localMvp&&s.editor)localMvp.setEditor(null);if(s.host)state(s,'protected','测试：检测到用户草稿，未覆盖');}}
if(window.top===window&&['x.com','twitter.com','www.x.com','www.twitter.com'].includes(location.hostname)){document.addEventListener('click',activate,true);for(const type of ['beforeinput','input','compositionstart','change'])document.addEventListener(type,edit,true);document.addEventListener('focusin',schedule,true);document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')dispose();else schedule();});window.addEventListener('popstate',schedule);window.addEventListener('pagehide',dispose);}
