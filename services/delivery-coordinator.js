import {withLocalRecordWrite} from "./local-record-write.js";
// Delivery coordination. No token, raw request or result is logged. Pending
// inputs live in trusted extension local storage, so worker suspension does
// not erase the exact payload required by the server's idempotency contract.
const PENDING='pendingAiDelivery';
const PENDING_INDEX='pendingAiDeliveries';
const COMPLETED='completedAiDeliveries';
const MAX_PENDING=8;
// Visible mode never requires resolving earlier drafts to start a new ID.
// Bounded local recovery is a convenience, not the server quota authority.
const MAX_VISIBLE_PENDING=32;
const TERMINAL_REASONS=new Set(['reply_closed','context_changed','user_cancelled','generation_error','render_timeout','candidate_unavailable']);
const terminalOutcome=o=>o?.eventType==='not_displayed'&&o.surface==='none'&&TERMINAL_REASONS.has(o.reason);
const durableOutcome=o=>terminalOutcome(o)||o?.eventType==='displayed';
const outcomeKey=(ownerId,id)=>ownerId+':'+id;
const PENDING_TTL_MS=20*60*1000;
// Legacy single-slot state remains readable for backwards compatibility.
// Never evict a live unsettled request simply to begin another paid generation.
function pendingEntries(index,legacy,now){
  const unique=new Map();
  for(const row of [...(Array.isArray(index)?index:[]),legacy]){
    if(!row||typeof row.ownerId!=='string'||!row.ownerId||
      typeof row.input?.requestId!=='string'||!row.input.requestId||
      !Number.isFinite(row.createdAt)||row.createdAt<0||
      now-row.createdAt>PENDING_TTL_MS||row.createdAt>now+60000)continue;
    unique.set(row.ownerId+':'+row.input.requestId,row);
  }
  return [...unique.values()].sort((a,b)=>a.createdAt-b.createdAt);
}
const UNCERTAIN=new Set(['NETWORK_ERROR','DELIVERY_CONFIRMATION_PENDING','GENERATION_IN_PROGRESS','GENERATION_STATUS_UNKNOWN','GENERATION_RECOVERY_REQUIRED']);
const RELEASED=new Set(['GENERATION_FAILED','IDEMPOTENCY_RESULT_EXPIRED','GENERATION_ABANDONED','DELIVERY_NOT_AVAILABLE']);
// A client parser rejection is conclusive for this extension, but does NOT
// mean the server's delivery reservation was released or debited. Never ACK it.
const LOCAL_UNREADABLE='CLIENT_RESPONSE_INCOMPATIBLE';
const CAN_ADVANCE=new Set([...RELEASED,LOCAL_UNREADABLE]);
const fail=(code,message)=>Object.assign(new Error(message),{code});
const sameSource=(a,b)=>a.requestId===b.requestId&&a.sourceText===b.sourceText&&a.sourceUrl===b.sourceUrl;
function envelope(input){
  return JSON.parse(JSON.stringify(Object.fromEntries(['requestId','sourceText','sourceUrl','voiceProfile','recentHistory','styleStats','replyStyle'].map(key=>[key,input[key]]))));
}
export class DeliveryCoordinator {
  constructor({storage,createClient,getAccountId,clock=Date.now,waitTimeoutMs=35000,completion=null,fastPostSwitch=false,visibleDelivery=false,getSessionToken=null}){
    this.storage=storage;this.createClient=createClient;this.getAccountId=getAccountId;this.clock=clock;this.tail=Promise.resolve();this.lastQuota=null;this.lastSubscription=null;this.waitTimeoutMs=waitTimeoutMs;this.fenced=new Set();this.memory=[];this.storageTail=Promise.resolve();this.recoveries=new Map();this.pendingMemory=null;this.completion=completion;this.fastPostSwitch=fastPostSwitch;this.requestTails=new Map();this.visibleDelivery=visibleDelivery;this.getSessionToken=getSessionToken;this.displayTails=new Map();this.requestOwners=new Map();this.outcomeIntents=new Map();
  }
  generateReplies(input){
    // Snapshot before awaiting: mutable settings/history must not change a replay.
    const frozen=envelope(input),signal=input.signal;
    const deadline={expired:false};
    // Different posts must not wait behind an old request's 35-second UI
    // deadline. The server's authenticated recovery/abandon contract remains
    // authoritative for quotas, idempotency and any uncertain provider work.
    // Opt in only for the real hosted Chrome runtime. Legacy unit fixtures
    // and non-hosted clients preserve their established serialized protocol.
    // Preserve per-request ordering even after intervening requests:
    // A -> B -> A must not start two provider attempts for A.
    // Different request IDs remain independent in the hosted fast path.
    const previousForId=this.requestTails.get(frozen.requestId);
    const previous=previousForId||(!this.fastPostSwitch?this.tail.catch(()=>{}):Promise.resolve());
    const run=previous.then(()=>{if(deadline.expired)throw fail('REQUEST_CANCELLED','等待已结束，请重新操作。');return this.run(frozen,signal,input.performanceTrace,()=>!deadline.expired&&(!this.visibleDelivery||!signal?.aborted));});
    let timer;
    const bounded=Promise.race([run,new Promise((_,reject)=>{timer=setTimeout(()=>{deadline.expired=true;reject(fail('GENERATION_RECOVERY_REQUIRED',this.visibleDelivery?'本条生成超时，可立即继续下一条。':'上一条生成未完成。可以恢复上一条，或放弃并重新生成。'));},this.waitTimeoutMs);})]).catch(error=>{
      // A failed visible-mode generation never returned a usable draft to
      // its caller. Stage the owner-bound terminal intent BEFORE exposing the
      // rejection, not after a separate UI/background cancellation message.
      // A same-ID replay that was already ready/displayed is not disposable.
      const known=this.requestOwners.get(frozen.requestId);
      if(this.visibleDelivery&&known&&!known.ready){
        this.stageOutcome(known.ownerId,{requestId:frozen.requestId,eventType:'not_displayed',reason:signal?.aborted?'user_cancelled':'generation_error',surface:'none'});
      }
      throw error;
    }).finally(()=>clearTimeout(timer));
    const settled=bounded.catch(()=>{});
    this.requestTails.set(frozen.requestId,settled);
    // Delete only our own entry; later retries may have replaced it.
    const release=()=>{if(this.requestTails.get(frozen.requestId)===settled)this.requestTails.delete(frozen.requestId);};
    void bounded.then(release,release);
    this.tail=settled;return bounded;
  }
  async run(input,signal,performanceTrace,canStart=()=>true){
    if(signal?.aborted)throw fail('REQUEST_CANCELLED','本次回复操作已结束。');
    // Read independent local recovery data and auth identity in parallel.
    // Reuse only this freshly read token inside the owner lookup; the
    // post-lookup live-token check and AccountClient transport fence stay.
    const tokenPromise=this.visibleDelivery&&this.getSessionToken?Promise.resolve(this.getSessionToken()):Promise.resolve(undefined);
    const storedPromise=performanceTrace ? performanceTrace.measure("delivery_storage",()=>this.storage.get([PENDING,COMPLETED,...(this.fastPostSwitch?[PENDING_INDEX]:[])])) : this.storage.get([PENDING,COMPLETED,...(this.fastPostSwitch?[PENDING_INDEX]:[])]);
    const ownerLookup=async()=>this.getAccountId(await tokenPromise);
    const [expectedToken,ownerId,stored]=await Promise.all([
      tokenPromise,
      performanceTrace ? performanceTrace.measure("owner_check",ownerLookup) : ownerLookup(),
      storedPromise,
    ]);
    if(typeof ownerId!=='string'||!ownerId||(expectedToken!==undefined&&(!expectedToken||expectedToken!==await this.getSessionToken())))throw fail('AUTH_REQUIRED','请重新连接账户。');
    const entries=this.fastPostSwitch?pendingEntries(stored[PENDING_INDEX],stored[PENDING]||this.pendingMemory,this.clock()):[];
    let pending=(this.fastPostSwitch?entries.find(row=>row.ownerId===ownerId&&row.input.requestId===input.requestId)||
      entries.filter(row=>row.ownerId===ownerId).at(-1):null)||stored[PENDING]||this.pendingMemory;
    let completed=[...(stored[COMPLETED]||[]),...this.memory].filter(row=>row.ownerId===ownerId&&this.clock()-row.completedAt<600000);
    const same=completed.find(row=>row.input.requestId===input.requestId);
    if(same){
      if(!sameSource(same.input,input))throw fail('IDEMPOTENCY_CONFLICT','同一生成请求不能用于不同内容。');
      if(this.completion&&!same.localRecordsCommitted)await this.remember(same,completed);
      this.lastQuota=same.quota;this.lastSubscription=null;return same.raw;
    }
    if(pending?.ownerId!==ownerId||this.fenced.has(ownerId+':'+pending?.input?.requestId))pending=null;
    // A fresh, different Reply must not await the old provider or recovery.
    // The old request retains its independent server quota and ACK contract.
    // Same-ID retries still use the original immutable payload/recovery path.
    if(pending && !(this.fastPostSwitch && pending.input.requestId!==input.requestId)){
      if(pending.input.requestId===input.requestId&&!sameSource(pending.input,input))throw fail('IDEMPOTENCY_CONFLICT','同一生成请求不能用于不同内容。');
      try{
        // On a different post, do NOT regenerate a missing old request and do
        // NOT wait for its client-side generation promise. Ask the server to
        // safely retire a running old request with the existing fenced, rate-
        // limited endpoint. A ready valid result still requires normal ACK.
        const different=pending.input.requestId!==input.requestId;
        const client=different&&this.fastPostSwitch?this.createClient():null;
        const recovered=different&&typeof client?.recoverGeneration==='function'
          ?await this.finishSuperseded(pending,completed,client,performanceTrace)
          :await this.deliver(pending,completed,performanceTrace,canStart,true,{expectedToken,stored});
        completed=recovered.completed;
        if(!different)return recovered.raw;
      }catch(error){
        // A fully resolved or unusable old request must never poison the next.
        // Network and unconfirmed settlement remain fenced to prevent double debit.
        if(!CAN_ADVANCE.has(error?.code))throw error;
        if(pending.input.requestId===input.requestId)throw error;
      }
    }
    if(signal?.aborted)throw fail('REQUEST_CANCELLED','本次回复操作已结束。');
    // Fast path: let the atomic generate reservation detect a server orphan.
    // No active/history scan is needed for a fresh request with no local pending.
    if(!canStart())throw fail('REQUEST_CANCELLED','等待已结束，请重新操作。');
    const record={ownerId,input,createdAt:this.clock()};
    if(this.fastPostSwitch){
      // Hosted fast-switch must be recoverable across MV3 service-worker restart.
      // If a durable envelope cannot be saved, fail closed before contacting AI.
      try{await this.registerPending(record);}
      catch(error){
        if(['GENERATION_RECOVERY_REQUIRED','IDEMPOTENCY_CONFLICT'].includes(error?.code))throw error;
        throw fail('RECOVERY_STORAGE_UNAVAILABLE','无法保存本次生成恢复信息，请检查插件存储后重试。');
      }
    }else{
      // Legacy/test clients retain their original best-effort single-slot flow.
      await this.writeLocked(()=>this.storage.set({[PENDING]:record})).catch(()=>{});
    }
    this.pendingMemory=record;
    if(this.visibleDelivery){
      this.requestOwners.set(input.requestId,{ownerId,ready:false});
      while(this.requestOwners.size>64)this.requestOwners.delete(this.requestOwners.keys().next().value);
      // If cancelled during durable registration, no hosted request starts.
      if(!canStart()){await this.clearResolved(record);throw fail('REQUEST_CANCELLED','本次回复操作已结束。');}
    }
    return (await this.deliver(record,completed,performanceTrace,canStart,false,{expectedToken,stored})).raw;
  }

