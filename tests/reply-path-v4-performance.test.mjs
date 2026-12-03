// Fixed, user-accepted 0.3.27 Staging translation/V4 baseline.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {generationFixture} from '../scripts/lib/generation-performance-fixture.mjs';
const BASE='9124a4bbdb9ef2f897e9631cfd2ccb6a5e0accd1';
const current=fileURLToPath(new URL('..',import.meta.url));
// Independent fixture sessions deliberately generate different UUIDs.
// Compare exact endpoint shapes, including count and order; only redact the
// UUID segment on the exact delivery endpoint, not arbitrary differences.
const routeShape=p=>p.replace(/^\/v1\/ai\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/delivered$/i,'/v1/ai/requests/{requestId}/delivered');
test('accepted translation V4 baseline versus hosted client optimization: identical wire model inputs and delivery, alternating latency A/B',{timeout:60000},async()=>{
 const baseline=mkdtempSync(path.join(tmpdir(),'xrh-perf-v4-base-'));
 try{
  execFileSync('tar',['-x','-C',baseline],{input:execFileSync('git',['archive',BASE],{maxBuffer:64*1024*1024})});
  const rows={before:[],after:[]};
  const scenarios=['chinese-short','english-short','chinese-long','english-long'];
  // Eight warm-up pairs, then sixteen measured pairs: each language/length
  // scenario sees cold and warm account state, and both execution orders.
  for(let i=0;i<24;i++){
   const pair={},warmAccount=Math.floor(i/4)%2===1;
   for(const kind of (i+Math.floor(i/8))%2?['after','before']:['before','after']){
    const r=await generationFixture({sourceRoot:kind==='before'?baseline:current,scenario:scenarios[i%4],options:{warmAccount,deadlineMs:2500}});
    assert.deepEqual(r.calls,{generations:1,acks:1,debits:1,insertions:1});
    assert.ok(r.marks.insert>=r.marks.ack_end,'no insertion before delivery acknowledgement');
    pair[kind]=r;
    if(i>=8)rows[kind].push({warmAccount,mount:r.marks.window_mounted,dispatch:r.report.metrics.background_dispatch.p50,display:r.marks.candidates,verified:r.elapsedMs});
   }
   assert.deepEqual(pair.before.promptHashes,pair.after.promptHashes,'provider prompt/model payload parity');
   assert.deepEqual(pair.before.requestPaths.map(routeShape),pair.after.requestPaths.map(routeShape),'same ordered endpoint sequence, ignoring only independent delivery UUID');
  }
  const summary=items=>Object.fromEntries(['mount','dispatch','display','verified'].map(key=>{
   const a=items.map(r=>r[key]).sort((a,b)=>a-b);
   assert.ok(a.every(Number.isFinite),key+' missing measurement');
   return [key,{n:a.length,mean:a.reduce((s,v)=>s+v,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p90:a[Math.ceil(a.length*.9)-1],p95:a[Math.ceil(a.length*.95)-1]}];
  }));
  const report={baseline:BASE,environment:'synthetic DOM, mock network/D1/provider, actual extension orchestration; no live API',before:summary(rows.before),after:summary(rows.after),cold:{before:summary(rows.before.filter(r=>!r.warmAccount)),after:summary(rows.after.filter(r=>!r.warmAccount))},warm:{before:summary(rows.before.filter(r=>r.warmAccount)),after:summary(rows.after.filter(r=>r.warmAccount))}};
  console.log('V4 reply path A/B '+JSON.stringify(report));
  assert.ok(report.after.verified.p90-report.before.verified.p90<20,'material mock path regression');
 }finally{rmSync(baseline,{recursive:true,force:true});}
});
