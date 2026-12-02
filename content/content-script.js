(() => {
  const api = globalThis.ZaneReplyCopilotContent;
  let active = null;
  let performanceEnabled = false;
  const performanceApi = globalThis.ReplyCopilotPerformance;
  const performanceSamples = performanceApi?.createCollector();
  // Available in the extension's isolated content-script console, not page JS.
  globalThis.replyCopilotPerformanceReport = () => performanceSamples?.report();
  globalThis.clearReplyCopilotPerformance = () => performanceSamples?.clear();
  function completeTrace(current, outcome) {
    if (!current?.trace?.enabled || !performanceEnabled || current.performanceReported) return;
    current.performanceReported = true;
    const sample = current.trace.snapshot(outcome);
    performanceSamples?.record(sample);
    void safeSend({type:"REPLY_COPILOT_PERFORMANCE_SAMPLE",sample});
  }
  let contextAlive = true;
  // Active-X-tab MV3 warmup. A heartbeat is an extension-local message only,
  // never a Cloudflare/AI/account API request. Chrome can still suspend the
  // worker under memory pressure, so correctness never depends on this timer.
  const LOCAL_WARM_INTERVAL_MS = 20_000;
  let localWarmTimer = null;
  let localWarmPending = false;
  const localWarmStats={attempts:0,successes:0,failures:0,lastLatencyMs:null,lastWorkerUptimeMs:null};
  globalThis.replyCopilotWakeReport=()=>({...localWarmStats,foreground:Boolean(contextAlive&&document.visibilityState==='visible'&&document.hasFocus?.()),scheduled:localWarmTimer!==null});
  let bindingTimer = null;
  let settingsRevision = 0;
  let replyPreferenceRevision = 0;
  let pendingActivation = null;
  let timelineNavigationPreview = null;
  // Staging quote fast path requires an unchanged editor across two reads.
  // The proven 800ms path remains as a conservative fallback.
  const QUOTE_EARLY_CHECK_MS = 360;
  const QUOTE_STABILITY_MS = 120;
  const QUOTE_LEGACY_FALLBACK_MS = 800;
  // After a completed draft's native editor closes, keep only the floating UI
  // available for review. The old editor, request and association are retired
  // immediately; this copy-only surface cannot generate or insert again.
  const POST_REPLY_LINGER_MS = 30_000; // Inactivity timeout, reset by interactions.
  let lingeringHost = null;
  let lingeringSession = null;
  let lingeringTimer = null;
  function clearLingeringHost() {
    if (lingeringTimer !== null) clearTimeout(lingeringTimer);
    lingeringTimer = null;
    lingeringHost?.remove();
    lingeringHost = null;
    lingeringSession = null;
  }
  function resetLingeringTimer() {
    if (lingeringTimer !== null) clearTimeout(lingeringTimer);
    const host = lingeringHost;
    lingeringTimer = host ? setTimeout(() => {
      if (lingeringHost === host) clearLingeringHost();
    }, POST_REPLY_LINGER_MS) : null;
  }
  // Local-only, text-free troubleshooting for disappearing reply windows.
  // No post text, URL, account data or telemetry is captured.
  const associationEvents=[];
  const layoutApi=api.layoutDiagnostics;
  const recorder=layoutApi?.createRecorder(()=>diagnosticSnapshot());
  function diagnosticSnapshot(){
    const host=active?.assistant?.host||lingeringHost;
    return {layout:layoutApi.layout(),render:layoutApi.render(host,active?.assistant?.host?'active':lingeringHost?'lingering':'none')};
  }
  function diagnosticTap(method,...args){try{recorder?.[method](...args);}catch{}}
  function traceAssociation(stage,reason){
    diagnosticTap('mark',stage,reason);
    if(associationEvents.at(-1)?.stage===stage&&associationEvents.at(-1)?.reason===reason)return;
    associationEvents.push({stage,reason,at:Math.round(performance.now())});
    if(associationEvents.length>20)associationEvents.shift();
  }
  globalThis.replyCopilotAssociationReport=()=>associationEvents.slice();
  let recoveryRequired = false;
  let recoveryReason = null;
  const quarantinedPosts = [];
  const isX = /^https:\/\/(?:www\.)?(?:x\.com|twitter\.com)\//.test(location.href);
  if (!isX) return;
  const installKey = Symbol.for("zane-reply-copilot.content-script-installed");
  if (globalThis[installKey]) return;
  globalThis[installKey] = true;
  let momentumEntry;
  let stagingGateNext=null;
  function stopInvalidContext() {
    if (!contextAlive) return;
    contextAlive = false;
    recorder?.reset();
    if(localWarmTimer!==null){clearTimeout(localWarmTimer);localWarmTimer=null;}
    try {document.removeEventListener('visibilitychange',reconcileLocalWarm);} catch {}
    try {window.removeEventListener('focus',reconcileLocalWarm);} catch {}
    try {window.removeEventListener('blur',reconcileLocalWarm);} catch {}
    clearLingeringHost();
    momentumEntry?.remove();
    try { active?.observer?.disconnect(); } catch {}
    try { active?.editor?.removeEventListener("input", active.onComposerInput, true); } catch {}
    try { active?.assistant?.host?.remove(); } catch {}
    if (bindingTimer) clearInterval(bindingTimer);
    clearTimeout(active?.acquireTimer);clearTimeout(active?.expiryTimer);clearTimeout(active?.closeCheckTimer);
    clearTimeout(active?.copyOnlyTimer);clearTimeout(active?.copyOnlyFastTimer);
    active?.copyOnlyEditor?.removeEventListener?.("input",active.onCopyOnlyInput,true);
    active = null;
    try {
      document.removeEventListener("click",onDocumentClick,true);
      document.removeEventListener("pointerdown",captureActivation,true);
      document.removeEventListener("keydown",captureActivation,true);
      document.removeEventListener("focusin",refreshAssociation,true);
      document.removeEventListener("beforeinput",onBeforeInput,true);
      window.removeEventListener("popstate",refreshAssociation);
    } catch {}
    try { chrome.runtime.onMessage.removeListener(onRuntimeMessage); } catch {}
    try { chrome.storage.onChanged.removeListener(onMomentumPreference); } catch {}
  }
  function hasRuntimeContext() {
    try {
      if (!chrome.runtime?.id) { stopInvalidContext(); return false; }
      return contextAlive;
    } catch { stopInvalidContext(); return false; }
  }
  function safeSend(message) {
    if (!hasRuntimeContext()) return Promise.resolve(null);
    try {
      return chrome.runtime.sendMessage(message).catch((error) => {
        if (/extension context invalidated/i.test(error?.message || "")) stopInvalidContext();
        return { ok: false, error: "插件后台连接已中断，请重新加载扩展并刷新 X 页面。" };
      });
    } catch (error) {
      if (/extension context invalidated/i.test(error?.message || "")) stopInvalidContext();
      return Promise.resolve({ ok: false, error: "插件后台连接已中断，请重新加载扩展并刷新 X 页面。" });
    }
  }
  function localWarmEligible(){
    return contextAlive && document.visibilityState==='visible' &&
      document.hasFocus?.()!==false && hasRuntimeContext();
  }
  async function localWarmPing(){
    if(localWarmPending||!localWarmEligible())return;
    localWarmPending=true;
    localWarmStats.attempts++;
    const started=performance.now();
    try{
      const res=await safeSend({type:'REPLY_COPILOT_WARM_LOCAL'});
      if(res?.ok===true){
        localWarmStats.successes++;
        localWarmStats.lastLatencyMs=Math.round(Math.max(0,performance.now()-started));
        if(Number.isFinite(res.workerUptimeMs))
          localWarmStats.lastWorkerUptimeMs=res.workerUptimeMs;
      }else localWarmStats.failures++;
    }catch{localWarmStats.failures++;}
    finally{localWarmPending=false;}
  }
  function scheduleLocalWarm(){
    if(localWarmTimer!==null){clearTimeout(localWarmTimer);localWarmTimer=null;}
    if(!localWarmEligible())return;
    localWarmTimer=setTimeout(()=>{
      localWarmTimer=null;
      if(!localWarmEligible())return;
      void localWarmPing();
      scheduleLocalWarm();
    },LOCAL_WARM_INTERVAL_MS);
  }
  function reconcileLocalWarm(){
    const wasScheduled=localWarmTimer!==null;
    scheduleLocalWarm();
    // Returning from a hidden/unfocused tab should wake immediately. At
    // initial page load, the existing PERFORMANCE_STATE message already wakes.
    if(!wasScheduled&&localWarmEligible())void localWarmPing();
  }
  function record(eventName, data = {}) {
    if (!active) return;
    void safeSend({ type: "REPLY_COPILOT_HISTORY", requestId: active.requestId, sourceText: active.post.sourceText, sourceUrl: active.post.sourceUrl, event: eventName, ...data });
  }
  function localizeError(message) {
    if (/[\u3400-\u9fff]/.test(message || "")) return message;
    if (/timed out|timeout|AbortError/i.test(message || "")) return "云端 AI 请求超时，请稍后重试。";
    if (/Could not reach|network request failed|fetch/i.test(message || "")) return "无法连接云端服务，请检查网络后重试。";
    if (/unauthorized/i.test(message || "")) return "账户授权已过期，请重新连接官网账户。";
    if (/rate limit/i.test(message || "")) return "请求次数已达限制，请稍后重试。";
    if (/invalid JSON|invalid.*response|empty response|structured response/i.test(message || "")) return "AI 返回内容暂时无法识别，请重新生成。";
    return "回复生成失败，请稍后重试。";
  }
  function endSession(reason) {
    const current=active;
    if(!current)return;
    completeTrace(current,"cancelled");
    current.cancelled=true;
    current.observer?.disconnect();
    clearTimeout(current.acquireTimer);clearTimeout(current.expiryTimer);clearTimeout(current.closeCheckTimer);clearTimeout(current.copyOnlyTimer);clearTimeout(current.copyOnlyFastTimer);
    traceAssociation('closed',reason);
    if(bindingTimer){clearInterval(bindingTimer);bindingTimer=null;}
    current.editor?.removeEventListener("input",current.onComposerInput,true);
    current.copyOnlyEditor?.removeEventListener?.("input",current.onCopyOnlyInput,true);
    clearLingeringHost();
    const host = current.assistant?.host;
    if (reason === 'reply_closed' && current.appliedText && host?.isConnected) {
      // The old native editor and request are already cancelled. Preserve a
      // fully interactive copy-only panel, never a live composer binding.
      current.assistant?.enterPostReplyMode?.();
      host.style.pointerEvents = '';
      host.style.opacity = '';
      lingeringHost = host;
      lingeringSession = {
        assistant: current.assistant,
        requestId: current.requestId,
        sourceText: current.post?.sourceText,
        sourceUrl: current.post?.sourceUrl,
        autoGenerateOnReply: current.preferences?.autoGenerateOnReply,
      };
      resetLingeringTimer();
    } else host?.remove();
    if(current.displayEvidenceId!==current.requestId&&(current.generating||current.result))void displayEvent(current.requestId,'not_displayed','reply_closed','none');
    void safeSend({type:"REPLY_COPILOT_CANCEL",requestId:current.requestId});
    active=null;pendingActivation=null;
    if (reason === 'quiescent_recovery' || reason === 'reply_closed' || reason === 'switched_post') { recoveryRequired=false; recoveryReason=null; }
  }
  function quarantineActivation(post) {
    if (!post?.statusId || typeof post.sourceText !== 'string') return;
    const retained = { statusId: post.statusId, sourceText: post.sourceText, modernLayout:post.modernLayout===true, hasCapturedPhoto: Boolean(post.hasCapturedPhoto), hasCapturedMedia: Boolean(post.hasCapturedMedia), detailPreviewSource:post.detailPreviewSource };
    const withoutSame = quarantinedPosts.filter(item => item.statusId !== retained.statusId);
    withoutSame.unshift(retained);
    quarantinedPosts.splice(0, quarantinedPosts.length, ...withoutSame.slice(0, 8));
  }
  function recoverAfterQuiescence() {
    if (!recoveryRequired) return true;
    const baseline = api.composerAssociation.baseline(document);
    // X's persistent home composer is not a reply dialog. Keep all page nodes
    // in the next activation baseline, but only reply UI blocks recovery.
    if (baseline.baselineModalCount !== 0 || baseline.visibleReplyEditorCount !== 0) {
      return false;
    }
    if (active?.cancelled) endSession('quiescent_recovery');
    else { recoveryRequired=false; recoveryReason=null; }
    return true;
  }
  function rejectAssociation(reason) {
    const current=active;
    if (!current || current.cancelled) return;
    if (!current.editor) {
      recoveryRequired=true;
      recoveryReason=reason;
      quarantineActivation(current.post);
    }
    completeTrace(current,"cancelled");
    traceAssociation('rejected',reason);
    current.cancelled=true;current.initializing=false;
    current.association?.interrupt(reason);
    current.observer?.disconnect();
    clearTimeout(current.acquireTimer);clearTimeout(current.expiryTimer);clearTimeout(current.closeCheckTimer);clearTimeout(current.copyOnlyTimer);clearTimeout(current.copyOnlyFastTimer);
    current.editor?.removeEventListener("input",current.onComposerInput,true);
    current.copyOnlyEditor?.removeEventListener?.("input",current.onCopyOnlyInput,true);
    if(current.displayEvidenceId!==current.requestId&&(current.generating||current.result))void displayEvent(current.requestId,'not_displayed','context_changed','none');
    void safeSend({type:"REPLY_COPILOT_CANCEL",requestId:current.requestId});
    // Lifecycle codes belong in diagnostics only. Never replace a successful
    // applied state with an internal teardown message.
    if (current.appliedText) return;
    const messages={
      competing_activation:"检测到另一个回复操作，已暂停本次自动填入。新帖子可独立生成建议。",
      association_expired:"未能找到本次点击对应的回复框，请重新点击帖子下方的回复按钮。",
      operation_expired:"本次回复操作已结束，请重新点击回复按钮开始。",
      editor_replaced_or_closed:"回复框已关闭或发生变化，本次没有继续写入。",
      editor_removed:"回复框已关闭或发生变化，本次没有继续写入。",
      cancelled_by_user:"本次回复操作已取消。",
      user_input_before_binding:"检测到你已开始输入，已保留你的内容并停止自动填入。"
    };
    current.assistant?.setStatus(messages[reason]||"当前回复操作已停止，请重新点击回复按钮。 "+(recoveryRequired?"请先关闭当前回复框后重试。":""));
  }
  function matchedComposer(post) {
    if (!hasRuntimeContext() || active?.post!==post || active.cancelled || active.detachedCopyOnly) return {editor:null,matchedPost:false};
    const facts=api.composerAssociation.snapshot(document,post,active.initialUrl,location.href,performance.now(),quarantinedPosts,recorder?.wantsFacts?.()===true);
    diagnosticTap('facts',facts);
    const result=active.association.evaluate(facts);
    if(result.state==='waiting')traceAssociation('waiting',result.reason);
    if (result.state==='waiting' && result.reason==='awaiting_reply_context') {
      // Record only transitions between structural wait reasons, not each
      // MutationObserver tick; never include content, URLs, IDs or handles.
      const detail=facts.editors[0]?.contextDetail||'unclassified';
      if(active.lastContextWait!==detail){
        active.lastContextWait=detail;
        traceAssociation('context_wait',detail);
      }
    }
    if (result.state==='rejected') {
      // Structural error codes only: never record IDs, URLs, text or handles.
      if(result.reason==='reply_context_unconfirmed')
        traceAssociation('context_detail',facts.editors[0]?.contextDetail||'unclassified');
      const stalePrior= result.reason==='stale_activation_ambiguous'||
        (result.reason==='context_identity_conflict'&&facts.editors.some(e=>e.contextStatusId&&quarantinedPosts.some(p=>p.statusId===e.contextStatusId)));
      if(!active?.editor&&stalePrior&&facts.sourceUnchanged&&facts.routeAllowed){
        enterDetachedCopyOnly(active,'late_quarantined_composer');
      }else if (active?.editor && result.reason==='editor_replaced_or_closed' && facts.editors.length===0 && facts.visibleDialogCount===0) endSession('reply_closed');
      else rejectAssociation(result.reason);
    }
    return {editor:result.editor,matchedPost:result.state==='bound',reason:result.reason};
  }
  // If the trusted Reply gesture captured a quote but X omitted the modal's
  // parent identity, expose a MANUAL, COPY-ONLY surface. Never auto-insert
  // without the original strict composer association.
  async function offerQuoteCopyOnly(session,stabilityMs=0) {
    if(session.offeringQuoteCopyOnly){
      // The legacy 800ms timer must get one final attempt if a fast,
      // in-flight check lost a React remount race.
      session.retryQuoteAfterInFlight=true;
      return;
    }
    if(!hasRuntimeContext()||active!==session||session.cancelled||session.editor||
       !session.post.hasCapturedQuote||session.copyOnly||session.detachedCopyOnly||session.post.modernLayout||session.post.legacyDetailIdentity)return;
    session.offeringQuoteCopyOnly=true;
    try {
    const facts=api.composerAssociation.snapshot(document,session.post,session.initialUrl,location.href,performance.now(),quarantinedPosts);
    if(!facts.routeAllowed||!facts.sourceUnchanged||facts.editors.length!==1||
       session.activationBaseline?.baselineModalCount!==0)return;
    const candidate=facts.editors[0];
    if(candidate.node?.localName==='textarea'||!candidate.modal||!candidate.focused||!candidate.empty||!candidate.node?.isConnected||
       session.activationBaseline?.baselineEditors?.includes(candidate.node)||
       candidate.quarantinedContextMatch||candidate.contextStatusId||
       candidate.contextMatches!==null)return;
    // No generation, credit charge, or automatic typing during acquisition.
    const shared=session.replyPreflight;
    const prefetched=shared?.revision===replyPreferenceRevision;
    const behaviorPending=prefetched?shared.behavior:safeSend({type:"REPLY_COPILOT_GET_BEHAVIOR"});
    // The early path requires a stable editor after the UI has had time
    // to hydrate, without delaying the original fallback at 800ms.
    let [response]=await Promise.all([behaviorPending,
      stabilityMs>0?new Promise(resolve=>setTimeout(resolve,stabilityMs)):Promise.resolve()]);
    if(prefetched&&shared.revision!==replyPreferenceRevision)
      response=await safeSend({type:"REPLY_COPILOT_GET_BEHAVIOR"});
    if(active!==session||session.cancelled||session.editor||session.copyOnly||session.detachedCopyOnly)return;
    if(!response?.ok||response.preferences?.showFloatingWindow!==true){
      traceAssociation("copy_only_skipped","floating_disabled_or_settings_error");
      return;
    }
    const currentFacts=api.composerAssociation.snapshot(document,session.post,session.initialUrl,location.href,performance.now(),quarantinedPosts);
    const still=currentFacts.editors.length===1?currentFacts.editors[0]:null;
    if(!currentFacts.routeAllowed||!currentFacts.sourceUnchanged||
       !still||still.node!==candidate.node||still.node?.localName==='textarea'||!still.node?.isConnected||
       !still.modal||!still.focused||!still.empty||
       still.contextMatches!==null||still.contextStatusId||still.quarantinedContextMatch)return;
    session.copyOnly=true;
    session.trace?.mark("editor_bound");
    session.copyOnlyEditor=still.node;
    session.copyOnlyDialog=still.dialog||null;
    session.copyOnlyInputTouched=false;
    session.onCopyOnlyInput=()=>{if(!session.applyingReply)session.copyOnlyInputTouched=true;};
    still.node.addEventListener?.("input",session.onCopyOnlyInput,true);
    session.preferences=response.preferences;
    session.anchor=still.node.parentElement||still.node;
    session.initializing=false;
    session.assistant=api.inlineAssistant.mount(session.anchor,(action,data)=>{if(active===session)handleAction(action,data);},{preferences:response.preferences});
    traceAssociation('window',session.assistant?.host?.isConnected?'mounted':'mount_missing');
    session.assistant?.setStatus("原帖已捕获，但 X 回复框身份尚未确认。可手动生成并复制；不会自动填入。");
    traceAssociation("copy_only","new_editor_unverified_parent");
    const precheckStart=performance.now();
    const account=await refreshAccount(session,session.replyPreflight?.account);
    if(active!==session||session.cancelled||!session.copyOnly)return;
    session.trace?.addDurations({precheck:performance.now()-precheckStart});
    session.trace?.mark("precheck_complete");
    diagnosticTap('mark','account',account?.status==='credits_available'?'credits_available':'account_not_ready');
    if(canGenerateAccount(account)) {
      // A real, trusted Reply click established the newly opened, unique,
      // focused, empty editor. When the user enabled auto-generate, continue
      // the standard full loop using that causal editor, not guessed tweet text.
      // Preserve manual copy for disabled auto or any pending safety gate.
      const autoEnabled=session.preferences.autoGenerateOnReply===true &&
        !stagingGateNext && account.momentumGatePending!==true && !session.momentumGate;
      if(autoEnabled) {
        session.causalQuoteAuto=true;
        traceAssociation("causal_quote_auto","trusted_new_editor");
        session.assistant?.setStatus("已定位新打开的回复框，正在自动生成；仅在复核安全后填入，不自动发布。");
        void generateActive(session.requestId);
      } else {
        session.assistant?.showReady(false);
        session.assistant?.setStatus("未开启自动生成或有待处理权益提示：可手动生成、复制或确认填入。");
      }
    }
    } finally {
      session.offeringQuoteCopyOnly=false;
      if(session.retryQuoteAfterInFlight){
        session.retryQuoteAfterInFlight=false;
        if(active===session&&!session.cancelled&&!session.editor&&!session.copyOnly)
          void offerQuoteCopyOnly(session);
      }
    }
  }
  function enterDetachedCopyOnly(session,reason){
    if(active!==session||session.cancelled||session.editor||session.detachedCopyOnly)return;
    // Source identity is verified by both trusted gestures. Editor identity
    // is NOT verified: never bind, focus, insert or manually confirm fill.
    session.detachedCopyOnly=true;
    session.observer?.disconnect();
    session.refreshAssociation=null;
    clearTimeout(session.acquireTimer);clearTimeout(session.copyOnlyTimer);clearTimeout(session.copyOnlyFastTimer);
    session.anchor=document.documentElement||document.body;
    traceAssociation('copy_only',reason);
    if(session.post.modernButtonReply){
      // Unlike an anchor, a modern native button has no verified target href.
      // Even copy-only switching must wait for the exact fresh B route; the
      // old A editor is never evidence for B, nor a condition for B to proceed.
      const started=performance.now();
      const verifyRoute=()=>{
        if(active!==session||session.cancelled||!hasRuntimeContext())return;
        if(location.href!==session.initialUrl&&api.replyDetector.replyRouteId(location.href,session.initialUrl)===session.post.statusId){
          session.acquireTimer=null;void prepareCurrent(session.requestId);return;
        }
        if(performance.now()-started>=9000){rejectAssociation('association_expired');return;}
        session.acquireTimer=setTimeout(verifyRoute,50);
      };
      verifyRoute();return;
    }
    void prepareCurrent(session.requestId);
  }
  function begin(control, post, activation) {
    if (active?.post?.statusId === post.statusId && active.editor?.isConnected && !active.cancelled && (active.initializing || active.generating || active.assistant?.host?.isConnected)) return;
    if (!hasRuntimeContext()) return;
    // The second trusted, revalidated click owns a fresh request. Retire
    // the prior session only after validation, never on a pointerdown alone.
    if(active){
      // Only an unbound activation may still materialize a late ambiguous
      // composer. A previously verified bound editor that closed is not a
      // quarantine candidate, even when its session expired before closing.
      if(!active.editor&&!active.detachedCopyOnly)quarantineActivation(active.post);
      endSession('switched_post');
    }
    recoveryRequired=false;recoveryReason=null;
    clearLingeringHost(); // A new reply always starts with a clean visual surface.
    if (bindingTimer) { clearInterval(bindingTimer); bindingTimer = null; }
    try { active?.editor?.removeEventListener("input", active.onComposerInput, true); } catch {}
    if (active?.observer) active.observer.disconnect();
    if (active?.assistant?.host?.isConnected) active.assistant.host.remove();
    clearTimeout(active?.acquireTimer);clearTimeout(active?.expiryTimer);clearTimeout(active?.closeCheckTimer);clearTimeout(active?.copyOnlyTimer);clearTimeout(active?.copyOnlyFastTimer);
    const requestId = crypto.randomUUID();
    active = { requestId, post, control, editor: null, assistant: null, generated: false, cancelled: false, initializing: true, attemptedInput: new Set(), initialUrl:activation.initialUrl, activationBaseline:activation.baseline };
    traceAssociation('activated','trusted_reply_click');
    traceAssociation('capture_kind',post.quoteOnly?'quote_only':'own_text');
    // The request ID changes on regeneration; the editor session does not.
    const session = active;
    active.trace = activation.trace;
    // Start only read-only checks on the verified Reply click, before X
    // hydrates the new editor. Both results are still required before the
    // first AI request; every click keeps its own revision-fenced promises.
    // This now helps ordinary replies too, without adding any extra reads.
    session.replyPreflight={
      revision:replyPreferenceRevision,
      behavior:safeSend({type:"REPLY_COPILOT_GET_BEHAVIOR"})
        .then(r=>r?.ok?r:safeSend({type:"REPLY_COPILOT_GET_BEHAVIOR"})),
      account:safeSend({type:"REPLY_COPILOT_ACCOUNT_STATE"})
        .then(r=>r?.ok?r:safeSend({type:"REPLY_COPILOT_ACCOUNT_STATE"}))
    };
    if(activation.detachedCopyOnly){
      enterDetachedCopyOnly(session,'independent_competing_reply');
      return;
    }
    active.association=api.composerAssociation.create({trusted:true,statusId:post.statusId,requestId,now:activation.at,...activation.baseline});
    active.acquireTimer=setTimeout(()=>{
      if (active===session && !session.editor && !session.copyOnly) rejectAssociation("association_expired");
    },9000);
    if(post.hasCapturedQuote&&!post.modernLayout&&!post.legacyDetailIdentity){
      session.copyOnlyFastTimer=setTimeout(()=>{
        void offerQuoteCopyOnly(session,QUOTE_STABILITY_MS);
      },QUOTE_EARLY_CHECK_MS);
      session.copyOnlyTimer=setTimeout(()=>{
        void offerQuoteCopyOnly(session);
      },QUOTE_LEGACY_FALLBACK_MS);
    }
    const locate=()=>{
      if (!hasRuntimeContext() || active!==session || session.cancelled || session.copyOnly || session.detachedCopyOnly) return;
      const found=matchedComposer(post);
      if (!found.editor) return;
      if (active.editor) {
        if (active.editor!==found.editor) {
          // Preserve the verified session through a React media/quote remount.
          // Never repeat generation or silently replay an inserted draft.
          const current=active;
          current.editor.removeEventListener('input',current.onComposerInput,true);
          current.editor=found.editor;
          current.anchor=found.editor.parentElement||found.editor;
          found.editor.addEventListener('input',current.onComposerInput,true);
          clearTimeout(current.closeCheckTimer);current.closeCheckTimer=null;
          traceAssociation('rebound','verified_editor_remount');
          if(current.userTouchedComposer||current.appliedText){
            current.userTouchedComposer=true;
            current.assistant?.setStatus('回复编辑框已更新；原有草稿不会自动重填，可复制建议后自行确认。');
          }
        } else if (active.closeCheckTimer) {
          clearTimeout(active.closeCheckTimer);active.closeCheckTimer=null;
        }
        return;
      }
      clearTimeout(active.acquireTimer);clearTimeout(active.copyOnlyTimer);clearTimeout(active.copyOnlyFastTimer);
      active.editor=found.editor;active.matchedPost=true;
      active.trace?.mark("editor_bound");
      traceAssociation('bound','new_focused_reply_editor');
      const current=active;
      current.initialComposerText=api.composerAdapter.hasContent(found.editor);
      current.userTouchedComposer=false;
      current.onComposerInput=()=>{if(!current.applyingReply)current.userTouchedComposer=true;};
      found.editor.addEventListener('input',current.onComposerInput,true);
      current.anchor=found.editor.parentElement||found.editor;
      current.expiryTimer=setTimeout(()=>{if(active===current){rejectAssociation('operation_expired');}},60000);
      void prepareCurrent(requestId);
    };
    active.refreshAssociation=locate;
    // Coalesce DOM mutation bursts into one microtask scan. Focus and click
    // listeners remain immediate; no 200ms DOM debounce on reply activation.
    const scheduleLocate=()=>{
      if(session.locateScheduled)return;
      session.locateScheduled=true;
      Promise.resolve().then(()=>{
        session.locateScheduled=false;
        if(active===session&&!session.cancelled&&!session.copyOnly)locate();
      });
    };
    // Once associated, ignore ordinary feed mutations that cannot affect
    // this source article, its dialog, the bound editor, or a newly created
    // competing dialog. Never filter unbound sessions: they must reject a
    // wrong target immediately, before a second human Reply gesture.
    const modernObservation=post.modernLayout||post.replyRouteVerified;
    const extraHydrationAttributes=new Set(['data-status','lang','dir','class']);
    const mutationTouchesReply=records=>{
      if(!records?.length)return true; // conservative on unknown records
      const editor=session.editor,article=session.post?.article;
      const dialog=editor?.closest?.('[role="dialog"]');
      const inside=(node,root)=>Boolean(root&&(node===root||root.contains?.(node)));
      return records.some(record=>{
        const raw=record?.target;
        if(!raw||!record?.type)return true;
        const node=raw.nodeType===3?raw.parentElement:raw;
        if(!node)return true;
        if(inside(node,article)||inside(node,dialog)||node===editor)return true;
        if(record.type==='attributes')
          return Boolean(node.contains?.(article)||node.contains?.(dialog)||
            node.contains?.(editor)||
            // A competing dialog can become visible by changing its class
            // alone. Do not drop that change in the modern observer.
            (modernObservation&&extraHydrationAttributes.has(record.attributeName)&&
             (node.closest?.('[role="dialog"]')||node.querySelector?.('[role="dialog"]'))));
        if(record.type==='characterData')return false;
        if(record.type!=='childList')return true;
        const changed=[...(record.addedNodes||[]),...(record.removedNodes||[])];
        if(!changed.length)return true;
        return changed.some(n=>
          n===editor||n===dialog||n===article||
          n?.contains?.(editor)||n?.contains?.(dialog)||n?.contains?.(article)||
          n?.matches?.('[role="dialog"]')||n?.querySelector?.('[role="dialog"]')
        );
      });
    };
    active.observer=new MutationObserver(records=>{
      if(active!==session)return;
      if(session.copyOnly){
        if(!session.copyOnlyEditor?.isConnected)
          session.assistant?.setStatus("X 回复框已变化；本次只能复制已经生成的建议。");
        return;
      }
      if(active.assistant?.host && !active.assistant.host.isConnected && !active.assistantDetachedReported) {
        active.assistantDetachedReported=true;
      }
      const removedEditor=Boolean(active.editor && (active.editor.isConnected===false || records?.some(record=>
        [...(record.removedNodes||[])].some(node=>node===active.editor||node.contains?.(active.editor)))));
      if(removedEditor) {
        // A single observer tick with no visible reply UI is not proof the
        // user closed it: X can detach and remount it around rich media.
        if(!session.closeCheckTimer) session.closeCheckTimer=setTimeout(()=>{
          session.closeCheckTimer=null;
          if(active!==session||session.cancelled)return;
          const facts=api.composerAssociation.snapshot(document,post,session.initialUrl,location.href,performance.now(),quarantinedPosts);
          if(facts.editors.length===0&&facts.visibleDialogCount===0)endSession('reply_closed');
          else locate();
        },350);
      }
      // Never debounce unbound identity checks. For a bound editor, ignore
      // clearly unrelated changes and batch relevant mutation bursts.
      if(session.editor){
        if(mutationTouchesReply(records))scheduleLocate();
      }else {
        // The additional modern-only hydration attributes can be noisy on
        // a virtualized feed. Ignore ONLY batches consisting entirely of
        // those attributes outside the captured source and every dialog.
        // Original acquisition signals, unknown records and focus are
        // still immediate; no timeout or debounce is introduced.
        const onlyUnrelatedHydration=modernObservation&&records?.length&&records.every(record=>{
          const node=record.target,article=session.post?.article;
          return record.type==='attributes'&&extraHydrationAttributes.has(record.attributeName)&&node&&
            node!==article&&!article?.contains?.(node)&&!node.contains?.(article)&&
            !node.closest?.('[role="dialog"]')&&!node.querySelector?.('[role="dialog"]');
        });
        if(!onlyUnrelatedHydration)locate();
      }
    });
    const observedAttributes=['contenteditable','role','aria-hidden','hidden','data-testid','href','data-href','data-engagement-action','data-slot','disabled','readonly'];
    if(modernObservation)observedAttributes.push('inert','aria-disabled','aria-readonly',...extraHydrationAttributes);
    active.observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:observedAttributes});
    locate();
  }
  async function prepareCurrent(requestId) {
    const current = active;
    try {
      // Independent reads start together; both remain mandatory before AI.
      diagnosticTap('mark','prepare','settings_requested');
      const precheckStart = performance.now();
      const accountPending = current.replyPreflight?.account ||
        safeSend({ type: "REPLY_COPILOT_ACCOUNT_STATE" });
      const response = await (current.replyPreflight?.revision===replyPreferenceRevision
        ? current.replyPreflight.behavior
        : safeSend({ type: "REPLY_COPILOT_GET_BEHAVIOR" }));
      if (!contextAlive) return;
      if (active !== current || current.requestId !== requestId || current.cancelled) return;
      if (!response?.ok) throw new Error("无法读取插件设置");
      if(!current.detachedCopyOnly&&(current.post.modernLayout||current.post.legacyDetailIdentity||current.post.detailPreviewSource||current.editor?.localName==='textarea')&&matchedComposer(current.post).editor!==current.editor){
        if(active===current&&!current.cancelled)rejectAssociation('reply_context_unconfirmed');
        return;
      }
      current.preferences = response.preferences; current.initializing = false;
      diagnosticTap('mark','prepare','settings_received');
      if (current.preferences.showFloatingWindow) {
        current.assistant = api.inlineAssistant.mount(current.anchor, (action,data)=>{if(active===current)handleAction(action,data);else if(!active&&lingeringSession?.requestId===current.requestId)handleLingeringAction(action,data);}, { preferences: current.preferences });
        traceAssociation('window',current.assistant?.host?.isConnected?'mounted':'mount_missing');
      } else traceAssociation('window','disabled_by_setting');
      const account = await refreshAccount(current, accountPending);
      if (active !== current || current.requestId !== requestId || current.cancelled) return;
      current.trace?.addDurations({precheck:performance.now()-precheckStart});
      current.trace?.mark("precheck_complete");
      diagnosticTap('mark','account',account?.status==='credits_available'?'credits_available':'account_not_ready');
      if (canGenerateAccount(account)) {
        if(stagingGateNext){
          const sample=stagingGateNext;stagingGateNext=null;
          current.stagingMomentumGate=true;
          current.momentumGate={id:`staging:${sample.stage}`,stage:sample.stage,lease:`staging-${crypto.randomUUID()}`};
          current.momentumPolicy=sample;
          if(!current.assistant)current.assistant=api.inlineAssistant.mount(current.anchor,(action,data)=>{if(active===current)handleAction(action,data);},{preferences:current.preferences});
          current.assistant?.showMomentumGate?.(current.momentumGate,current.momentumPolicy);
          current.trace?.mark('momentum_gate_shown');
          return;
        }
        if(account.momentumGatePending===true){
          const gate=await safeSend({type:'REPLY_COPILOT_MOMENTUM',gate:true});
          if(active!==current||current.requestId!==requestId||current.cancelled)return;
          if(gate?.reminder){
            current.momentumGate=gate.reminder;
            current.momentumPolicy=gate.policy;
            if(!current.assistant)current.assistant=api.inlineAssistant.mount(current.anchor,(action,data)=>{if(active===current)handleAction(action,data);},{preferences:current.preferences});
            current.assistant?.showMomentumGate?.(gate.reminder,current.momentumPolicy);
            return;
          }
        }
        if (current.preferences.autoGenerateOnReply && current.preferences.showFloatingWindow) void generateActive(requestId);
        else { current.assistant?.showReady(current.preferences.autoGenerateOnReply); completeTrace(current,"incomplete"); }
      } else completeTrace(current,"incomplete");
    } catch { if (!contextAlive || active !== current || current.cancelled) return; traceAssociation('window','prepare_failed'); completeTrace(current,"failed"); current.initializing = false; current.assistant = api.inlineAssistant.mount(current.anchor, (action,data)=>{if(active===current&&!current.cancelled)handleAction(action,data);}); current.assistant.setStatus("无法读取插件设置，请打开设置中心检查。"); }
  }
  function canGenerateAccount(value){
    return value?.status==='credits_available'||value?.accountStatus==='credits_available'||
      ((value?.status==='credits_exhausted'||value?.accountStatus==='credits_exhausted')&&value?.canReleaseUnshown===true);
  }
  async function refreshAccount(current, pendingResponse = null) {
    const previousStatus = current.accountStatus;
    const wasPending = current.pendingBinding;
    const response = await (pendingResponse || safeSend({ type: "REPLY_COPILOT_ACCOUNT_STATE" }));
    if (active !== current) return response;
    current.accountStatus = response?.ok ? response.status : "auth_unavailable";
    current.canReleaseUnshown=Boolean(response?.ok&&response.canReleaseUnshown===true);
    current.pendingBinding = Boolean(response?.pending);
    refreshMomentum(current,{surface:true});
    current.assistant?.showAccount(current.canReleaseUnshown?'credits_available':current.accountStatus, current.canReleaseUnshown?null:response?.quota, response?.pending);
    if(current.canReleaseUnshown){current.assistant?.showReady(current.preferences?.autoGenerateOnReply);current.assistant?.setAccountLabel('正在核实未展示额度');}
    if(response?.recoveryRequired){current.assistant?.setStatus('上一条生成未完成，额度仍在预占。可以恢复或放弃后继续。');current.assistant?.showRecovery?.();}
    if ((wasPending || previousStatus !== "credits_available") && !response?.pending && current.accountStatus === "credits_available" && !current.result && !current.generating) current.assistant?.showReady(current.preferences?.autoGenerateOnReply);
    if (response?.pending && !bindingTimer) bindingTimer = setInterval(() => void refreshAccount(current), 3500);
    if (!response?.pending && bindingTimer) { clearInterval(bindingTimer); bindingTimer = null; }
    return response;
  }
  function remountAssistant(current, preferences) {
    current.assistant?.close(); current.assistant = null;
    if ((!preferences.showFloatingWindow&&!current.momentumGate) || current.dismissed || !current.anchor?.isConnected) return;
    current.preferences = preferences;
    current.assistant = api.inlineAssistant.mount(current.anchor, (action,data)=>{if(active===current&&!current.cancelled)handleAction(action,data);else if(!active&&lingeringSession?.requestId===current.requestId)handleLingeringAction(action,data);}, { preferences });
    if (current.appliedText) { current.assistant.showResult(current.result.replies, current.appliedStyle || "natural"); current.assistant.showApplied(); }
    else if (current.result){current.assistant.showResult(current.result.replies, preferences.defaultReplyMode || current.result.defaultStyle || "natural");current.displayResultId=current.requestId;void confirmInline(current,current.requestId);}
    else if (current.generating) current.assistant.showLoading();
    else if(current.momentumGate)current.assistant.showMomentumGate(current.momentumGate,current.momentumPolicy);
    else if (current.accountStatus === "credits_available") current.assistant.showReady(preferences.autoGenerateOnReply);
    else void refreshAccount(current);
  }
  function showFallback(message, anchor) {
    const fallback = api.inlineAssistant.mount(anchor, handleAction, { compact: true, dismissAfterMs: 12_000 });
    active.assistant = fallback; fallback.setStatus(message);
  }
  async function autoFillCurrent(current, requestId, style) {
    const candidate = current.result?.replies?.[style];
    if (current.result?.recommendation === "skip" || typeof candidate !== "string" || !candidate.trim() || current.attemptedInput.has(requestId)) {
      diagnosticTap('mark','fill',current.result?.recommendation==='skip'?'recommendation_skip':current.attemptedInput.has(requestId)?'duplicate_attempt':'candidate_unavailable');
      return;
    }
    const normalized = candidate.trim();
    if (normalized.length % 2 === 0 && normalized.slice(0, normalized.length / 2) === normalized.slice(normalized.length / 2)) {
      diagnosticTap('mark','fill','duplicate_candidate');
      current.assistant?.setStatus("AI 建议本身含有重复文字，请换一种表达；这条未填入回复框。");
      return;
    }
    if (current.initialComposerText || current.userTouchedComposer || api.composerAdapter.hasContent(current.editor)) {
      diagnosticTap('mark','fill','draft_protected');
      current.assistant?.setStatus("回复框已有内容，已保留原文；可以复制建议后自行调整。");
      return;
    }
    current.attemptedInput.add(requestId);
    const valid = () => contextAlive && document.visibilityState === "visible" && document.hasFocus() && active === current && current.requestId === requestId && !current.cancelled && current.editor?.isConnected && !current.userTouchedComposer && !api.composerAdapter.hasContent(current.editor) && matchedComposer(current.post).editor === current.editor;
    if (!valid() || document.activeElement !== current.editor || !api.composerAdapter.focusEmpty(current.editor)) {
      diagnosticTap('mark','fill','not_safe_to_focus');
      current.assistant?.setStatus("回复框已变化，已保留现有内容；可以复制建议后粘贴。");
      return;
    }
    current.applyingReply = true;
    current.trace?.mark("insert_started");
    diagnosticTap('mark','fill','started');
    const insertedEditor=current.editor;
    const inserted = api.composerAdapter.insertOnce(current.editor, requestId, candidate, valid);
    current.applyingReply = false;
    if (!contextAlive || active !== current || current.requestId !== requestId || current.cancelled) return;
    if (!inserted) { void displayEvent(requestId,"fill_failed","fill_rejected","editor"); diagnosticTap('mark','fill','not_accepted'); current.assistant?.setStatus("X 回复框未接受自动填入，可复制建议后粘贴。"); return; }
    await new Promise((resolve) => setTimeout(resolve, 80));
    if (!contextAlive || active !== current || current.requestId !== requestId || current.cancelled) return;
    if (current.userTouchedComposer) {
      diagnosticTap('mark','fill','user_modified');
      current.assistant?.setStatus("回复框已被修改，请核对草稿；建议仍可复制。"); return;
    }
    if (!current.editor?.isConnected || api.composerAdapter.readText(current.editor) !== candidate.trim() ||
        ((current.post.modernLayout||insertedEditor.localName==='textarea')&&(current.editor!==insertedEditor||
          matchedComposer(current.post).editor!==insertedEditor||
          !api.composerAdapter.verifyReadback(insertedEditor,candidate)))) {
      // A translator can mutate one editor. Fence THIS request, not all future posts.
      // insertOnce prevents duplicate insertion for the same requestId.
      diagnosticTap('mark','fill','readback_mismatch');
      current.assistant?.setStatus("本条回复框与建议文字不一致，可复制建议；下一条帖子可继续尝试。");
      return;
    }
    diagnosticTap('mark','fill','verified');
    current.trace?.mark("editor_verified");
    completeTrace(current,"success");
    current.appliedText = candidate.trim(); current.appliedStyle = style;
    await confirmEditor(current,requestId,insertedEditor,candidate);
    if(active!==current||current.cancelled)return;
    current.assistant?.showApplied();
    record("applied", { style, reply: candidate });
  }
  async function confirmQuoteCopyOnlyFill(current,data,{causalAuto=false}={}) {
    const requestId=current?.requestId;
    const editor=current?.copyOnlyEditor;
    const reply=typeof data?.reply==="string"?data.reply:"";
    const style=data?.style;
    const expected=current?.result?.replies?.[style];
    if(!(data?.userGesture === true || (causalAuto && current?.causalQuoteAuto===true)) ||
       !current || active!==current || current.cancelled ||
       !current.copyOnly || current.editor || !editor || !current.post?.hasCapturedQuote ||
       !current.result || current.generating || current.appliedText ||
       typeof expected!=="string" || expected!==reply || !reply.trim() ||
       current.result.recommendation==="skip" || current.copyOnlyInputTouched ||
       current.attemptedInput.has(requestId))return;
    const valid=()=>{
      if(!contextAlive || active!==current || current.cancelled || !current.copyOnly ||
         current.editor || current.requestId!==requestId || !editor.isConnected ||
         current.copyOnlyInputTouched || api.composerAdapter.hasContent(editor) ||
         !document.hasFocus() || document.visibilityState!=="visible")return false;
      const f=api.composerAssociation.snapshot(document,current.post,current.initialUrl,location.href,performance.now(),quarantinedPosts);
      if(!f.routeAllowed || !f.sourceUnchanged || f.editors.length!==1)return false;
      const e=f.editors[0];
      return e.node===editor && e.modal && e.empty &&
        (e.dialog||null)===current.copyOnlyDialog &&
        !e.quarantinedContextMatch && !e.contextStatusId &&
        e.contextMatches===null;
    };
    if(!valid()){
      current.assistant?.setStatus("无法确认回复框仍是刚才的空白编辑框，未填入；可复制建议。");
      return;
    }
    current.attemptedInput.add(requestId);
    if(!api.composerAdapter.focusEmpty(editor)||!valid()){
      current.assistant?.setStatus("无法安全聚焦原回复框，未填入；可复制建议。");
      return;
    }
    current.applyingReply=true;
    current.trace?.mark("insert_started");
    diagnosticTap('mark','fill','started');
    const inserted=api.composerAdapter.insertOnce(editor,requestId,reply,
      ()=>valid()&&document.activeElement===editor);
    current.applyingReply=false;
    if(active!==current||current.cancelled)return;
    if(!inserted){
      void displayEvent(requestId,"fill_failed","fill_rejected","editor");
      diagnosticTap('mark','fill','not_accepted');
      current.assistant?.setStatus("X 未接受此次单次填入，请复制建议，不要反复尝试。");
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,80));
    if(active!==current||current.cancelled)return;
    if(!editor.isConnected||api.composerAdapter.readText(editor)!==reply.trim()){
      diagnosticTap('mark','fill','readback_mismatch');
      current.assistant?.setStatus("回复框已变化，请核对草稿，避免重复填入。");
      return;
    }
    diagnosticTap('mark','fill','verified');
    current.trace?.mark("editor_verified");
    if(causalAuto)completeTrace(current,"success");
    current.appliedText=reply.trim();current.appliedStyle=style;
    await confirmEditor(current,requestId,editor,reply);
    if(active!==current||current.cancelled)return;
    current.assistant?.showApplied();
    record("applied",{style,reply});
    traceAssociation(causalAuto?"auto_filled":"confirmed_fill",
      causalAuto?"trusted_new_editor":"explicit_user_action");
    return true;
  }
  function refreshMomentum(current, options = {}) {
    if (current.momentumRequestPending) {
      current.momentumQueued = {...current.momentumQueued, ...options};
      return;
    }
    current.momentumRequestPending = true;
    const revision = (current.momentumRevision || 0) + 1;
    current.momentumRevision = revision;
    function render(value) {
      if (current.momentumRevision === revision && contextAlive && active === current && !current.cancelled) {
        current.assistant?.setMomentum?.(value, options);
      }
    }
    const message = {type:'REPLY_COPILOT_MOMENTUM', ...options};
    const request = globalThis.ReplyCopilotMomentumPresenter?.request;
    void (request ? request(safeSend, message) : safeSend(message))
      .then(response => {
        render(response);
        if (response?.timeout && typeof options.enabled === 'boolean') current.momentumQueued = {...current.momentumQueued};
      }, () => render({ok:false, status:'unverified'}))
      .catch(() => {})
      .finally(() => {
        current.momentumRequestPending = false;
        const next = current.momentumQueued;
        current.momentumQueued = null;
        if (next && contextAlive && active === current && !current.cancelled) refreshMomentum(current, next);
      });
  }
  function displayEvent(requestId,eventType,reason,surface){
    return safeSend({type:'REPLY_COPILOT_DISPLAY_OUTCOME',requestId,eventType,reason,surface});
  }
  async function confirmVisible(current,requestId,surface,reason,check){
    if(!current||current.visibleRequestId===requestId||current.visiblePendingId===requestId)return current?.displayEvidenceId===requestId||current?.visibleRequestId===requestId;
    current.visiblePendingId=requestId;
    try{
      if(!await globalThis.ReplyCopilotVisibleReply?.afterPaint(()=>contextAlive&&active===current&&!current.cancelled&&check()))return false;
      current.displayEvidenceId=requestId;
      // Never hold the editor or next Reply on a billing network round trip.
      // The evidence was already observed in two frames; the receipt is
      // request-scoped and may finish after the user moves to another post.
      void displayEvent(requestId,'displayed',reason,surface).then(result=>{
        if(result?.ok){current.visibleRequestId=requestId;return;}
        void displayEvent(requestId,'confirmation_failed','confirmation_error',surface);
        if(active===current&&!current.cancelled&&current.requestId===requestId){current.assistant?.setStatus('建议已展示，额度确认暂未完成。可继续下一条；需要时恢复本条。');}
      }).finally(()=>{if(current.visiblePendingId===requestId)current.visiblePendingId=null;});
      return true;
    }finally{if(current.displayEvidenceId!==requestId&&current.visiblePendingId===requestId)current.visiblePendingId=null;}
  }
  function confirmInline(current,requestId,recovery=false){
    return confirmVisible(current,requestId,'inline',recovery?'recovered_visible':'visible_candidate',()=>current.displayResultId===requestId&&(recovery||current.requestId===requestId)&&current.assistant?.hasVisibleReply?.()===true);
  }
  function confirmEditor(current,requestId,editor,value){
    return confirmVisible(current,requestId,'editor','verified_editor',()=>current.requestId===requestId&&globalThis.ReplyCopilotVisibleReply?.visible(editor)===true&&api.composerAdapter.readText(editor)===value.trim());
  }
  async function generateActive(requestId) {
    const current = active;
    if (!current || current.requestId !== requestId || current.cancelled || current.generating || current.generated || current.momentumGate) return;
    if (!canGenerateAccount(current)) { void refreshAccount(current); return; }
    const detached=Boolean(current.detachedCopyOnly);
    const copyOnly=Boolean(current.copyOnly&&!current.editor&&current.post.hasCapturedQuote);
    if(detached){
      if(!current.assistant?.host?.isConnected)return;
    }else if(copyOnly){
      if(!current.copyOnlyEditor?.isConnected||!current.assistant?.host?.isConnected){
        current.assistant?.setStatus("回复框已关闭，请重新点击 Reply。");
        return;
      }
    }else if(!current.editor?.isConnected || matchedComposer(current.post).editor!==current.editor) {
      current.assistant?.setStatus("无法准确匹配原帖和回复框，请打开侧栏继续。");
      return;
    }
    diagnosticTap('mark','generation','requested');
    current.generating = true; current.assistant?.showLoading();
    try {
      current.trace?.mark("background_dispatch");
      const response = await safeSend({ type: "REPLY_COPILOT_GENERATE", requestId, sourceText: current.post.sourceText, sourceUrl: current.post.sourceUrl, performanceEnabled: Boolean(current.trace?.enabled) });
      current.trace?.mark("background_return");
      current.trace?.addDurations(response?.performance?.durations);
      if (!contextAlive) return;
      if (!active || active.requestId !== requestId || active.cancelled ||
         (detached ? !current.assistant?.host?.isConnected
          : copyOnly ? !current.copyOnly||!current.copyOnlyEditor?.isConnected
                    : !active.editor?.isConnected)) {
        if(response?.ok)void displayEvent(requestId,'not_displayed','reply_closed','none');
        return;
      }
      if (!response?.ok) throw Object.assign(new Error(response?.error || "生成失败，请打开侧边栏重试。"), { code: response?.code || "" });
      diagnosticTap('mark','generation','succeeded');
      current.generated = true; current.generating = false; current.result = response.result;
      current.retrySameRequestId = false;
      current.assistant?.setAccountLabel(response.accountLabel);
      const selectedStyle = current.preferences?.defaultReplyMode || response.result.defaultStyle || response.result.default_style || "natural";
      current.assistant?.showResult(response.result.replies, selectedStyle);
      current.displayResultId=requestId;
      // Confirm a paint before automatic insertion can hide the candidate.
      await confirmInline(current,requestId);
      if(active!==current||current.cancelled||current.requestId!==requestId){if(current.displayEvidenceId!==requestId)void displayEvent(requestId,"not_displayed","reply_closed","none");return;}
      current.trace?.mark("candidates_shown");
      void safeSend({ type: "REPLY_COPILOT_ACCOUNT_STATE" }).then((state) => { if (active === current && state?.ok) { current.accountStatus = state.status; current.assistant?.setAccountLabel(state.quota?.totalRemaining != null ? `剩余 ${state.quota.totalRemaining} 次` : response.accountLabel); } });
      if (response.result.recommendation === "skip") { diagnosticTap('mark','fill','recommendation_skip'); current.assistant?.setStatus(`建议先跳过：${response.result.reason}`); }
      else if(detached){
        current.assistant?.showExperimentalFill?.(false);
        current.assistant?.setStatus("本条建议对应刚点击的帖子；回复框身份未确认，仅可复制，不会自动填入。");
      }
      else if(copyOnly) {
        if(current.causalQuoteAuto) {
          const applied=await confirmQuoteCopyOnlyFill(current,{
            style:selectedStyle,
            reply:response.result.replies?.[selectedStyle]
          },{causalAuto:true});
          if(active!==current||current.cancelled)return;
          if(applied!==true) {
            current.assistant?.showExperimentalFill?.(true);
            current.assistant?.setStatus("自动填入未能通过安全检查，建议仍可复制；可检查回复框后手动确认填入。");
          }
        } else {
          current.assistant?.showExperimentalFill?.(true);
          current.assistant?.setStatus("可复制，或点击“确认并填入”对当前回复框执行一次实验性填入；绝不自动发送。");
        }
      }
      else await autoFillCurrent(current, requestId, selectedStyle);
      if(current.displayEvidenceId!==requestId)void displayEvent(requestId,"not_displayed",active!==current||current.cancelled?"reply_closed":"panel_hidden","none");
      // A protected draft, skip recommendation or unsafe focus is not a
      // successful automatic insertion. Count it separately, without text.
      completeTrace(current,"incomplete");
      refreshMomentum(current,{arm:true});
    } catch (error) {
      if(active===current&&current.requestId===requestId){
        diagnosticTap('mark','generation','failed');
        const safeCode=['NETWORK_ERROR','DELIVERY_CONFIRMATION_PENDING','GENERATION_IN_PROGRESS','GENERATION_STATUS_UNKNOWN','GENERATION_RECOVERY_REQUIRED'].includes(error?.code)?error.code:'other_generation_error';
        diagnosticTap('mark','generation',safeCode);
      }
      // A lost runtime response may have reached the Worker. Retire only A,
      // even if its background error handler could not send the receipt.
      if(current.displayEvidenceId!==requestId)void displayEvent(requestId,'not_displayed','generation_error','none');
      if(active!==current||current.cancelled||current.requestId!==requestId)return;
      completeTrace(current,"failed");
      current.generating = false;
      current.retrySameRequestId = false;
      current.assistant?.setStatus(localizeError(error.message || "")); current.assistant?.showRetry();
    }
  }
  function handleLingeringAction(action, data) {
    const session = lingeringSession;
    if (!session || (action !== 'dismiss' && !lingeringHost?.isConnected)) return;
    if (action === 'dismiss') { clearLingeringHost(); return; }
    if (!hasRuntimeContext()) return;
    resetLingeringTimer();
    if (action === 'linger_interaction') return;
    if (action === 'settings') { void safeSend({type:'REPLY_COPILOT_OPEN_SETTINGS'}); return; }
    if (action === 'sidepanel' || action === 'momentum_details') {
      if (session.panelOpenPending) return;
      session.panelOpenPending = true;
      const payload = action === 'sidepanel'
        ? {sourceText:session.sourceText,sourceUrl:session.sourceUrl} : {momentumDetails:true};
      void safeSend({type:'REPLY_COPILOT_OPEN_SIDEPANEL',...payload}).then(response => {
        if (lingeringSession === session) session.assistant?.showPanelError?.(response?.ok ? '' : response?.error || '无法打开侧边栏，请重试。');
      }).finally(() => {session.panelOpenPending = false;});
      return;
    }
    if (action === 'position_changed') {
      void safeSend({type:'REPLY_COPILOT_SET_FLOATING_POSITION',left:data.left,top:data.top}); return;
    }
    if (action === 'toggle_auto_generate' && typeof data.enabled === 'boolean') {
      const previous = session.autoGenerateOnReply;
      session.autoGenerateOnReply = data.enabled;
      void safeSend({type:'REPLY_COPILOT_SET_AUTO_GENERATE',enabled:data.enabled}).then(response => {
        if (!response?.ok && lingeringSession === session) {
          session.autoGenerateOnReply = previous;
          session.assistant?.setAutoGenerate?.(previous);
          session.assistant?.setStatus?.('设置保存失败，请重试。');
        }
      });
      return;
    }
    if (action === 'selected' || action === 'copied') {
      void safeSend({type:'REPLY_COPILOT_HISTORY',requestId:session.requestId,
        sourceText:session.sourceText,sourceUrl:session.sourceUrl,event:action,style:data.style,reply:data.reply});
      return;
    }
    if (action === 'feedback') {
      void safeSend({type:'REPLY_COPILOT_FEEDBACK',requestId:session.requestId,...data}); return;
    }
    if (action === 'momentum_original') { void safeSend({type:'REPLY_COPILOT_OPEN_ORIGINAL'}); return; }
    // An expired native reply editor must never be reused for generate,
    // regeneration, recovery, or automatic insertion (even after a click).
    session.assistant?.setStatus?.('本次回复窗口已关闭。请点击帖子下方的回复按钮开始新的回复。');
  }
  function handleAction(action, data) {
    if (!active) { handleLingeringAction(action, data); return; }
    const current = active;
    if (action === "dismiss") {
      if(current.displayEvidenceId!==current.requestId&&(current.generating||current.result))void displayEvent(current.requestId,'not_displayed','user_cancelled','none');
      current.cancelled = true; current.dismissed = true;
      current.observer?.disconnect();
      try { current.editor?.removeEventListener("input", current.onComposerInput, true); } catch {}
      current.copyOnlyEditor?.removeEventListener?.("input",current.onCopyOnlyInput,true);
      void safeSend({ type: "REPLY_COPILOT_CANCEL", requestId: current.requestId });
      current.assistant = null;
      if (bindingTimer) { clearInterval(bindingTimer); bindingTimer = null; }
      return;
    }
    if (!hasRuntimeContext()) return;
    if (action === "settings") { void safeSend({ type: "REPLY_COPILOT_OPEN_SETTINGS" }); return; }
    if (action === "sidepanel" || action === "momentum_details") {
      if (current.panelOpenPending) return;
      current.panelOpenPending = true;
      const payload = action === "sidepanel"
        ? {sourceText:current.post?.sourceText,sourceUrl:current.post?.sourceUrl} : {momentumDetails:true};
      void safeSend({type:"REPLY_COPILOT_OPEN_SIDEPANEL",...payload}).then(response => {
        if (active === current && !current.cancelled) {
          current.assistant?.showPanelError?.(response?.ok ? "" : response?.error || "无法打开侧边栏，请重试。");
        }
      }).finally(() => { current.panelOpenPending = false; });
      return;
    }
    if(action==='momentum_refresh'){refreshMomentum(current,{refresh:true});return;}
    if(action==='momentum_toggle'){refreshMomentum(current,{enabled:data.enabled,scope:data.scope});return;}
    if(action==='momentum_presented'){void safeSend({type:'REPLY_COPILOT_MOMENTUM',presented:data});return;}
    if(action==='momentum_dnd'){refreshMomentum(current,{dnd:true});return;}
    if(action==='momentum_original'){void safeSend({type:'REPLY_COPILOT_OPEN_ORIGINAL'});return;}
    if(action==='momentum_gate_dismiss'||action==='momentum_gate_dnd'){
      if(current.gateResolving||!current.momentumGate||current.momentumGate.id!==data.id||current.momentumGate.lease!==data.lease)return;
      current.gateResolving=true;
      if(current.stagingMomentumGate){
        current.gateResolving=false;current.stagingMomentumGate=false;current.momentumGate=null;
        current.assistant?.resolveMomentumGate?.();
        current.assistant?.setStatus('Staging 模拟已解除；本次未调用 AI，也未填入或修改真实提醒记录。');
        completeTrace(current,'incomplete');return;
      }
      void safeSend({type:'REPLY_COPILOT_MOMENTUM',presented:{id:data.id,lease:data.lease},dnd:action==='momentum_gate_dnd'}).then(response=>{
        if(active!==current||current.cancelled)return;
        if(!response?.confirmed){current.assistant?.momentumGateError?.('暂时无法保存选择，请保持页面开启后重试。');return;}
        current.momentumGate=null;current.assistant?.resolveMomentumGate?.();
        if(!current.detachedCopyOnly&&(!current.editor?.isConnected||matchedComposer(current.post).editor!==current.editor))return;
        if(!current.detachedCopyOnly&&(current.userTouchedComposer||api.composerAdapter.hasContent(current.editor))){
          current.assistant?.setStatus('已保留你正在编辑的草稿，本次不会自动填入。');return;
        }
        if(current.preferences?.autoGenerateOnReply&&current.accountStatus==='credits_available')void generateActive(current.requestId);
        else current.assistant?.showReady(current.preferences?.autoGenerateOnReply);
      }).catch(()=>{if(active===current)current.assistant?.momentumGateError?.('暂时无法保存选择，请重试。');}).finally(()=>{current.gateResolving=false;});
      return;
    }
    if (action === "toggle_auto_generate") {
      if (typeof data.enabled !== "boolean") return;
      current.preferences = { ...current.preferences, autoGenerateOnReply: data.enabled };
      void safeSend({ type: "REPLY_COPILOT_SET_AUTO_GENERATE", enabled: data.enabled }).then((response) => { if (!response?.ok) { current.assistant?.setAutoGenerate(!data.enabled); current.assistant?.setStatus("保存开关失败，请重试。"); } });
      if (!current.generating && !current.result && ['credits_available'].includes(current.accountStatus)) current.assistant?.showReady(data.enabled);
      return;
    }
    if (action === "register" || action === "login") { void safeSend({ type: "REPLY_COPILOT_BEGIN_BINDING", mode: action }).then((response) => { if (response?.ok) void refreshAccount(current); else current.assistant?.setStatus(response?.error || "无法打开官网，请重试。"); }); return; }
    if (action === "pricing") { void safeSend({ type: "REPLY_COPILOT_OPEN_PRICING" }); return; }
    if (action === "check-account") { void refreshAccount(current); return; }
    if (action === "position_changed") { void safeSend({ type: "REPLY_COPILOT_SET_FLOATING_POSITION", left: data.left, top: data.top }); return; }
    if (action === "confirm-fill") {
      if(current.detachedCopyOnly)return;
      void confirmQuoteCopyOnlyFill(current,data);
      return;
    }
    if(action==="display_visibility_changed"){if(current.displayResultId)void confirmInline(current,current.displayResultId);return;}
    if (action === "generate") { void generateActive(current.requestId); return; }
    if(action==='recover-generation'||action==='abandon-generation'){
      if(current.recovering)return;
      current.recovering=true;current.assistant?.showLoading('正在检查上一条生成…');
      void safeSend({type:'REPLY_COPILOT_RECOVER_GENERATION',abandon:action==='abandon-generation',requestId:current.requestId}).then(async response=>{
        if(active!==current||current.cancelled)return;
        if(!response?.ok)throw Error(response?.error||'恢复未完成，请稍后再试。');
        await refreshAccount(current);
        if(active!==current||current.cancelled)return;
        current.generating=false;current.generated=false;current.retrySameRequestId=false;
        if(response.state==='ready'&&response.requestId!==current.requestId){
          // A recovered result for a different post is copy-only. Never insert it
          // into the currently associated editor or mistake it for this request.
          current.assistant?.showResult(response.result.replies,response.result.defaultStyle||'natural');
          current.displayResultId=response.requestId;
          await confirmInline(current,response.requestId,true);
          refreshMomentum(current,{arm:true});
          current.assistant?.setStatus('上一条回复已恢复，仅供复制；当前帖子可点击重试生成。');current.assistant?.showRetry();return;
        }
        if(response.state!=='ready')current.requestId=crypto.randomUUID();
        void generateActive(current.requestId);
      }).catch(error=>{if(active===current){current.assistant?.setStatus(error.message||'暂时无法恢复，请重试。');current.assistant?.showRecovery?.();}}).finally(()=>{current.recovering=false;});
      return;
    }
    if (action === "regenerate") {
      const retryPending = current.retrySameRequestId;
      if (!retryPending){
        if(current.displayEvidenceId!==current.requestId&&(current.generating||current.result))
          void displayEvent(current.requestId,'not_displayed','user_cancelled','none');
        void safeSend({ type: "REPLY_COPILOT_CANCEL", requestId: current.requestId });
      }
      const requestId = retryPending ? current.requestId : crypto.randomUUID();
      current.requestId = requestId; current.generated = false; current.generating = false;
      current.retrySameRequestId = false;
      current.assistant?.showLoading("正在重新生成…");
      void generateActive(requestId);
      return;
    }
    if (action === "selected" || action === "select") { record("selected", data); return; }
    if (action === "copied") { record("copied", data); return; }
    if (action === "feedback") { void safeSend({ type: "REPLY_COPILOT_FEEDBACK", requestId: current.requestId, ...data }); return; }
    if (action === "manually_confirmed") { record("manually_confirmed", data); return; }
  }
  globalThis.ReplyCopilotStagingSurface?.register({
    getAssistant(){const assistant=active?.assistant;return active?.editor?.isConnected&&!active.cancelled&&assistant?.host?.isConnected?assistant:null;},
    armNextReply(sample){if(!sample||![1,2,3].includes(sample.stage)||typeof sample.titleZh!=='string'||typeof sample.bodyZh!=='string')return false;stagingGateNext=Object.freeze({stage:sample.stage,titleZh:sample.titleZh,bodyZh:sample.bodyZh});return true;}
  });
  // Explicit local probe from our side panel only. Never send post text,
  // URLs, IDs, account information, DOM fragments or raw errors.
  function onRuntimeMessage(message,sender,sendResponse) {
    if (!hasRuntimeContext()) return false;
    if(['REPLY_COPILOT_DIAGNOSTIC_ARM','REPLY_COPILOT_DIAGNOSTIC_FINISH','REPLY_COPILOT_DIAGNOSTIC_CANCEL'].includes(message?.type)){
      if(sender?.id!==chrome.runtime.id||sender?.url!==chrome.runtime.getURL('sidepanel/sidepanel.html'))return false;
      if(!recorder||typeof message.captureId!=='string'||!/^[a-f0-9-]{36}$/.test(message.captureId)){sendResponse({ok:false});return false;}
      try{
        if(message.type==='REPLY_COPILOT_DIAGNOSTIC_ARM'){recorder.start(message.captureId);sendResponse({ok:true});}
        else if(message.type==='REPLY_COPILOT_DIAGNOSTIC_CANCEL'){recorder.cancel(message.captureId);sendResponse({ok:true});}
        else sendResponse({ok:true,reproduction:recorder.finish(message.captureId)});
      }catch{sendResponse({ok:false});}
      return false;
    }
    if(message?.type==='REPLY_COPILOT_LOCAL_DIAGNOSTICS'){
      if(sender?.id!==chrome.runtime.id||sender?.url!==chrome.runtime.getURL('sidepanel/sidepanel.html'))return false;
      try{
        const host=active?.assistant?.host||lingeringHost;
        let windowState='absent';
        if(host?.isConnected){
          const rect=host.getBoundingClientRect(),style=getComputedStyle(host);
          windowState=style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0&&
            rect.right>0&&rect.bottom>0&&rect.left<innerWidth&&rect.top<innerHeight?'visible':'not_visible';
        }
        const baseline=api.composerAssociation.baseline(document);
        let extra={};try{if(layoutApi)extra=diagnosticSnapshot();}catch{}
        sendResponse({ok:true,schema:1,replyControlPresent:Boolean(document.querySelector('article [data-testid="reply"]')),
          visibleEditors:Math.min(100,baseline.visibleEditorCount),replyDialogs:Math.min(100,baseline.baselineModalCount),
          windowState,events:associationEvents.slice(-12).map(({stage,reason})=>({stage,reason})),...extra});
      }catch{sendResponse({ok:false,schema:1});}
      return false;
    }
    if (message?.type === "REPLY_COPILOT_PERFORMANCE_STATE") { performanceEnabled=message.enabled===true; return false; }
    if(message?.type === "REPLY_COPILOT_MOMENTUM_CHANGED"){if(active)refreshMomentum(active);momentumEntry?.sync();return false;}
    if (message?.type !== "REPLY_COPILOT_SETTINGS_CHANGED" || !active?.editor?.isConnected) return false;
    const current = active, requestId = current.requestId, revision = ++settingsRevision;
    void safeSend({ type: "REPLY_COPILOT_GET_BEHAVIOR" }).then((response) => {
      if (!contextAlive) return;
      if (!active || active.requestId !== requestId || !response?.ok || revision !== settingsRevision) return;
      const needsRemount = current.preferences?.showFloatingWindow !== response.preferences.showFloatingWindow;
      current.preferences = response.preferences;
      if (needsRemount) remountAssistant(current, response.preferences);
      else { current.assistant?.setAutoGenerate(response.preferences.autoGenerateOnReply); if (!current.generating && !current.result && ['credits_available'].includes(current.accountStatus)) current.assistant?.showReady(response.preferences.autoGenerateOnReply); void refreshAccount(current); }
    }).catch(() => {});
    return false;
  }
  try { chrome.runtime.onMessage.addListener(onRuntimeMessage); } catch { stopInvalidContext(); return; }
  function captureActivation(event) {
    if (!event.isTrusted || !hasRuntimeContext()) return;
    if (event.type==='keydown' && !['Enter',' '].includes(event.key)) {
      if(event.key==='Escape')rejectAssociation('cancelled_by_user');
      return;
    }
    diagnosticTap('gesture',event,'activation');
    const control=api.replyDetector.findReplyControl(event.target,event);
    if (recoveryRequired) recoverAfterQuiescence();
    // X's composer has its own Reply/submit controls, but a media viewer
    // may ALSO be a dialog containing a genuine post Reply button.
    // Only suppress dialog controls that are not inside a post article.
    if (control?.closest('[role="dialog"]') && !control.closest('article')) return;
    // X can remove/hide its modal before our MutationObserver callback runs.
    // Reconcile the already-bound node synchronously before classifying a new
    // trusted gesture as competition. Never reset an ambiguous unbound session.
    if (active?.copyOnly && !active.cancelled && control) {
      const prior=api.composerAssociation.snapshot(document,active.post,active.initialUrl,location.href,performance.now(),quarantinedPosts);
      if(prior.editors.length===0&&prior.visibleDialogCount===0)endSession("reply_closed");
    }
    if (active?.editor && !active.cancelled) {
      // A new trusted Reply click is an explicit switch. If the old dialog
      // has actually disappeared, release it synchronously instead of
      // treating the new click as competition during the 350ms close grace.
      // A visible editor/dialog still blocks concurrent reply targets.
      if(control) {
        const prior=api.composerAssociation.snapshot(document,active.post,active.initialUrl,location.href,performance.now(),quarantinedPosts);
        if(prior.editors.length===0&&prior.visibleDialogCount===0) endSession('reply_closed');
        else refreshAssociation();
      } else refreshAssociation();
    }
    // A stale/ambiguous native editor may prohibit insertion, not a new
    // verified post's generation. The next validated click gets copy-only.
    if (!control || control.closest('[data-zane-reply-copilot]')) {
      pendingActivation=null;
      // Observe only the user's navigation gesture, never scan the feed.
      // The next verified detail click must name the same ID and route.
      if(!active&&!recoveryRequired&&event.type==='pointerdown'&&event.button===0&&
         !event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
        const target=event.target;
        const article=target?.closest?.('article');
        if(article&&!target.closest('[data-zane-reply-copilot],[role="dialog"],button,[role="button"],[contenteditable="true"]')){
          const preview=api.composerAssociation.captureTimelinePreview?.(article,location.href);
          if(preview)timelineNavigationPreview={preview,at:performance.now()};
        }
      }
      // Translation overlays and unrelated page clicks must not poison the
      // pending reply. A second real composer action still cancels safely.
      if(active&&!active.cancelled&&!active.editor&&!active.detachedCopyOnly&&
         (event.target?.closest?.('[contenteditable="true"][role="textbox"],[data-testid="tweetTextarea_0"][contenteditable="true"]')||
          ((active.post?.modernLayout||active.post?.replyRouteVerified)&&event.target?.closest?.('[role="dialog"] textarea'))))
        rejectAssociation('competing_activation');
      return;
    }
    const post=api.postExtractor.extractPost(control.closest('article'));
    if (!post.ok) {
      // Only on a failed verified Reply gesture; never log text or URLs.
      traceAssociation("capture_failed",post.reason||"unknown_post");
      pendingActivation=null;return;
    }
    // For a modern link, independently compare the target encoded in the
    // native Reply anchor with the extracted canonical outer post.
    const nativeReplyId=control.localName==='a'?api.replyDetector.replyTargetId(control):null;
    if((post.modernLayout&&control.localName==='a')||nativeReplyId){
      if(nativeReplyId!==post.statusId){
        traceAssociation('capture_failed','post-context-incomplete');pendingActivation=null;return;
      }
      post.replyRouteVerified=true;
    } else if(post.modernLayout&&(active||recoveryRequired||!new URL(location.href).pathname.startsWith('/compose/'))&&
              api.replyDetector.isModernNativeReplyButton(control)){
      // A button has no href: freeze its click evidence without claiming
      // that the reply route is already verified.
      post.modernButtonReply=true;
    }
    traceAssociation('capture','reply_control_recognized');
    let timelinePreview=null;
    if(timelineNavigationPreview){
      const {preview,at}=timelineNavigationPreview;
      // Read once; never reapply stale data to another click or post.
      timelineNavigationPreview=null;
      try{
        const route=new URL(location.href),source=new URL(preview.sourceUrl);
        if(performance.now()-at<=120000&&route.origin===source.origin&&
           route.pathname.replace(/\/$/,'')===source.pathname.replace(/\/$/,'')&&
           preview.statusId===post.statusId&&preview.sourceUrl===post.sourceUrl)
          timelinePreview=preview;
      }catch{}
    }
    const baseline=api.composerAssociation.baseline(document,post);
    // Preserve first-activation safety: an unrelated preexisting composer
    // is not sufficient authorization for a paid copy-only generation.
    // Only a previously captured Reply session may justify this fallback.
    const detachedCopyOnly=Boolean(recoveryRequired||(active&&(
      baseline.baselineModalCount>0||(!active.cancelled&&(!active.detachedCopyOnly||active.activationBaseline?.baselineModalCount===0))
    )));
    pendingActivation={control,post:Object.freeze(api.composerAssociation.capturePost(post,location.href,timelinePreview)),baseline,detachedCopyOnly,at:performance.now(),initialUrl:location.href};
  }
  function onDocumentClick(event) {
    const clickAt = performance.now();
    if (!hasRuntimeContext() || !event.isTrusted) return;
    diagnosticTap('gesture',event,'click');
    const control=api.replyDetector.findReplyControl(event.target,event);
    if (control?.closest('[role="dialog"]') && !control.closest('article')) return;
    if (!control || control.closest('[data-zane-reply-copilot]')) return;
    const activation=pendingActivation;pendingActivation=null;
    if (!activation || activation.blocked || performance.now()-activation.at>1500) {
      traceAssociation("click_failed",!activation?"no_pointer_activation":activation.blocked?"blocked_activation":"activation_expired");
      return;
    }
    const live=api.postExtractor.extractPost(control.closest('article'));
    if (!live.ok || live.statusId!==activation.post.statusId ||
        (activation.post.replyRouteVerified&&api.replyDetector.replyTargetId(control)!==activation.post.statusId)||
        (activation.post.modernButtonReply&&
          (control!==activation.control||!live.modernLayout||!api.replyDetector.isModernNativeReplyButton(control)))) {
      traceAssociation("click_failed",!live.ok?(live.reason||"unverified_post"):"source_id_changed");
      return;
    }
    activation.trace = performanceApi?.createTrace({enabled:performanceEnabled,startAt:clickAt});
    activation.trace?.mark("reply_click",clickAt);
    begin(control,activation.post,activation);
  }
  function refreshAssociation(){active?.refreshAssociation?.();}
  function onBeforeInput(event) {
    // Do not let translator/search-field input cancel an awaiting reply.
    // Real DOM events identify a reply dialog editor; synthetic/custom editor
    // nodes without .closest still use the original baseline identity fence.
    if(!event.isTrusted||!active||active.cancelled||active.editor||active.detachedCopyOnly)return;
    const editor=event.target?.closest?.('[contenteditable="true"][role="textbox"],[data-testid="tweetTextarea_0"][contenteditable="true"]')||
      (active.post?.modernLayout?event.target?.closest?.('[role="dialog"] textarea'):null);
    if(active.copyOnly && editor===active.copyOnlyEditor){
      active.copyOnlyInputTouched=true;
      return;
    }
    const genuine=Boolean(editor?.closest?.('[role="dialog"]')) ||
      (!event.target?.closest && api.composerAssociation.baseline(document).baselineEditors.includes(event.target));
    if(genuine)rejectAssociation('user_input_before_binding');
  }
  function setMomentumEntry(show) {
    if (!contextAlive) return;
    if (show && !momentumEntry) {
      try { momentumEntry = globalThis.ReplyCopilotMomentumPresenter.mountEntry(safeSend); } catch {}
    } else if (!show) {
      momentumEntry?.remove();
      momentumEntry = null;
    }
  }
  let momentumPreferenceRevision = 0;
  function onMomentumPreference(changes, area) {
    if (area !== 'local' || !changes.behaviorPreferences) return;
    replyPreferenceRevision++;
    const {oldValue, newValue} = changes.behaviorPreferences;
    if ((oldValue?.showMomentumEntry !== false) === (newValue?.showMomentumEntry !== false)) return;
    momentumPreferenceRevision++;
    setMomentumEntry(newValue?.showMomentumEntry !== false);
  }
  if (globalThis.ReplyCopilotMomentumPresenter && window.top === window) try {
    chrome.storage.onChanged.addListener(onMomentumPreference);
    const initialRevision = momentumPreferenceRevision;
    void chrome.storage.local.get('behaviorPreferences').then(({behaviorPreferences}) => {
      if (initialRevision === momentumPreferenceRevision) setMomentumEntry(behaviorPreferences?.showMomentumEntry !== false);
    }).catch(() => {});
  } catch {}
  // Run only while the foreground X tab is in use. No alarms, offscreen
  // documents, extra manifest permissions, remote keepalive or paid request.
  document.addEventListener('visibilitychange',reconcileLocalWarm);
  window.addEventListener('focus',reconcileLocalWarm);
  window.addEventListener('blur',reconcileLocalWarm);
  scheduleLocalWarm();
  void safeSend({type:"REPLY_COPILOT_PERFORMANCE_STATE"}).then(response=>{performanceEnabled=response?.enabled===true;});
  document.addEventListener('pointerdown',captureActivation,true);
  document.addEventListener('keydown',captureActivation,true);
  document.addEventListener('focusin',refreshAssociation,true);
  document.addEventListener('beforeinput',onBeforeInput,true);
  window.addEventListener('popstate',refreshAssociation);
  document.addEventListener('click',onDocumentClick,true);
})();