  async finishSuperseded(record,completed,client,performanceTrace){
    let state;
    try{
      // This is an explicit new-post user action, not a background retry.
      // Server verifies ownership and protects active provider work via its
      // existing idempotent/rate-limited abandonment transaction.
      state=await client.recoverGeneration(record.input.requestId,true);
    }catch(error){
      // The server may have completed or rejected abandonment; never assume
      // credits were released when the outcome is uncertain.
      throw error;
    }
    if(['released','missing','expired'].includes(state?.state)){
      await this.clearResolved(record);
      return {completed};
    }
    if(state?.state==='delivered'&&!state.raw){
      await this.clearResolved(record);
      return {completed};
    }
    if(!['ready','delivered'].includes(state?.state)||!state.raw)
      throw fail('GENERATION_RECOVERY_REQUIRED','上一条仍未安全结束，请恢复上一条后继续。');
    let raw;
    try{raw=await client.receiveDelivery(state);}
    catch(error){
      if(error?.name==='InvalidAIResponseError'){
        await this.clearResolved(record);
        return {completed};
      }
      throw error;
    }
    if(this.visibleDelivery){await this.rememberReady(record,raw);return {completed};}
    this.lastQuota=client.lastQuota||null;this.lastSubscription=client.lastSubscription??null;
    const retained=[...completed.filter(row=>row.input.requestId!==record.input.requestId),
      {...record,raw,quota:this.lastQuota,completedAt:this.clock()}].slice(-4);
    await (performanceTrace?performanceTrace.measure('delivery_persist',()=>this.remember(record,retained)):this.remember(record,retained));
    return {completed:retained};
  }
  async deliver(record,completed,performanceTrace,canStart=()=>true,recover=true,{expectedToken,stored}={}){
    const client=this.createClient();
    try{
      // Once accepted, UI cancellation detaches the composer only. Let the
      // bounded hosted request finish its original delivery handshake.
      let raw;
      if(recover&&client.recoverGeneration){
        const state=await client.recoverGeneration(record.input.requestId,false,expectedToken);
        if(['ready','delivered'].includes(state.state))raw=await client.receiveDelivery(state);
        else if(['released','expired'].includes(state.state))throw fail('GENERATION_FAILED','上一次生成已结束，可以重新生成。');
        else if(state.state==='running')throw fail('GENERATION_RECOVERY_REQUIRED','上一条生成未完成。可以恢复上一条，或放弃并重新生成。');
      }
      if(raw===undefined&&!canStart())throw fail('REQUEST_CANCELLED','等待已结束，请重新操作。');
      if(raw===undefined){
        const priorTerminalOutcomes=this.visibleDelivery?await this.priorTerminalOutcomes(record.ownerId,record.input.requestId,stored):[];
        if(!canStart())throw fail('REQUEST_CANCELLED','本次回复操作已结束。');
        raw=await client.generateReplies({...record.input,...(performanceTrace ? {performanceTrace} : {}),...(this.visibleDelivery?{expectedToken,priorTerminalOutcomes}: {})});
        // Reconcile only server-confirmed releases from the actual handoff.
        // Local recovery bookkeeping is not on B's response critical path.
        if(this.visibleDelivery&&Array.isArray(client.lastReleasedRequestIds)){
          const confirmed=new Set(client.lastReleasedRequestIds);
          for(const old of priorTerminalOutcomes)if(confirmed.has(old.requestId))
            void this.clearResolved({ownerId:record.ownerId,input:{requestId:old.requestId}}).catch(()=>{});
        }
      }
      if(this.fenced.has(record.ownerId+':'+record.input.requestId))throw fail('GENERATION_ABANDONED','本次生成已结束。');
      if(this.visibleDelivery){
        const intent=this.outcomeIntents.get(outcomeKey(record.ownerId,record.input.requestId));
        if(terminalOutcome(intent))throw fail('GENERATION_ABANDONED','本次生成已结束。');
        await (performanceTrace?performanceTrace.measure('delivery_persist',()=>this.rememberReady(record,raw)):this.rememberReady(record,raw));
        return {raw,completed};
      }
      this.lastQuota=client.lastQuota||null;this.lastSubscription=client.lastSubscription??null;
      const retained=[...completed.filter(row=>row.input.requestId!==record.input.requestId),{...record,raw,quota:this.lastQuota,completedAt:this.clock()}].slice(-4);
      await (performanceTrace?performanceTrace.measure("delivery_persist",()=>this.remember(record,retained)):this.remember(record,retained));
      return {raw,completed:retained};
    }catch(error){
      // A strict old-client parser can reject a server-valid language tag.
      // This old raw result is never deliverable by this extension, so retire
      // its LOCAL recovery envelope instead of poisoning every newer post.
      // Leave the server-side quota reservation to its existing expiry/ACK
      // protocol; never acknowledge, debit, or auto-regenerate this result.
      const resolved=error?.name==='InvalidAIResponseError'
        ? fail(LOCAL_UNREADABLE,'本次 AI 回复无法被当前插件识别。已解除本地阻塞，请更新插件后使用新帖子重试。')
        : error;
      if(!this.visibleDelivery){
        if(CAN_ADVANCE.has(resolved?.code))await this.clearResolved(record);
        else if(resolved?.code&&!UNCERTAIN.has(resolved.code)&&!['NETWORK_ERROR','DELIVERY_CONFIRMATION_PENDING'].includes(resolved.code))await this.clearResolved(record);
      }
      // Visible mode retains the owner-bound envelope until a terminal
      // receipt or server-confirmed release. Parser/network errors must not
      // erase the identity required to release the last credit.
      throw resolved;
    }
  }
  writeLocked(action){const run=this.storageTail.catch(()=>{}).then(action);this.storageTail=run.catch(()=>{});return run;}
  async registerPending(record){
    await this.writeLocked(()=>withLocalRecordWrite(this.storage,async()=>{
      const data=await this.storage.get([PENDING,PENDING_INDEX]);
      const index=pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock());
      const exists=index.find(row=>row.ownerId===record.ownerId&&row.input.requestId===record.input.requestId);
      if(exists&&!sameSource(exists.input,record.input))
        throw fail('IDEMPOTENCY_CONFLICT','同一生成请求不能用于不同内容。');
      if(!exists&&index.length>=MAX_PENDING&&!this.visibleDelivery)
        throw fail('GENERATION_RECOVERY_REQUIRED','有过多尚待确认的回复，请先恢复或结束旧请求。');
      const next=exists?index:[...index,record];
      await this.storage.set({[PENDING_INDEX]:this.visibleDelivery?next.slice(-MAX_VISIBLE_PENDING):next,[PENDING]:exists||record});
    }));
  }
  async rememberReady(record,raw){
    if(await this.getAccountId()!==record.ownerId)throw fail('AUTH_REQUIRED','账户已切换。');
    await this.writeLocked(()=>withLocalRecordWrite(this.storage,async()=>{
      const data=await this.storage.get([PENDING,PENDING_INDEX,COMPLETED]);
      if((data[COMPLETED]||[]).some(row=>row.ownerId===record.ownerId&&row.input.requestId===record.input.requestId))return;
      if(this.fenced.has(record.ownerId+':'+record.input.requestId))throw fail('GENERATION_ABANDONED','本次生成已结束。');
      const index=pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock());
      const previous=index.find(row=>row.ownerId===record.ownerId&&row.input.requestId===record.input.requestId);
      if(!previous&&index.length>=MAX_PENDING&&!this.visibleDelivery)throw fail('GENERATION_RECOVERY_REQUIRED','有过多待恢复回复。');
      if(terminalOutcome(previous?.outcome)||terminalOutcome(this.outcomeIntents.get(outcomeKey(record.ownerId,record.input.requestId))))
        throw fail('GENERATION_ABANDONED','本次生成已结束。');
      const ready={...(previous||record),raw,readyAt:this.clock()};
      const next=[...index.filter(row=>!(row.ownerId===record.ownerId&&row.input.requestId===record.input.requestId)),ready];
      const latest=data[PENDING]?.ownerId===record.ownerId&&data[PENDING]?.input.requestId===record.input.requestId;
      await this.storage.set({[PENDING_INDEX]:this.visibleDelivery?next.slice(-MAX_VISIBLE_PENDING):next,...(latest||!data[PENDING]?{[PENDING]:ready}:{})});
      if(this.pendingMemory?.ownerId===record.ownerId&&this.pendingMemory?.input.requestId===record.input.requestId)this.pendingMemory=ready;
      this.requestOwners.set(record.input.requestId,{ownerId:record.ownerId,ready:true});
      while(this.requestOwners.size>64)this.requestOwners.delete(this.requestOwners.keys().next().value);
    }));
  }
  stageOutcome(ownerId,outcome){
    if(!durableOutcome(outcome))return;
    const key=outcomeKey(ownerId,outcome.requestId),old=this.outcomeIntents.get(key);
    // An observed display is never eligible for automatic cancellation.
    if(old?.eventType==='displayed'||terminalOutcome(old))return;
    this.outcomeIntents.set(key,{requestId:outcome.requestId,eventType:outcome.eventType,reason:outcome.reason,surface:outcome.surface});
    while(this.outcomeIntents.size>64)this.outcomeIntents.delete(this.outcomeIntents.keys().next().value);
  }
  async priorTerminalOutcomes(ownerId,excludeId,stored){
    if(!this.visibleDelivery||!ownerId)return [];
    const data=stored||await this.storage.get([PENDING,PENDING_INDEX]);
    const outcomes=new Map();
    for(const row of pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock())){
      if(row.ownerId!==ownerId)continue;
      const key=outcomeKey(ownerId,row.input.requestId);
      const outcome=row.outcome?.eventType==='displayed'?row.outcome:this.outcomeIntents.get(key)||row.outcome;
      outcomes.set(row.input.requestId,outcome);
    }
    // A may register and close after B reads its storage snapshot. Its
    // owner-bound intent is already synchronously staged in this worker.
    // Include it even if B's older snapshot does not contain A at all.
    for(const [key,outcome] of this.outcomeIntents){
      if(key!==outcomeKey(ownerId,outcome.requestId)||outcomes.get(outcome.requestId)?.eventType==='displayed')continue;
      outcomes.set(outcome.requestId,outcome);
    }
    return [...outcomes].filter(([id,outcome])=>id!==excludeId&&!this.fenced.has(outcomeKey(ownerId,id))&&terminalOutcome(outcome)).slice(-4)
      .map(([requestId,outcome])=>({requestId,reason:outcome.reason}));
  }
  async hasPriorTerminalOutcomes(ownerId){return (await this.priorTerminalOutcomes(ownerId,null)).length>0;}
  async persistOutcome(record,outcome){
    if(!durableOutcome(outcome))return outcome;
    const ownerId=record.ownerId,id=record.input.requestId;
    this.stageOutcome(ownerId,outcome);
    return this.writeLocked(()=>withLocalRecordWrite(this.storage,async()=>{
      const data=await this.storage.get([PENDING,PENDING_INDEX]);
      const index=pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock());
      const row=index.find(r=>r.ownerId===ownerId&&r.input.requestId===id);
      if(!row)return outcome;
      const saved=row.outcome, staged=this.outcomeIntents.get(outcomeKey(ownerId,id));
      // A failed storage write cannot turn previously observed display into a cancellation.
      const next=saved?.eventType==='displayed'?saved:staged?.eventType==='displayed'?staged:terminalOutcome(saved)?saved:terminalOutcome(staged)?staged:outcome;
      this.outcomeIntents.set(outcomeKey(ownerId,id),next);
      const updated={...row,outcome:next};
      const latest=data[PENDING]?.ownerId===ownerId&&data[PENDING]?.input?.requestId===id;
      await this.storage.set({[PENDING_INDEX]:index.map(r=>r===row?updated:r),...(latest?{[PENDING]:updated}:{})});
      return next;
    }));
  }
  reportDisplayOutcome(outcome){
    if(!this.visibleDelivery)return Promise.resolve({ok:true,legacy:true});
    const id=outcome?.requestId;
    if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))return Promise.reject(fail('INVALID_DISPLAY_OUTCOME','无效的展示记录。'));
    const known=this.requestOwners.get(id);
    if(known&&(terminalOutcome(outcome)||(outcome.eventType==='displayed'&&known.ready)))
      this.stageOutcome(known.ownerId,outcome);
    const prior=this.displayTails.get(id)||Promise.resolve();
    const task=prior.catch(()=>{}).then(()=>this.commitDisplayOutcome(outcome));
    this.displayTails.set(id,task);
    const clean=()=>{if(this.displayTails.get(id)===task)this.displayTails.delete(id)};
    void task.then(clean,clean);
    return task;
  }
  async commitDisplayOutcome({requestId,eventType,reason,surface}){
    const token=this.getSessionToken?await this.getSessionToken():undefined;
    const ownerId=await this.getAccountId();
    if(!ownerId||(this.getSessionToken&&(!token||token!==await this.getSessionToken())))throw fail('AUTH_REQUIRED','账户已切换。');
    const data=await this.storage.get([PENDING,PENDING_INDEX,COMPLETED]);
    const matches=row=>row?.ownerId===ownerId&&row.input?.requestId===requestId;
    const done=(data[COMPLETED]||[]).find(matches);
    const record=pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock()).find(matches)||done;
    if(!record)throw fail('REQUEST_NOT_FOUND','找不到当前账号的回复记录。');
    if(eventType==='displayed'&&!record.raw)throw fail('DISPLAY_REQUIRED','尚未取得可用回复。');
    if(durableOutcome({eventType,reason,surface})&&!done){
      const intent=await this.persistOutcome(record,{requestId,eventType,reason,surface});
      if(intent.eventType!==eventType)
        throw fail(intent.eventType==='displayed'?'DISPLAY_ALREADY_OBSERVED':'GENERATION_ABANDONED','本次回复状态已经确定。');
    }
    const client=this.createClient();
    const receipt=await client.reportDisplayOutcome({requestId,eventType,reason,surface,expectedToken:token});
    if(receipt?.ok!==true)throw fail('DELIVERY_CONFIRMATION_PENDING','额度确认暂未完成。');
    if(eventType==='not_displayed'&&receipt.released===true&&!done)await this.clearResolved(record);
    if(eventType==='displayed'){
      this.lastQuota=client.lastQuota||null;this.lastSubscription=client.lastSubscription??null;
      if(!done){
        const retained=[...(data[COMPLETED]||[]).filter(row=>!matches(row)),{...record,quota:this.lastQuota,completedAt:this.clock()}].slice(-4);
        await this.remember(record,retained);
      }
    }
    return receipt;
  }
  async listPending(){
    const ownerId=await this.getAccountId();
    if(typeof ownerId!=='string'||!ownerId)throw fail('AUTH_REQUIRED','请重新连接账户。');
    const data=await this.storage.get([PENDING,PENDING_INDEX]);
    return pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock())
      .filter(row=>row.ownerId===ownerId)
      .map(row=>({requestId:row.input.requestId,sourceUrl:row.input.sourceUrl,createdAt:row.createdAt}));
  }
  async clearResolved(record){
    this.fenced.add(record.ownerId+':'+record.input.requestId);
    this.outcomeIntents.delete(outcomeKey(record.ownerId,record.input.requestId));
    if(this.requestOwners.get(record.input.requestId)?.ownerId===record.ownerId)this.requestOwners.delete(record.input.requestId);
    if(this.pendingMemory?.input.requestId===record.input.requestId&&this.pendingMemory?.ownerId===record.ownerId)this.pendingMemory=null;
    await this.writeLocked(()=>withLocalRecordWrite(this.storage,async()=>{
      const data=await this.storage.get(this.fastPostSwitch?[PENDING,PENDING_INDEX]:PENDING);
      const match=data[PENDING]?.ownerId===record.ownerId&&data[PENDING]?.input.requestId===record.input.requestId;
      if(this.fastPostSwitch){
        const index=pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock())
          .filter(row=>!(row.ownerId===record.ownerId&&row.input.requestId===record.input.requestId));
        await this.storage.set({[PENDING_INDEX]:index,...(match?{[PENDING]:index.filter(row=>row.ownerId===record.ownerId).at(-1)||null}:{})});
      }else if(match)await this.storage.set({[PENDING]:null});
    })).catch(()=>{});
  }
  async remember(record,retained){
    this.memory=retained;
    if(this.pendingMemory?.input.requestId===record.input.requestId)this.pendingMemory=null;
    try{
      await this.writeLocked(()=>withLocalRecordWrite(this.storage,async()=>{
        const data=await this.storage.get([PENDING,COMPLETED,...(this.fastPostSwitch?[PENDING_INDEX]:[]),...(typeof this.completion?.keys==='function'?this.completion.keys(record):(this.completion?.keys||[]))]);
        const rows=[...(data[COMPLETED]||[]),...retained];
        const unique=[...new Map(rows.map(r=>[r.ownerId+':'+r.input.requestId,r])).values()].slice(-4);
        const receipt=unique.find(r=>r.ownerId===record.ownerId&&r.input.requestId===record.input.requestId);
        const extra=this.completion?this.completion.patch(data,receipt):{};
        if(this.completion)receipt.localRecordsCommitted=true;
        const match=data[PENDING]?.ownerId===record.ownerId&&data[PENDING]?.input.requestId===record.input.requestId;
        const index=this.fastPostSwitch?pendingEntries(data[PENDING_INDEX],data[PENDING],this.clock())
          .filter(row=>!(row.ownerId===record.ownerId&&row.input.requestId===record.input.requestId)):null;
        await this.storage.set({
          ...(match?{[PENDING]:this.fastPostSwitch?index.filter(row=>row.ownerId===record.ownerId).at(-1)||null:null}:{}),
          ...(this.fastPostSwitch?{[PENDING_INDEX]:index}:{}),
          [COMPLETED]:unique,...extra
        });
        this.memory=unique;
      }));
    }catch{
      // Storage failure keeps the previous awaited best-effort path, never a
      // fire-and-forget task. A later replay can retry the merged durable commit.
      for(const row of this.memory)if(row.input.requestId===record.input.requestId)row.localRecordsCommitted=false;
      await this.completion?.fallback?.(record,retained.find(r=>r.input.requestId===record.input.requestId)?.raw,retained.find(r=>r.input.requestId===record.input.requestId)).catch(()=>{});
    }
  }
  recoverPending({abandon=false,requestId=null}={}){
    // Visible-mode recovery is an explicit operation. Never share a pending
    // promise across auth epochs (not even the account-independent "latest").
    // The server deduplicates settlement; no account-wide recovery lock.
    if(this.visibleDelivery&&this.getSessionToken)return this.doRecover(abandon,requestId);
    const key=String(requestId||'latest')+':'+String(abandon);
    if(this.recoveries.has(key))return this.recoveries.get(key);
    const action=this.doRecover(abandon,requestId).finally(()=>{this.recoveries.delete(key);});
    this.recoveries.set(key,action);return action;
  }
  async doRecover(abandon,requestId=null){
    const token=this.visibleDelivery&&this.getSessionToken?await this.getSessionToken():undefined;
    const verifySession=async()=>{
      if(token!==undefined&&(!token||token!==await this.getSessionToken()))throw fail('AUTH_REQUIRED','账户已切换。');
    };
    const ownerId=await this.getAccountId();if(!ownerId)throw fail('AUTH_REQUIRED','请重新连接账户。');
    await verifySession();
    const data=await this.storage.get([PENDING,COMPLETED,...(this.fastPostSwitch?[PENDING_INDEX]:[])]);
    const index=this.fastPostSwitch?pendingEntries(data[PENDING_INDEX],data[PENDING]||this.pendingMemory,this.clock())
      .filter(row=>row.ownerId===ownerId):[];
    const saved=requestId
      ?index.find(row=>row.input.requestId===requestId)||
        (data[PENDING]?.input?.requestId===requestId?data[PENDING]:null)
      :index.at(-1)||data[PENDING]||this.pendingMemory;
    const record=saved?.ownerId===ownerId?saved:null;
    const client=this.createClient();
    const recover=async(id,abandon=false)=>{
      await verifySession();
      const result=await client.recoverGeneration(id,abandon,token);
      await verifySession();
      return result;
    };
    let state=await recover(requestId||record?.input.requestId);
    // A fresh POST can conflict with another server request after local state
    // was lost. Resolve the actual blocker only on this explicit recovery path.
    if(!requestId&&record&&['missing','released'].includes(state.state)){
      const active=await recover();
      if(active.requestId&&active.requestId!==record.input.requestId)state=active;
    }
    if(abandon&&record&&state.requestId!==record.input.requestId){
      // Fence the possibly delayed new envelope as well as the foreign blocker.
      // Both operations are server-confirmed/idempotent and remain rate-limited.
      const primary=await recover(record.input.requestId,true);
      if(!['released','delivered'].includes(primary.state))state=primary;
    }
    if(abandon&&((state.state==='missing'&&record)||['running','expired'].includes(state.state)))state=await recover(state.requestId||record.input.requestId,true);
    if(['ready','delivered'].includes(state.state)&&state.raw){
      const raw=await client.receiveDelivery(state);this.lastQuota=client.lastQuota||null;this.lastSubscription=client.lastSubscription??null;
      if(this.visibleDelivery){
        await verifySession();
        await this.rememberReady(record&&record.input.requestId===state.requestId?record:{ownerId,input:{requestId:state.requestId},createdAt:this.clock()},raw);
        await verifySession();
        if(record&&record.input.requestId!==state.requestId&&abandon)await this.clearResolved(record);
        this.tail=Promise.resolve();return {state:'ready',requestId:state.requestId,raw};
      }
      if(record&&record.input.requestId===state.requestId)await this.remember(record,[...(data[COMPLETED]||[]),{...record,raw,quota:this.lastQuota,completedAt:this.clock()}].slice(-4));
      if(!record||record.input.requestId!==state.requestId)await this.completion?.recovered?.({ownerId,input:{requestId:state.requestId},raw,completedAt:this.clock()}).catch(()=>{});
      if(record&&record.input.requestId!==state.requestId&&abandon)await this.clearResolved(record);
      this.tail=Promise.resolve();return {state:'ready',requestId:state.requestId,raw};
    }
    if(['released','delivered'].includes(state.state)||(state.state==='missing'&&!record)){
      if(record)await this.clearResolved(record);
      this.tail=Promise.resolve();return {...state,state:'released'};
    }
    throw fail('GENERATION_RECOVERY_REQUIRED','上一条仍在生成。可以稍后恢复，或选择放弃并重新生成。');
  }

}
