import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
const code=readFileSync(new URL('./injection-probe.user.js',import.meta.url),'utf8');
const nonce='a'.repeat(32), challenge='b'.repeat(32);
const storage=new Map();
async function run(href,{http=200,store=storage,top=true}={}){
  let value=null,calls=0;
  const window={};window.top=top?window:{};
  await runInNewContext(code,{URL,location:{href},window,document:{readyState:'loading',documentElement:{setAttribute(k,v){assert.equal(k,'data-rh-probe-result');value=JSON.parse(v);}}},
    GM:{async getValue(k,d){return store.get(k)??d;},async setValue(k,v){store.set(k,v);},async xmlHttpRequest(r){calls++;assert.match(r.url,/^http:\/\/127\.0\.0\.1:18766\/challenge\//);return {status:http,responseText:challenge};}}});
  return {value,calls};
}
const url=phase=>'http://127.0.0.1:18765/rh-probe/'+nonce+'/'+phase;
test('two isolated navigations require persistent GM state and HTTP readback',async()=>{
  const first=await run(url(1));assert.equal(first.value.error,null);assert.equal(first.value.prior,0);assert.equal(first.value.stored,1);assert.equal(first.value.challenge,challenge);assert.equal(first.value.readyState,'loading');
  const second=await run(url(2));assert.equal(second.value.error,null);assert.equal(second.value.prior,1);assert.equal(second.value.stored,2);
});
test('reject second phase with fresh storage',async()=>{const r=await run(url(2),{store:new Map()});assert.match(r.value.error,/prior storage/);assert.equal(r.calls,0);});
test('reject failed GM HTTP',async()=>{const r=await run(url(1),{http:500,store:new Map()});assert.match(r.value.error,/HTTP response/);});
test('never execute outside exact fixture',async()=>{for(const href of ['https://x.com/home','http://127.0.0.1:18766/rh-probe/'+nonce+'/1',url(1)+'?q=1','http://127.0.0.1:18765/other']){const r=await run(href);assert.equal(r.value,null);assert.equal(r.calls,0);}});
test('ignore subframes',async()=>{const r=await run(url(1),{top:false});assert.equal(r.value,null);assert.equal(r.calls,0);});

test('transport diagnostic sends only two fixed local synthetic requests and redacts result',async()=>{
 const window={};window.top=window;const calls=[];let marker;
 const path='/rh-transport/'+nonce+'/';
 await runInNewContext(code,{URL,location:{href:'http://127.0.0.1:18765'+path+'page'},window,document:{documentElement:{setAttribute(k,v){assert.equal(k,'data-rh-transport-result');marker=JSON.parse(v);}}},
 GM:{async xmlHttpRequest(r){calls.push(r);const kind=r.url.endsWith('/direct')?'direct':'redirect';return {status:200,responseURL:kind==='direct'?r.url:'http://127.0.0.1:18765'+path+'landing',responseText:'local transport '+(kind==='direct'?'direct':'landing')};}}});
 assert.equal(calls.length,2);for(let i=0;i<2;i++){assert.equal(calls[i].method,'POST');assert.equal(calls[i].url,'http://127.0.0.1:18766'+path+['direct','redirect'][i]);assert.equal(calls[i].headers.Authorization,'Bearer rh-fixture-'+nonce);assert.deepEqual(JSON.parse(calls[i].data),{kind:'local-transport',nonce});}
 assert.deepEqual(marker,{direct:{status:200,exactResponseUrl:true,exactBody:true},redirect:{status:200,exactResponseUrl:true,exactBody:true},nativeFetch:{direct:{status:0,exactResponseUrl:false,exactBody:false},redirect:{status:0,exactResponseUrl:false,exactBody:false}}});
});
test('transport diagnostic never runs outside exact top-level local page',async()=>{
 for(const href of ['https://x.com/rh-transport/'+nonce+'/page','http://127.0.0.1:18765/rh-transport/'+nonce+'/page?bad=1','http://127.0.0.1:18766/rh-transport/'+nonce+'/page']){
  const r=await run(href);assert.equal(r.calls,0);assert.equal(r.value,null);
 }
 const r=await run('http://127.0.0.1:18765/rh-transport/'+nonce+'/page',{top:false});assert.equal(r.calls,0);
});

test('native fetch contrast is scoped and refuses redirect, omits credentials and never falls back',async()=>{
 const window={};window.top=window;let marker;const calls=[],gm=[];
 const path='/rh-transport/'+nonce+'/';
 await runInNewContext(code,{URL,AbortSignal,location:{href:'http://127.0.0.1:18765'+path+'page'},window,
 document:{documentElement:{setAttribute(k,v){assert.equal(k,'data-rh-transport-result');marker=JSON.parse(v);}}},
 GM:{async xmlHttpRequest(r){gm.push(r);return {status:200,responseURL:r.url,responseText:'local transport direct'};}},
 async fetch(url,options){calls.push({url,options});if(url.endsWith('fetch-redirect'))throw Error('redirect');return {status:200,url,async text(){return 'local transport fetch-direct';}};}
 });
 assert.equal(gm.length,2);assert.equal(calls.length,2);
 for(const [i,c] of calls.entries()){
 assert.equal(c.url,'http://127.0.0.1:18766'+path+['fetch-direct','fetch-redirect'][i]);
 assert.equal(c.options.redirect,'error');assert.equal(c.options.credentials,'omit');assert.equal(c.options.referrerPolicy,'no-referrer');
 assert.deepEqual(JSON.parse(c.options.body),{kind:'local-transport',nonce});assert.equal(c.options.headers.Authorization,'Bearer rh-fixture-'+nonce);
 }
 assert.deepEqual(marker.nativeFetch,{direct:{status:200,exactResponseUrl:true,exactBody:true},redirect:{status:0,exactResponseUrl:false,exactBody:false}});
});
