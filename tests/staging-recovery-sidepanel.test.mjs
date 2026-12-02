import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Staging sidebar exposes opt-in multi-Reply recovery without editor insertion or automatic posting',()=>{
  const html=read('sidepanel/sidepanel.html');
  const ui=read('sidepanel/sidepanel.js');
  const worker=read('background/service-worker.js');
  for(const id of ['pending-replies','pending-replies-list','pending-replies-status','pending-replies-drafts'])
    assert.ok(html.includes('id="'+id+'"'),'missing '+id);
  assert.match(html,/点击后才会请求服务端恢复/);
  assert.match(ui,/REPLY_COPILOT_LIST_PENDING_GENERATIONS/);
  assert.match(ui,/REPLY_COPILOT_RECOVER_GENERATION',abandon:false,requestId/);
  assert.match(ui,/result\.state==='ready'&&result\.requestId===requestId/);
  assert.match(ui,/navigator\.clipboard\.writeText\(value\)/);
  assert.match(ui,/paragraph\.textContent=label\+'：'\+value/);
  assert.doesNotMatch(ui,/innerHTML\s*=\s*.*repl(?:ies|y)/);
  assert.match(worker,/if\(message\?\.type === "REPLY_COPILOT_LIST_PENDING_GENERATIONS"\)/);
  assert.match(worker,/if\(!fromExtensionPage\)\{sendResponse\(\{ok:false\}\);return false;\}/);
  assert.match(worker,/deliveryCoordinator\.listPending\(\)/);
  assert.match(worker,/recoverPending\(\{abandon:message\.abandon,\.\.\./);
});

test('Staging recovery sidebar invalidates stale account-bound list and result on token rotation',()=>{
  const ui=read('sidepanel/sidepanel.js');
  assert.match(ui,/if\(area==='local'&&changes\.replyCopilotAccountToken\)\{\s*pendingListEpoch\+\+;recoveryEpoch\+\+;recoveredDisplay=null;\s*recoveredReplies=null/);
  assert.match(ui,/const epoch=\+\+pendingListEpoch/);
  assert.match(ui,/if\(epoch!==pendingListEpoch\)return/);
  assert.match(ui,/epoch=\+\+recoveryEpoch/);
  assert.match(ui,/section\.classList\.toggle\('hidden',list\.children\.length===0&&!recoveredReplies\)/);
});

test('sidepanel only acknowledges exact rendered recovery, retries hidden draft on visibility, and ignores stale receipt UI',async()=>{
 const ui=read('sidepanel/sidepanel.js'),a=ui.indexOf('async function confirmRecoveredDisplay'),b=ui.indexOf('async function refreshDashboard',a);
 assert.ok(a>=0&&b>a);
 const pending=[],messages=[],events={},focus={};
 const status={textContent:''};
 const ctx=vm.createContext({console,document:{visibilityState:'visible',addEventListener:(n,f)=>events[n]=f},window:{addEventListener:(n,f)=>focus[n]=f},
  $:()=>status,chrome:{runtime:{sendMessage:async m=>{messages.push(m);return {ok:true}}}},
  ReplyCopilotVisibleReply:{visible:node=>node.connected&&node.visible,afterPaint:check=>new Promise(resolve=>pending.push(()=>resolve(check())))}
 });
 vm.runInContext('let recoveredDisplay=null,recoveryEpoch=0;'+ui.slice(a,b)+';globalThis.setDraft=d=>{recoveredDisplay=d;recoveryEpoch=d?.epoch??recoveryEpoch+1};globalThis.confirm=confirmRecoveredDisplay;',ctx);
 const make=(requestId,epoch,visible=true)=>({requestId,epoch,nodes:[{textContent:requestId,connected:true,visible}],pending:false,confirmed:false});
 const A=make('A',1),B=make('B',2,false);
 ctx.setDraft(A);const pa=ctx.confirm(A);
 ctx.setDraft(B);A.nodes[0].connected=false;const pb=ctx.confirm(B);
 pending.shift()();pending.shift()();await Promise.all([pa,pb]);
 assert.deepEqual(messages.map(m=>[m.requestId,m.eventType]),[['B','not_displayed']]);
 B.nodes[0].visible=true;events.visibilitychange();pending.shift()();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(messages.map(m=>[m.requestId,m.eventType]),[['B','not_displayed'],['B','displayed']]);
 assert.equal(B.confirmed,true);focus.focus();assert.equal(pending.length,0);
 const C=make('C',3);ctx.setDraft(C);const pc=ctx.confirm(C);ctx.setDraft(null);pending.shift()();await pc;
 assert.equal(messages.length,2,'account rotation cannot settle stale draft');
});
