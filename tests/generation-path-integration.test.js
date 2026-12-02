import test from 'node:test';
import assert from 'node:assert/strict';
import {generationFixture} from '../scripts/lib/generation-performance-fixture.mjs';
const sourceRoot=new URL('..',import.meta.url).pathname;

test('instrumented content→background→hosted→provider→visible receipt + editor fixture records timings and exactly one debit',async()=>{
 const run=await generationFixture({sourceRoot});
 assert.deepEqual(run.calls,{generations:1,acks:1,debits:1,insertions:1});
 assert.equal(run.report.outcomes.success,1);
 assert.ok(run.report.metrics.editor_verified.p50>=80);
 for(const stage of ['reply_click','editor_bound','precheck_complete','background_dispatch','background_return','candidates_shown','insert_started','editor_verified','cloud_generate','history_context','owner_check'])assert.ok(run.report.metrics[stage],stage);
 assert.ok(run.marks.candidates<=run.marks.ack_start,'no debit request before candidate display');
 assert.equal(run.displayEvents.filter(e=>e.eventType==='displayed').length,1);
});
for(const [name,options,expected] of [
 ['closed composer',{closeDuringGeneration:true},{generations:1,acks:0,debits:0,insertions:0}],
 ['user typed while generating',{draftDuringGeneration:true},{generations:1,acks:1,debits:1,insertions:0}],
 ['no visible candidate and protected draft',{hideCandidates:true,draftDuringGeneration:true},{generations:1,acks:0,debits:0,insertions:0}],
 ['invalid three-reply output',{invalidOutput:true},{generations:1,acks:0,debits:0,insertions:0}],
 ['private DNS',{dnsPrivate:true},{generations:0,acks:0,debits:0,insertions:0}],
 ['offline',{offline:true},{generations:0,acks:0,debits:0,insertions:0}],
 ['no credits',{quotaExhausted:true},{generations:0,acks:0,debits:0,insertions:0}],
])test('critical-path changes protect '+name,async()=>{
 const run=await generationFixture({sourceRoot,options:{...options,waitForFailure:true}});
 assert.deepEqual(run.calls,expected);assert.equal(run.elapsedMs,null);
});


test('default-off diagnostics do not change the visible-delivery contract',async()=>{
 const run=await generationFixture({sourceRoot,options:{diagnostics:false}});
 assert.deepEqual(run.calls,{generations:1,acks:1,debits:1,insertions:1});
 assert.equal(run.report.samples,0);assert.ok(run.marks.candidates<=run.marks.ack_start);
});

test('lost or slow ACK never prevents the already displayed reply from being inserted',async()=>{
 const run=await generationFixture({sourceRoot,options:{ackLost:true,ackDelayMs:250,waitForFailure:true}});
 assert.deepEqual(run.calls,{generations:1,acks:1,debits:0,insertions:1});
 assert.ok(run.marks.verified-run.marks.ack_start<250,'editor is not waiting on ACK');
});
test('trusted B click while A is generating and old editor stays open yields independent copy-only B',async()=>{
 const run=await generationFixture({sourceRoot,options:{switchDuringGeneration:true,waitForFailure:true}});
 assert.equal(run.generatedPosts.length,2);
 assert.notEqual(run.generatedPosts[0].requestId,run.generatedPosts[1].requestId);
 assert.match(run.generatedPosts[0].url,/123456$/);assert.match(run.generatedPosts[1].url,/123457$/);
 assert.equal(run.calls.insertions,0,'neither request may write into ambiguous old editor');
 assert.equal(run.editorText,'');
 assert.equal(run.calls.debits,1);
 assert.ok(run.displayEvents.some(e=>e.requestId===run.generatedPosts[0].requestId&&e.eventType==='not_displayed'));
 assert.ok(run.displayEvents.some(e=>e.requestId===run.generatedPosts[1].requestId&&e.eventType==='displayed'));
});
