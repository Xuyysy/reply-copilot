import test from "node:test";
import assert from "node:assert/strict";
import {createAuthorizedWebSource} from "../staging/discovery/web-source.js";
import {createDiscoveryProvider} from "../staging/discovery/provider.js";
const approval={authorized:true,origin:"https://x.com",path:"/i/api/graphql/fixtureRoute/SearchTimeline",features:{fixture_feature:true},minIntervalMs:1800,maxPages:2};
const body={data:{search_by_raw_query:{search_timeline:{timeline:{instructions:[{type:"TimelineAddEntries",entries:[]},{type:"TimelineTerminateTimeline",direction:"Bottom"}]}}}}};
const json=(data=body,init={})=>new Response(JSON.stringify(data),{headers:{"content-type":"application/json"},...init});
function setup(request,extra={}){
 let now=1795860000000,owner="10",key="account-1",origin=approval.origin;
 const waits=[],source=createAuthorizedWebSource({approval,identify:async()=>({ownerUserId:owner,accountSessionId:key}),subscribeIdentity:()=>()=>{},getOrigin:()=>origin,request,clock:()=>now,uuid:()=>"test-connection",wait:async ms=>{waits.push(ms);now+=ms;},...extra});
 return {source,waits,clock:()=>now,changeIdentity:()=>{key="account-2"},changeOrigin:()=>{origin="https://example.com"}};
}
const args={ownerUserId:"10",query:"AI lang:zh",cursor:null,sort:"latest"};
async function connect(fixture){
 const connection=await fixture.source.connect({ownerUserId:"10"});
 const provider=createDiscoveryProvider({transport:connection.transport,binding:connection.binding,clock:fixture.clock,maxPages:fixture.source.maxPages});
 return {provider,connection,close(){provider.close();connection.close();}};
}
test("approved web transport performs only fixed-origin read and carries exact query and cursor",async()=>{
 const calls=[],fixture=setup(async(url,options)=>{calls.push({url,options});return json()});
 const c=await connect(fixture);
 assert.equal((await c.provider.readPage(args)).terminal,true);
 await c.provider.readPage({...args,cursor:"synthetic-cursor"});
 assert.equal(calls.length,2);assert.deepEqual(fixture.waits,[1800]);
 const u=new URL(calls[1].url);assert.equal(u.origin,approval.origin);assert.equal(u.pathname,approval.path);
 assert.deepEqual(JSON.parse(u.searchParams.get("variables")),{rawQuery:args.query,product:"Latest",querySource:"typed_query",count:20,cursor:"synthetic-cursor"});
 assert.equal(calls[0].options.method,"GET");assert.equal(calls[0].options.credentials,"same-origin");assert.equal(calls[0].options.redirect,"error");
 assert.deepEqual(calls[0].options.headers,{accept:"application/json"});c.close();
});
test("web transport requires approval and fixed safe route before a request",()=>{
 for(const a of [{...approval,authorized:false},{...approval,origin:"https://example.com"},{...approval,path:"/other"},{...approval,minIntervalMs:0},{...approval,features:{fixture:"value"}}]){
  assert.throws(()=>setup(()=>assert.fail("unexpected request"),{approval:a}),/source_unavailable|invalid_context/);
 }
});
test("denial, challenge and rate limit do not retry or open another session",async()=>{
 for(const [response,error] of [[new Response("denied",{status:401}),"unauthenticated"],[new Response("denied",{status:403}),"forbidden"],[new Response("challenge",{headers:{"cf-mitigated":"challenge"}}),"forbidden"],[new Response("limited",{status:429,headers:{"retry-after":"120"}}),"rate_limited"]]){
  let calls=0;const f=setup(async()=>{calls++;return response});const c=await connect(f);
  await assert.rejects(()=>c.provider.readPage(args),new RegExp(error));c.close();
  await assert.rejects(()=>f.source.connect({ownerUserId:"10"}),/forbidden|unauthenticated|rate_limited/);assert.equal(calls,1);
 }
});
test("identity drift and wrong origin fence reads",async()=>{
 let f=setup(async()=>{f.changeIdentity();return json()});let c=await connect(f);
 await assert.rejects(()=>c.provider.readPage(args),/identity_changed/);c.close();
 let calls=0;f=setup(async()=>{calls++;return json()});c=await connect(f);f.changeOrigin();
 await assert.rejects(()=>c.provider.readPage(args),/identity_changed/);assert.equal(calls,0);c.close();
});
test("unbounded or malformed body rejected",async()=>{
 for(const response of [new Response("<html>login</html>",{headers:{"content-type":"text/html"}}),json(body,{headers:{"content-type":"application/json","content-length":"2097153"}}),new Response("x".repeat(2097153),{headers:{"content-type":"application/json"}})]){
  const f=setup(async()=>response),c=await connect(f);
  await assert.rejects(()=>c.provider.readPage(args),/schema_changed|page_capacity/);c.close();
 }
});

