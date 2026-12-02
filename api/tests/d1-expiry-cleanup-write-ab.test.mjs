import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSyntheticWorkerd} from '../scripts/cf-free-workerd-cpu.mjs';

// Offline diagnostic only. Exercise the actual production cleanup statement on
// the complete migrated synthetic schema, with NULL-heavy retained history.
const CLEAR="UPDATE ai_requests SET raw_response=NULL,response_expires_at=NULL WHERE response_expires_at IS NOT NULL AND response_expires_at<?";
const STALE="SELECT user_id,request_id FROM ai_requests WHERE status IN ('reserved','uncertain') AND consumed=0 AND generation_phase='generating' AND raw_response IS NULL AND response_expires_at IS NULL AND created_at<? AND delivery_confirmed_at IS NULL AND delivery_confirmation_id IS NULL AND budget_finalization_ref IS NULL AND EXISTS(SELECT 1 FROM ai_credit_allocations x WHERE x.user_id=ai_requests.user_id AND x.request_id=ai_requests.request_id AND x.state='reserved') ORDER BY created_at LIMIT 20";
test('offline D1: expiry-index cleanup write amplification and NULL-heavy timeout cost', {timeout:120000}, async()=>{
 const report={};
 const now=Date.UTC(2026,11,2,3),history=12000,expired=240,future=60;
 for(const mode of ['full','partial']){
  const f=await setupSyntheticWorkerd({source:'free'});
  try{
   const db=f.db, u='benchmark-main-user';
   const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
   const all=(sql,...args)=>db.prepare(sql).bind(...args).all();
   // All rows and credentials are synthetic. Do not run these DDL statements
   // anywhere except this ephemeral Miniflare instance.
   const ddl=[];
   if(mode==='partial'){
    for(const sql of ['DROP INDEX ai_requests_expiry_idx','CREATE INDEX ai_requests_expiry_idx ON ai_requests(response_expires_at) WHERE response_expires_at IS NOT NULL']){
     const r=await run(sql);ddl.push({sql,rowsWritten:r.meta.rows_written});
    }
   }
   const seed="WITH RECURSIVE seq(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM seq WHERE i+1<?) INSERT INTO ai_requests(user_id,request_id,quota_date,reservation_nonce,status,consumed,request_hash,created_at,generation_phase,raw_response,response_expires_at,delivery_confirmed_at,delivery_confirmation_id) SELECT ?,'history-'||i,'2026-12-01','history-nonce-'||i,'succeeded',1,'synthetic',?+i,'awaiting_delivery',CASE WHEN i<? THEN 'synthetic-payload' ELSE NULL END,CASE WHEN i<? THEN ?-1000 WHEN i<? THEN ?+600000 ELSE NULL END,?+i,'history-ack-'||i FROM seq";
   await run(seed,history,u,now-history-86400000,expired+future,expired,now,expired+future,now,now-history-86400000);
   for(let i=0;i<3;i++){
    await run("INSERT INTO ai_requests(user_id,request_id,quota_date,reservation_nonce,status,consumed,request_hash,created_at,generation_phase) VALUES(?,?,'2026-12-01',?,'reserved',0,'synthetic',?,'generating')",u,'stale-'+i,'stale-nonce-'+i,now-660000-i);
    await run("INSERT INTO ai_credit_allocations(id,user_id,request_id,credit_batch_id,credits,state,created_at) VALUES(?,?,?,'synthetic-credit-batch',1,'reserved',?)",'stale-allocation-'+i,u,'stale-'+i,now-660000-i);
   }
   const before=(await all("SELECT * FROM ai_requests ORDER BY request_id")).results;
   const old=(await all(STALE,now-600000));
   const plan=(await all("EXPLAIN QUERY PLAN "+STALE,now-600000)).results;
   const clearPlan=(await all("EXPLAIN QUERY PLAN "+CLEAR,now)).results;
   const clear=await run(CLEAR,now);
   const after=(await all("SELECT * FROM ai_requests ORDER BY request_id")).results;
   const expected=before.map(r=>r.response_expires_at!==null&&r.response_expires_at<now?{...r,raw_response:null,response_expires_at:null}:r);
   assert.deepEqual(after,expected);
   assert.equal(clear.meta.changes,expired);
   const again=await run(CLEAR,now);
   assert.equal(again.meta.changes,0);
   assert.deepEqual((await all("SELECT * FROM ai_requests ORDER BY request_id")).results,after);
   assert.equal(old.results.length,3);
   assert.equal(f.getExternalCalls(),0);
   for(const m of [old.meta,clear.meta,again.meta]){
    assert.ok(Number.isSafeInteger(m.rows_read)&&Number.isSafeInteger(m.rows_written),'D1 metadata required');
   }
   report[mode]={cleanup:{rowsWritten:clear.meta.rows_written,rowsRead:clear.meta.rows_read,changes:clear.meta.changes,plan:clearPlan.map(x=>x.detail)},repeat:{rowsWritten:again.meta.rows_written,rowsRead:again.meta.rows_read},stale:{rowsRead:old.meta.rows_read,ids:old.results,plan:plan.map(x=>x.detail)},ddl};
  }finally{await f.mf.dispose();}
 }
 assert.deepEqual(report.full.stale.ids,report.partial.stale.ids);
 // Report tradeoffs rather than assume that a partial index is safe to deploy.
 console.log('XRH_EXPIRY_WRITE_AB '+JSON.stringify({scope:'LOCAL_SYNTHETIC_ONLY',history,expired,future,...report,cleanupSavedWrites:report.full.cleanup.rowsWritten-report.partial.cleanup.rowsWritten,staleReadDelta:report.partial.stale.rowsRead-report.full.stale.rowsRead,decision:'EXPERIMENT_ONLY'}));
});
