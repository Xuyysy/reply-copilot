// Offline actual Worker A/B, never connects to any remote DB or model.
// Baseline and candidate differ in only ai.ts and quota.ts at the runtime level.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {buildSync} from 'esbuild';
import {fixture,worker} from './helpers/payment-v2.mjs';

const BASE='e598fdff8179980ad994cd9a310e1743b69b4873';
const token='e'.repeat(64),configId='22222222-2222-4222-8222-222222222222';
const output=JSON.stringify({recommendation:'reply',defaultStyle:'natural',language:'en',reason:'A concise response.',replies:{natural:'First distinct reply.',light_humor:'A playful second reply.',thoughtful:'A reflective third reply.'},quoteCandidate:null});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function sample(target,delay){
 const f=fixture(),original=globalThis.fetch;
 let upstream=0,providerPayload=null,firstCalls=0,batchCalls=0,configReads=0,balanceReads=0,preModelMs=null;
 let start=0;
 try{
  Object.assign(f.env,{AI_MODE:'production',ADMIN_PORTAL_ENABLED:'1',AI_CONFIG_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64'),DEEPSEEK_API_KEY:'legacy-test'});
  f.sql.exec("UPDATE users SET role='admin'; INSERT INTO site_administrator VALUES(1,'test-user',1)");
  f.sql.prepare('INSERT INTO admin_reauth_sessions(session_id,expires_at) VALUES(?,?)').run('test-session',Date.now()+900000);
  f.sql.prepare("INSERT INTO sessions(id,token_hash,user_id,kind,created_at,expires_at) VALUES('extension-ai-session',?,'test-user','extension',1,?)").run(createHash('sha256').update(token).digest('hex'),Date.now()+600000);
  globalThis.fetch=async(url,init={})=>{
   const u=new URL(String(url));
   if(u.hostname==='cloudflare-dns.com')return Response.json({Status:0,Answer:u.searchParams.get('type')==='A'?[{type:1,data:'8.8.8.8'}]:[]});
   assert.equal(u.hostname,'api.deepseek.com','external traffic forbidden');
   upstream++;providerPayload=JSON.parse(init.body);
   assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-only');
   preModelMs=performance.now()-start;
   await sleep(35);
   return Response.json({model:'fixture-model',choices:[{finish_reason:'stop',message:{content:output}}],usage:{prompt_tokens:30,completion_tokens:45}});
  };
  const saved=await f.call('/v1/admin/ai-models',{body:{operationId:randomUUID(),reason:'Offline benchmark fixture',id:configId,name:'Synthetic model',provider:'deepseek',protocol:'openai_chat',baseUrl:'https://api.deepseek.com/v1',modelId:'deepseek-chat',apiKey:'test-only',inputRateUsdPerMillion:0.3,outputRateUsdPerMillion:1.32,maxOutputTokens:512,timeoutMs:10000,options:{}}});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  f.sql.prepare('UPDATE ai_provider_runtime SET active_config_id=?,active_version=1 WHERE id=1').run(configId);
  const db=f.env.DB;
  f.env.DB={...db,prepare(query){
   const s=db.prepare(query);
   for(const method of ['first','all','run']){
    const original=s[method].bind(s);
    s[method]=async(...args)=>{
     firstCalls++;
     if(/^\s*SELECT\b/i.test(query)&&/\bFROM\s+ai_provider_(runtime|configs|config_versions)\b/i.test(query))configReads++;
     if(query.includes('free_remaining')&&query.includes('paid_remaining'))balanceReads++;
     await sleep(delay);
     return original(...args);
    };
   }
   return s;
  },async batch(statements){batchCalls++;await sleep(delay);return db.batch(statements);}};
  const requestId=randomUUID(),body={requestId,post:{text:'A representative synthetic post. 今天更新了一个功能。',url:'https://x.com/example/status/123'},outputSchemaVersion:2};
  async function call(route,payload){
   const res=await target.fetch(new Request(f.env.API_ORIGIN+route,{method:'POST',headers:{Origin:f.env.EXTENSION_ORIGIN,Authorization:'Bearer '+token,'Content-Type':'application/json','CF-Connecting-IP':'8.8.8.8'},body:JSON.stringify(payload)}),f.env);
   const data=await res.json();
   assert.equal(res.status,200,JSON.stringify(data));return data;
  }
  start=performance.now();
  const response=await call('/v1/ai/generate',body);
  const generationMs=performance.now()-start;
  const counts={firstCalls,batchCalls,configReads,balanceReads};
  assert.equal(upstream,1);
  assert.equal(response.quota.totalRemaining,199);
  assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,200);
  assert.equal(f.sql.prepare('SELECT generation_phase FROM ai_requests WHERE request_id=?').get(requestId).generation_phase,'awaiting_delivery');
  await call('/v1/ai/requests/'+requestId+'/delivered',{requestId});
  const replay=await call('/v1/ai/generate',body);
  assert.equal(replay.raw,response.raw);
  assert.equal(upstream,1);
  assert.equal(f.sql.prepare('SELECT free_balance FROM credit_accounts').get().free_balance,199);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
  return {counts,preModelMs,generationMs,payloadHash:createHash('sha256').update(JSON.stringify(providerPayload)).digest('hex'),raw:response.raw};
 }finally{globalThis.fetch=original;f.sql.close();}
}

test('actual Worker offline A/B eliminates two standalone round trips while preserving model payload and delivery',{timeout:60000},async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'xrh-worker-ab-'));
 try{
  // Archive the full exact baseline (not a modified current Worker).
  const archive=execFileSync('git',['archive',BASE],{maxBuffer:64*1024*1024});
  execFileSync('tar',['-x','-C',dir],{input:archive});
  const outfile=path.join(dir,'baseline.cjs');
  buildSync({entryPoints:[path.join(dir,'api/src/index.ts')],bundle:true,platform:'node',format:'cjs',target:'node22',outfile,nodePaths:[new URL('../node_modules',import.meta.url).pathname]});
  const before=createRequire(import.meta.url)(outfile).default;
  const rows={before:[],after:[]};
  // Four alternating measured pairs; artificial delay is NOT measured D1 latency.
  for(const delay of [10,30])for(let i=0;i<2;i++){
   const pair={};
   for(const kind of i%2?['after','before']:['before','after'])pair[kind]=await sample(kind==='before'?before:worker,delay);
   assert.equal(pair.before.payloadHash,pair.after.payloadHash);
   assert.equal(pair.before.raw,pair.after.raw);
   assert.equal(pair.before.counts.configReads,2);
   assert.equal(pair.after.counts.configReads,1);
   assert.equal(pair.before.counts.balanceReads,2);
   assert.equal(pair.after.counts.balanceReads,1);
   assert.equal(pair.before.counts.firstCalls-pair.after.counts.firstCalls,2);
   assert.equal(pair.before.counts.batchCalls,pair.after.counts.batchCalls);
   for(const kind of ['before','after'])rows[kind].push({delay,...pair[kind].counts,preModelMs:pair[kind].preModelMs,generationMs:pair[kind].generationMs});
  }
  console.log('Worker roundtrip A/B '+JSON.stringify({baseline:BASE,environment:'actual bundled Worker; in-memory SQLite fixture; fixed artificial delay per database call; synthetic provider; no external requests',rows}));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