test("identity event immediately closes old connection and fences late HTTP result",async()=>{
 let listener,release,entered;const started=new Promise(r=>{entered=r});let calls=0;
 const f=setup(async()=>{calls++;entered();return await new Promise(r=>{release=r});},{subscribeIdentity:fn=>{listener=fn;return ()=>{listener=null}}});
 const stop=f.source.subscribeIdentity(()=>{});
 const c=await connect(f),pending=c.provider.readPage(args);await started;
 listener();const next=await f.source.connect({ownerUserId:"10"});release(json());
 await assert.rejects(pending,/cancelled/);assert.equal(calls,1);next.close();c.close();stop();
});

test("session client distinguishes unavailable operation, service, network and GraphQL limits without retry",async()=>{
 for(const [make,error,locked] of [
  [()=>new Response("missing",{status:404}),"operation_unavailable",true],
  [()=>new Response("unavailable",{status:503}),"service_unavailable",false],
  [()=>{throw Error("private network detail");},"network_unavailable",false],
  [()=>json({errors:[{code:88,message:"private detail"}],data:body.data}),"rate_limited",true],
  [()=>json({errors:[{code:999,message:"private detail"}],data:body.data}),"schema_changed",false]
 ]){
  let calls=0;const f=setup(async()=>{calls++;return make();});const c=await connect(f);
  await assert.rejects(()=>c.provider.readPage(args),e=>e.message===error);c.close();
  assert.equal(calls,1);
  if(locked)await assert.rejects(()=>f.source.connect({ownerUserId:"10"}),e=>e.message===error);
  else{const next=await f.source.connect({ownerUserId:"10"});next.close();}
  assert.equal(calls,1);
 }
});
test("401 retains its original denial classification on reopen; denial body is never read",async()=>{
 let calls=0;const f=setup(async()=>{calls++;return {status:401,headers:new Headers(),get body(){throw Error("must not read")}};});
 const c=await connect(f);await assert.rejects(()=>c.provider.readPage(args),/unauthenticated/);c.close();
 await assert.rejects(()=>f.source.connect({ownerUserId:"10"}),/unauthenticated/);assert.equal(calls,1);
});

test("request deadline aborts a hung session read and reports only a bounded diagnostic",async()=>{
 let requestSignal;const f=setup(async(_url,options)=>{requestSignal=options.signal;return new Promise(()=>{});},{approval:{...approval,requestTimeoutMs:250}}),c=await connect(f);
 const outcome=await Promise.race([
  c.provider.readPage(args).then(()=>"unexpected_success",error=>error.message),
  new Promise(resolve=>setTimeout(()=>resolve("hung"),500))
 ]);
 assert.equal(outcome,"time_limit");assert.equal(requestSignal.aborted,true);c.close();
});

test("request deadline also bounds a response body that never finishes",async()=>{
 let bodySignal;const response={status:200,redirected:false,url:approval.origin+approval.path,headers:new Headers({"content-type":"application/json"}),body:{getReader(){return {read(){return new Promise(()=>{});},cancel(){return Promise.resolve();},releaseLock(){}};}}};
 const f=setup(async(_url,options)=>{bodySignal=options.signal;return response;},{approval:{...approval,requestTimeoutMs:250}}),c=await connect(f);
 await assert.rejects(()=>c.provider.readPage(args),e=>e.message==="time_limit");
 assert.equal(bodySignal.aborted,true);c.close();
});

test("caller cancellation remains distinct from timeout and aborts the request",async()=>{
 let requestSignal;const f=setup(async(_url,options)=>{requestSignal=options.signal;return new Promise(()=>{});},{approval:{...approval,requestTimeoutMs:1000}}),c=await connect(f),controller=new AbortController();
 const pending=c.provider.readPage({...args,signal:controller.signal});setTimeout(()=>controller.abort(),20);
 await assert.rejects(()=>pending,e=>e.message==="cancelled");assert.equal(requestSignal.aborted,true);c.close();
});

test("malformed response URL is sanitized and permanently blocks this client",async()=>{
 let calls=0;const f=setup(async()=>{calls++;return {status:200,headers:new Headers({"content-type":"application/json"}),redirected:false,url:"%"};});
 const c=await connect(f);await assert.rejects(()=>c.provider.readPage(args),e=>e.message==="forbidden");c.close();
 await assert.rejects(()=>f.source.connect({ownerUserId:"10"}),e=>e.message==="forbidden");assert.equal(calls,1);
});

test("same-origin response on another path is rejected without reading its body",async()=>{
 let calls=0;const f=setup(async()=>{calls++;return {status:200,headers:new Headers({"content-type":"application/json"}),redirected:false,url:"https://x.com/i/flow/login",get body(){throw Error("must not read")}};});
 const c=await connect(f);await assert.rejects(()=>c.provider.readPage(args),e=>e.message==="forbidden");c.close();
 await assert.rejects(()=>f.source.connect({ownerUserId:"10"}),e=>e.message==="forbidden");assert.equal(calls,1);
});
