// Actual content/background/hosted orchestration; only DOM, transport and D1 latency are synthetic.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';
import {generationFixture} from '../../scripts/lib/generation-performance-fixture.mjs';import {DEFAULT_MOMENTUM_CONFIG} from '../../domain/creator-momentum.js';
const current=new URL('../..',import.meta.url).pathname;
test('accepted V1 full-path alternating A/B includes binding, account preflight, voice/history, ACK and fill',{timeout:60000},async()=>{
 const baseline=mkdtempSync(path.join(tmpdir(),'xrh-momentum-fixed-production-'));
 const prior=mkdtempSync(path.join(tmpdir(),'xrh-momentum-pre-review-'));
 try{
  const archive=execFileSync('git',['archive','3cebe3ecbee552ef5b0e68afc7882a2dfb3869fa'],{maxBuffer:64*1024*1024});execFileSync('tar',['-x','-C',baseline],{input:archive});
  const priorArchive=execFileSync('git',['archive','2a1db4df49e84fb2b10110d8ea6070757c903acb'],{maxBuffer:64*1024*1024});execFileSync('tar',['-x','-C',prior],{input:priorArchive});
  const before=[],originalCandidate=[],after=[];const promptHashes=new Map();
  for(let i=0;i<14;i++)for(const [kind,sourceRoot]of (i%2?[['after',current],['originalCandidate',prior],['before',baseline]]:[['before',baseline],['originalCandidate',prior],['after',current]])){
   const r=await generationFixture({sourceRoot,options:{momentumFeature:{eligible:true,policy:{...DEFAULT_MOMENTUM_CONFIG,enabled:true}}}});
   assert.deepEqual(r.calls,{generations:1,acks:1,debits:1,insertions:1});if(!promptHashes.has(kind))promptHashes.set(kind,r.promptHashes[0]);assert.equal(r.promptHashes[0],promptHashes.get(kind),'prompt stable within each release');assert.equal(r.requestPaths.length,5);if(r.visibleProtocol)assert.ok(r.marks.candidates<=r.marks.ack_start);else assert.ok(r.marks.insert>=r.marks.ack_end);
   if(i>=2)({before,originalCandidate,after}[kind]).push({display:r.marks.candidates,editor:r.elapsedMs,ack:r.visibleProtocol?r.marks.ack_end-r.marks.ack_start:r.report.metrics.ack.p50,editorBinding:r.report.metrics.editor_bound.p50,preflight:r.report.metrics.precheck_complete.p50,persist:r.report.metrics.delivery_persist.p50,http:r.requestPaths.length});
  }
  // Archived V1 baselines must still match. New schema v2 intentionally
  // APPENDS a language policy, making only the overall prompt hash change.
  // tests/prompt-builder.test.js enforces the exact original V1 Git blob.
  assert.equal(promptHashes.get('before'),promptHashes.get('originalCandidate'));
  assert.notEqual(promptHashes.get('after'),promptHashes.get('before'));
  const summary=rows=>{const result={samples:rows.length,http:[...new Set(rows.map(r=>r.http))],normalExtraRecoveryHTTP:0};for(const key of ['display','editor','ack','editorBinding','preflight','persist']){const a=rows.map(r=>r[key]).sort((a,b)=>a-b);result[key]={mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p90:a[Math.ceil(a.length*.9)-1]};}return result;};
  const warm=[];
  for(let i=0;i<12;i++){
   const r=await generationFixture({sourceRoot:current,options:{warmAccount:true}});
   assert.equal(r.requestPaths.length,2,'cached account requires only generate and ACK');
   warm.push({display:r.marks.candidates,editor:r.elapsedMs,ack:r.visibleProtocol?r.marks.ack_end-r.marks.ack_start:r.report.metrics.ack.p50,editorBinding:r.report.metrics.editor_bound.p50,preflight:r.report.metrics.precheck_complete.p50,persist:r.report.metrics.delivery_persist.p50,http:r.requestPaths.length});
  }
  const report={environment:'Synthetic DOM/transport/D1 latency; actual fixed source content/background/hosted/provider/ACK paths; no real vendor or X requests.',before:summary(before),originalCandidate:summary(originalCandidate),after:summary(after),warmAfter:summary(warm)};
  writeFileSync('/private/tmp/xrh-momentum-full-path-performance.json',JSON.stringify(report,null,2));console.log('Full-path A/B '+JSON.stringify(report));assert.ok(report.after.editor.p90-report.originalCandidate.editor.p90<10,'investigate >10ms reproducible client overhead');
 }finally{for(const dir of [baseline,prior])rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});

test('P0 no speed regression versus exact published Chrome 0.3.27 source; slow settlement stays off critical path',{timeout:60000},async()=>{
 const base=mkdtempSync(path.join(tmpdir(),'xrh-published-0327-'));
 try{
  const archive=execFileSync('git',['archive','18dabd520198644353bdb59e8fc4e00f15630c96'],{maxBuffer:64*1024*1024});
  execFileSync('tar',['-x','-C',base],{input:archive});
  const rows={cold:{base:[],candidate:[]},warm:{base:[],candidate:[]}};
  for(const warmAccount of [false,true]){
   for(let i=0;i<12;i++){
    for(const [kind,sourceRoot] of i%2?[['candidate',current],['base',base]]:[['base',base],['candidate',current]]){
     const run=await generationFixture({sourceRoot,options:{warmAccount}});
     assert.deepEqual(run.calls,{generations:1,acks:1,debits:1,insertions:1});
     assert.equal(run.requestPaths.length,warmAccount?2:5,'no additional normal-path API round trips');
     assert.ok(!run.requestPaths.some(p=>p.includes('/active')||p.includes('/abandon')));
     if(i>=2)rows[warmAccount?'warm':'cold'][kind].push({display:run.marks.candidates,editor:run.elapsedMs,generate:run.marks.model_start});
    }
   }
  }
  const summarize=rows=>Object.fromEntries(['display','editor','generate'].map(k=>{const a=rows.map(r=>r[k]).sort((a,b)=>a-b);return [k,{p50:a[Math.ceil(a.length*.5)-1],p90:a[Math.ceil(a.length*.9)-1]}]}));
  const report=Object.fromEntries(Object.entries(rows).map(([mode,variants])=>[mode,Object.fromEntries(Object.entries(variants).map(([kind,samples])=>[kind,summarize(samples)]))]));
  console.log('P0 exact Chrome 0.3.27 A/B (local synthetic milliseconds) '+JSON.stringify(report));
  for(const [mode,v] of Object.entries(report))for(const key of ['display','editor','generate']){
   assert.ok(v.candidate[key].p90-v.base[key].p90<10,mode+' '+key+' p90 regression >=10ms; investigate before release');
  }
  const slow=await generationFixture({sourceRoot:current,options:{warmAccount:true,ackDelayMs:250}});
  assert.deepEqual(slow.calls,{generations:1,acks:1,debits:1,insertions:1});
  assert.ok(slow.marks.verified<slow.marks.ack_end,'verified fill must finish before delayed billing confirmation');
 }finally{rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
