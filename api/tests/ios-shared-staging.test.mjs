import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {localWebApproval} from "./helpers/ios-local-approval.mjs";
import {createServer} from "node:http";
import {withMomentumBrowser} from "../../tests/helpers/momentum-browser.js";
import {buildLocalMvpFixture} from "../scripts/build-ios-mvp-fixture.mjs";
import { fixture, worker, withProvider } from "./helpers/payment-v2.mjs";
import {LocalMvpSession} from "../../userscript/phase1/local-mvp-session.mjs";
import {createLocalGmSession,createStagingGmSession} from "../../userscript/phase1/local-gm-session.mjs";
import {createLocalIosTransport,createStagingIosTransport,IOS_STAGING_API,IOS_STAGING_WEB} from "../../userscript/phase1/local-ios-transport.mjs";
import {buildStagingIosCandidate} from "../scripts/build-ios-staging-candidate.mjs";
import {Script,runInNewContext} from "node:vm";
import {readFileSync} from "node:fs";

const displayed=requestId=>({requestId,eventType:"displayed",reason:"visible_candidate",surface:"inline"});
const unshown=requestId=>({requestId,eventType:"not_displayed",reason:"context_changed",surface:"none"});
const isDisplayed=x=>x.path.endsWith("/display-outcome")&&x.eventType==="displayed";
const isUnshown=x=>x.path.endsWith("/display-outcome")&&x.eventType==="not_displayed";
function setup(){
 const f=fixture();
 // Existing shared visible-v1 schema, applied ONLY to this memory fixture.
 f.sql.exec(readFileSync(new URL("../sql-proposals/0033_ai_visible_delivery.sql",import.meta.url),"utf8"));
 Object.assign(f.env,{ENVIRONMENT:"development",API_ORIGIN:"http://127.0.0.1:8787",IOS_MVP_ENABLED:"1",AI_VISIBLE_DELIVERY_SCHEMA_READY:"1",AI_MODE:"mock"});
 f.DB.batch=async statements=>{f.sql.exec("BEGIN");try{const out=statements.map(s=>{
  if(/\bRETURNING\b/i.test(s.query)){const rows=f.sql.prepare(s.query).all(...s.args);return {results:rows,meta:{changes:rows.length}};}
  return {results:[],meta:{changes:Number(f.sql.prepare(s.query).run(...s.args).changes)}};
 });f.sql.exec("COMMIT");return out;}catch(e){f.sql.exec("ROLLBACK");throw e;}};
 const call=(path,{method="POST",body={},headers={},origin="https://x.com"}={})=>worker.fetch(new Request(f.env.API_ORIGIN+path,{method,headers:{Origin:origin,"Content-Type":"application/json",...headers},...(["GET","OPTIONS"].includes(method)?{}:{body:JSON.stringify(body)})}),f.env);
 const json=async(r,status=200)=>{const b=await r.json();assert.equal(r.status,status,JSON.stringify(b));return b;};
 const issue=async()=>json(await call("/v1/ios/device-code",{body:{deviceId:randomUUID()}}));
 const approve=async code=>{const r=await f.call("/v1/extension/approve",{body:{deviceCode:code},headers:{Origin:f.env.WEB_ORIGIN}});assert.equal(r.status,200,JSON.stringify(r.body));};
 const exchange=async deviceToken=>json(await call("/v1/ios/exchange",{body:{deviceToken}}));
 const link=async()=>{const b=await issue();await approve(b.deviceCode);return exchange(b.deviceToken);};
 return {...f,call,json,issue,approve,exchange,link};
}
test("iOS routes opt-in, exact path/method/origin preflight and no cookie auth",async()=>{
 const f=setup();try{
  const pre=await f.call("/v1/ios/ai/generate",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type, idempotency-key"}});
  assert.equal(pre.status,204);assert.equal(pre.headers.get("Access-Control-Allow-Origin"),"https://x.com");assert.equal(pre.headers.get("Access-Control-Allow-Credentials"),null);
  for(const [path,opts,status] of [
    ["/v1/ios/device-code",{origin:"https://evil.invalid",body:{deviceId:randomUUID()}},403],
    ["/v1/ios/device-code",{headers:{Cookie:"rc_session="+"b".repeat(64)},body:{deviceId:randomUUID()}},403],
    ["/v1/ios/me",{method:"GET",headers:{Cookie:"rc_session="+"b".repeat(64)}},403],
    ["/v1/ios/me",{method:"GET"},401],
    ["/v1/ios/admin/users",{method:"GET"},404],
    ["/v1/ios/me?x=1",{method:"GET"},404],
    ["/v1/ios/me",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"GET","Access-Control-Request-Headers":"x-csrf-token"}},403],
    ["/v1/extension/device-code",{body:{deviceId:randomUUID()}},403]
  ])assert.equal((await f.call(path,opts)).status,status,path);
  f.env.IOS_MVP_ENABLED="0";assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,404);
  f.env.IOS_MVP_ENABLED="1";f.env.ENVIRONMENT="staging";f.env.API_ORIGIN="https://api-staging.example.test";assert.equal((await f.call("/v1/ios/me",{method:"GET"})).status,404);
 }finally{f.sql.close();}
});
test("iOS approved exchange is recoverable once and isolated from legacy credentials",async()=>{
 const f=setup();try{
  const b=await f.issue();
  assert.equal((await f.exchange(b.deviceToken)).status,"pending");
  await f.approve(b.deviceCode);
  const s=await f.exchange(b.deviceToken);assert.equal(s.status,"approved");
  assert.deepEqual(await f.exchange(b.deviceToken),s);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM sessions WHERE kind='extension'").get().n,1);
  const headers={Authorization:"Bearer "+s.accessToken};
  const me=await f.json(await f.call("/v1/ios/me",{method:"GET",headers}));
  assert.deepEqual(me.user,{userId:"test-user",status:"active",emailVerified:true,accountLabel:"v***@example.test"});
  assert.ok(!JSON.stringify(me).includes("v2@example.test"));
  const website=await f.json(await f.call("/v1/me",{method:"GET",headers:{Origin:f.env.WEB_ORIGIN,Cookie:"rc_session="+"b".repeat(64)}}));
  assert.equal(website.user.email,"v2@example.test");
  assert.equal((await f.call("/v1/me",{method:"GET",headers})).status,401);
  const legacy=await f.json(await f.call("/v1/extension/device-code",{origin:f.env.EXTENSION_ORIGIN,body:{deviceId:randomUUID()}}));await f.approve(legacy.deviceCode);
  assert.equal((await f.call("/v1/ios/exchange",{body:{deviceToken:legacy.deviceToken}})).status,400);
  const chrome=await f.json(await f.call("/v1/extension/exchange",{origin:f.env.EXTENSION_ORIGIN,body:{deviceToken:legacy.deviceToken}}));
  assert.equal((await f.call("/v1/ios/me",{method:"GET",headers:{Authorization:"Bearer "+chrome.accessToken}})).status,401);
  assert.equal((await f.call("/v1/extension/exchange",{origin:f.env.EXTENSION_ORIGIN,body:{deviceToken:b.deviceToken}})).status,400);
  await f.json(await f.call("/v1/ios/auth/logout",{headers}));
  assert.equal((await f.call("/v1/ios/me",{method:"GET",headers})).status,401);
  assert.equal((await f.call("/v1/ios/exchange",{body:{deviceToken:b.deviceToken}})).status,400);
 }finally{f.sql.close();}
});
test("iOS local mock AI uses existing quota and delivery idempotency",async()=>{
 const f=setup();try{
  const s=await f.link(),headers={Authorization:"Bearer "+s.accessToken};
  const requestId=randomUUID(),body={requestId,post:{text:"Synthetic fixture",url:"https://x.com/example/status/123"},outputSchemaVersion:2,deliveryProtocol:"visible-v1"};
  const before=f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance;
  const r=await f.json(await f.call("/v1/ios/ai/generate",{headers:{...headers,"Idempotency-Key":requestId},body}));
  assert.equal(r.requestId,requestId);assert.equal(typeof r.raw,"string");
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,before);
  const path="/v1/ios/ai/requests/"+requestId;
  assert.equal((await f.call(path+"/delivered",{headers,body:{requestId}})).status,404);
  const ack=path+"/display-outcome";
  assert.equal((await f.json(await f.call(ack,{headers,body:displayed(requestId)}))).alreadyConfirmed,false);
  assert.equal((await f.json(await f.call(ack,{headers,body:displayed(requestId)}))).alreadyConfirmed,true);
  assert.equal(f.sql.prepare("SELECT delivery_protocol FROM ai_requests WHERE request_id=?").get(requestId).delivery_protocol,"visible-v1");
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_display_events WHERE request_id=? AND event_type='displayed'").get(requestId).n,1);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,before-1);
 }finally{f.sql.close();}
});

function mobileFixture(f){
 let now=Date.now(),lose=null,failWrites=false,afterResponse=null;
 const calls=[],records=new Map(),deviceId=randomUUID();
 const storage={async get(k){return records.get(k);},async set(k,v){if(failWrites)throw Error("fixture storage failed");records.set(k,v);}};
 // Synthetic browser boundary ONLY: inject fixture-page Origin because
 // Node Request does not synthesize browser Origin. The client itself cannot.
 const fetchImpl=async(url,init)=>{
  assert.equal(new URL(url).origin,"http://127.0.0.1:8787");
  assert.equal(init.redirect,"error");assert.equal(init.credentials,"omit");assert.equal(init.referrerPolicy,"no-referrer");
  assert.equal(init.headers.has("Origin"),false);assert.equal(init.headers.has("Cookie"),false);
  const h=new Headers(init.headers);h.set("Origin","https://x.com");
  const res=await worker.fetch(new Request(url,{method:init.method,headers:h,...(init.body===undefined?{}:{body:init.body})}),f.env);
  calls.push({path:new URL(url).pathname,status:res.status,eventType:init.body?JSON.parse(init.body).eventType:undefined});
  if(lose===new URL(url).pathname){lose=null;throw Error("synthetic lost response after worker completion");}
  if(afterResponse)await afterResponse(new URL(url).pathname,res);
  Object.defineProperty(res,"url",{value:url});
  return res;
 };
 const create=()=>new LocalMvpSession({deviceId,clock:()=>now,verificationOrigin:f.env.WEB_ORIGIN,storage,fetchImpl});
 const bind=async c=>{await c.initialize();const pending=await c.beginBinding();await f.approve(pending.auth.deviceCode);now+=3000;const review=await c.pollBinding();await c.confirmIdentity(review.auth.ownerId);c.setEditor("123");};
 const input=()=>({requestId:randomUUID(),sourceText:"Synthetic mobile fixture",sourceUrl:"https://x.com/example/status/123",replyStyle:"natural-friendly"});
 return {create,bind,input,calls,records,fetchImpl,clock:()=>now,tick:ms=>now+=ms,lose:path=>{lose=path;},failWrites:()=>{failWrites=true;},afterResponse:fn=>{afterResponse=fn;}};
}
test("local mobile client reopens after uncertain exchange with same server session",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await c.initialize();
  const pending=await c.beginBinding();await f.approve(pending.auth.deviceCode);m.tick(3000);
  m.lose("/v1/ios/exchange");
  await assert.rejects(c.pollBinding(),{code:"TRANSPORT_UNCERTAIN"});
  assert.equal(c.view().auth.status,"exchange-outcome-unknown");
  const next=m.create();await next.initialize();m.tick(3000);
  const review=await next.retryExchange();assert.equal(review.auth.status,"identity-review");
  assert.equal(review.auth.ownerId,"test-user");
  const confirmed=await next.confirmIdentity(review.auth.ownerId);
  assert.equal(confirmed.auth.status,"connected");assert.ok(!JSON.stringify(confirmed).includes("token"));
  assert.equal(f.sql.prepare("SELECT count(*) n FROM sessions WHERE kind='extension'").get().n,1);
  const reopened=m.create();const restored=await reopened.initialize();
  assert.equal(restored.auth.status,"identity-review");await reopened.confirmIdentity("test-user");
  assert.equal(reopened.view().auth.status,"connected");
 }finally{f.sql.close();}
});
test("local mobile client presents before ACK and returns selectable candidates after ACK",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);
  const before=f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance;
  const view=await c.generate(m.input(),candidate=>{
   assert.equal(Object.keys(candidate.replies).length,3);
   assert.equal(c.view().result,null);
   assert.equal(m.calls.filter(isDisplayed).length,0);
   assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,before);
   return true;
  });
  assert.equal(Object.keys(view.result.result.replies).length,3);assert.equal(view.recoveryRequired,false);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,before-1);
  const next=m.create();assert.equal((await next.initialize()).auth.status,"identity-review");
  await next.confirmIdentity("test-user");assert.equal(next.view().result,null);
  await next.logout();assert.equal(next.view().auth.status,"idle");
  const last=m.create();assert.equal((await last.initialize()).auth.status,"idle");
 }finally{f.sql.close();}
});
test("durable journal blocks new generation after lost ACK until read-only settlement recovery",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);const input=m.input();
  m.lose("/v1/ios/ai/requests/"+input.requestId+"/display-outcome");
  await assert.rejects(c.generate(input,()=>true),{code:"TRANSPORT_UNCERTAIN"});
  assert.equal(c.view().result,null);assert.equal(c.view().recoveryRequired,true);
  const next=m.create();await next.initialize();await next.confirmIdentity("test-user");next.setEditor("123");
  await assert.rejects(next.generate(m.input(),()=>true),{code:"RECOVERY_REQUIRED"});
  const settled=await next.recoverSettlement();assert.equal(settled.recoveryRequired,false);assert.equal(settled.result,null);
  assert.equal(m.calls.filter(x=>x.path==="/v1/ios/ai/generate").length,1);
  assert.equal(m.calls.filter(isDisplayed).length,1);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
 }finally{f.sql.close();}
});
test("durable journal write failure prevents dispatching generation",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);m.failWrites();
  await assert.rejects(c.generate(m.input(),()=>true),{code:"STORAGE_RECOVERY_REQUIRED"});
  assert.equal(c.view().blocked,true);assert.equal(c.view().result,null);
  assert.equal(m.calls.filter(x=>x.path==="/v1/ios/ai/generate").length,0);
 }finally{f.sql.close();}
});
test("local mobile transport rejects destinations and route or method mismatch before fetch",async()=>{
 let calls=0;const fetchImpl=async()=>{calls++;throw Error("not expected");};
 assert.throws(()=>createLocalIosTransport({origin:"https://x.com",fetchImpl}),{code:"INVALID_FIXTURE_ORIGIN"});
 const send=createLocalIosTransport({fetchImpl});
 for(const command of [
  {method:"GET",path:"https://evil.invalid",bearer:"a".repeat(64)},
  {method:"GET",path:"/v1/me?x=1",bearer:"a".repeat(64)},
  {method:"POST",path:"/v1/me",bearer:"a".repeat(64),body:{}},
  {method:"GET",path:"/v1/me"},
  {method:"POST",path:"/v1/extension/device-code",bearer:"a".repeat(64),body:{deviceId:randomUUID()}}
 ])await assert.rejects(send(command),{code:"INVALID_DESCRIPTOR"});
 assert.equal(calls,0);
});

test("same-session lost ACK settlement unblocks a new request without re-ACK",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);
  const input=m.input();m.lose("/v1/ios/ai/requests/"+input.requestId+"/display-outcome");
  await assert.rejects(c.generate(input,()=>true),{code:"TRANSPORT_UNCERTAIN"});
  assert.equal((await c.recoverSettlement()).recoveryRequired,false);
  assert.equal(c.view().result,null);
  assert.equal(Object.keys((await c.generate(m.input(),()=>true)).result.result.replies).length,3);
  assert.equal(m.calls.filter(isDisplayed).length,2);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,198);
 }finally{f.sql.close();}
});

const listen=(server,port)=>new Promise((resolve,reject)=>{
 server.once("error",reject);server.listen(port,"127.0.0.1",()=>{server.removeListener("error",reject);resolve();});
});
const close=server=>new Promise(resolve=>{if(!server.listening)return resolve();server.close(resolve);server.closeAllConnections?.();});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test("local browser inline MVP: automatic draft on reply, candidate switching, protected draft, no auto-send",{timeout:90000},async()=>{
 const f=setup();f.env.WEB_ORIGIN="http://127.0.0.1:5173";
 const approval=localWebApproval(f);
 const bundle=buildLocalMvpFixture(),nonce=randomUUID().replaceAll("-",""),pagePath="/rh-mvp/"+nonce+"/reply";
 const requests=[];let errors=0;
 const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><base href="https://x.com/home"><link rel="icon" href="data:,">'+
 '<style>body{font:16px system-ui;margin:12px}article,form{margin:8px 0}textarea{box-sizing:border-box;width:100%;font:16px system-ui;min-height:80px}button{min-height:44px}main,form,section{min-width:0;max-width:100%}</style>'+
 '<main><article data-testid="tweet"><a href="https://x.com/alex/status/123"><time>now</time></a><div data-testid="tweetText">Building in public.</div><button type="button" data-testid="reply">Reply</button></article></main>'+
 '<script>window.sent=0;window.inputs=0;window.fixtureErrors=0;window.nextDraft="";window.addEventListener("error",()=>window.fixtureErrors++);window.addEventListener("unhandledrejection",()=>window.fixtureErrors++);'+
 // Explicit synthetic GM stand-in. This browser test does not establish
 // extension storage isolation; that remains a separate native gate.
 'const values=new Map();window.GM={async getValue(k,d){return values.has(k)?values.get(k):d},async setValue(k,v){values.set(k,v)},async setClipboard(){}};'+
 // Record real visible UI state at the actual fetch dispatch boundary.
 'window.ackPresentation=[];const realFetch=window.fetch.bind(window);window.fetch=(url,init)=>{if(String(url).endsWith("/display-outcome")&&JSON.parse(init.body).eventType==="displayed"){const host=document.querySelector("[data-rc-ios-poc]"),buttons=[...(host?.shadowRoot?.querySelectorAll("button[data-style]:not([hidden])")||[])];window.ackPresentation.push({state:host?.dataset.state,count:buttons.filter(b=>b.getBoundingClientRect().width>0&&b.getBoundingClientRect().height>0&&b.textContent.includes("TEST DRAFT")).length,disabled:buttons.every(b=>b.disabled),inputs:window.inputs});}return realFetch(url,init);};'+
 'document.querySelector("[data-testid=reply]").addEventListener("click",e=>{if(!e.isTrusted||document.querySelector("form"))return;const dialog=document.createElement("section");dialog.setAttribute("role","dialog");'+
 'const preview=document.querySelector("article").cloneNode(true);preview.querySelector("button").remove();dialog.append(preview);const form=document.createElement("form");form.addEventListener("submit",e=>{e.preventDefault();window.sent++});'+
 'const wrapper=document.createElement("div"),editor=document.createElement("textarea");editor.id="edit";editor.dataset.testid="tweetTextarea_0";editor.setAttribute("aria-label","Post your reply");editor.value=window.nextDraft;window.nextDraft="";wrapper.append(editor);form.append(wrapper);'+
 'const send=document.createElement("button");send.type="submit";send.textContent="Post";send.disabled=!editor.value;editor.addEventListener("input",()=>{window.inputs++;send.disabled=!editor.value});form.append(send);const cancel=document.createElement("button");cancel.type="button";cancel.id="fixture-close";cancel.textContent="Cancel";cancel.addEventListener("click",()=>dialog.remove());form.append(cancel);dialog.append(form);document.querySelector("main").append(dialog);editor.focus();});</script>'+
 '<script>\n'+bundle.replaceAll("</script","<\\/script")+'\n</script>';
 const pageServer=createServer((req,res)=>{
  if(req.method==="GET"&&req.url===pagePath){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});res.end(html);}
  else{res.writeHead(404);res.end();}
 });
 const apiServer=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const part of req)chunks.push(part);
   const url=f.env.API_ORIGIN+req.url;
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(","):v);
   const response=await worker.fetch(new Request(url,{method:req.method,headers,...(["GET","OPTIONS","HEAD"].includes(req.method)?{}:{body:Buffer.concat(chunks)})}),f.env);
   requests.push({path:req.url,method:req.method,status:response.status,origin:headers.get("Origin"),cookie:headers.has("Cookie")});
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{errors++;res.writeHead(500);res.end();}
 });
 try{
  await listen(pageServer,18765);await listen(apiServer,8787);
  await withMomentumBrowser("<script>window.momentumReady=true</script>",async({evaluate,call})=>{
   await call("Emulation.setDeviceMetricsOverride",{width:402,height:874,deviceScaleFactor:1,mobile:false});
   await call("Page.navigate",{url:"http://127.0.0.1:18765"+pagePath});await call("Page.bringToFront");
   const until=async expression=>{
    for(let i=0;i<150;i++){try{const result=await evaluate(expression);if(result)return result;}catch{}await wait(100);}
    throw Error("Local inline UI state not reached");
   };
   await until('document.readyState==="complete"&&!!document.querySelector("[data-testid=reply]")');
   // The local async bundle opens GM storage before registering Reply.
   await wait(400);
   const click=async expression=>{
    const point=await until('(()=>{const b='+expression+';if(!b||b.hidden||b.disabled)return null;b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    await call("Input.dispatchMouseEvent",{type:"mousePressed",...point,button:"left",clickCount:1});
    await call("Input.dispatchMouseEvent",{type:"mouseReleased",...point,button:"left",clickCount:1});
   };
   const shadow='document.querySelector("[data-rc-ios-poc]")?.shadowRoot';
   const control=k=>shadow+'?.querySelector("[data-action='+k+']")';
   await click('document.querySelector("[data-testid=reply]")');
   await until('!!'+control("bind")+'&&!'+control("bind")+'.disabled');
   assert.equal(await evaluate('document.querySelector("#edit").value'),"");
   assert.equal(requests.filter(x=>x.method==="POST").length,0);
   await click(control("bind"));
   const code=await until('(()=>{const t='+control("binding-info")+'?.textContent||"";return t.match(/[A-F0-9]{8}/)?.[0]||null})()');
   assert.equal((await approval.identity()).userId,"test-user");
   await approval.approve(code);
   await wait(3200);await click(control("poll"));await click(control("confirm"));
   // First open still requires explicit identity confirmation, not another
   // Generate or candidate click. A connected subsequent open needs neither.
   const filled='document.querySelector("[data-rc-ios-poc]")?.dataset.state==="filled"';
   await until(filled);
   const first=await evaluate('document.querySelector("#edit").value');
   assert.match(first,/^\[TEST DRAFT — DO NOT SEND\] /);
   assert.equal(await evaluate('window.inputs'),1);
   assert.equal(await evaluate('window.sent'),0);
   assert.equal(await evaluate('('+shadow+').querySelectorAll("button[data-style][aria-pressed=true]").length'),1);
   assert.equal(requests.filter(x=>x.method==="POST"&&x.path==="/v1/ios/ai/generate").length,1);
   assert.equal(await evaluate('('+shadow+').querySelectorAll("button[data-style]:not([hidden])").length'),3);
   assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-rc-ios-poc]")).position'),"static");
   assert.equal(requests.filter(x=>x.method==="POST"&&x.path.endsWith("/display-outcome")).length,1);
   assert.deepEqual(await evaluate('window.ackPresentation'),[{state:"presenting",count:3,disabled:true,inputs:0}]);
   const target=shadow+'?.querySelector("button[data-style][aria-pressed=false]:not([hidden])")';
   const choice=await evaluate('(()=>{const b='+target+';return {style:b.dataset.style,text:b.textContent.slice(b.textContent.indexOf("[TEST DRAFT"))}})()');
   assert.match(choice.text,/^\[TEST DRAFT — DO NOT SEND\] /);
   assert.notEqual(choice.text,first);
   await click(target);
   // The previous draft is already in "filled" state when the async GM
   // lease is requested. Wait for a NEW native input and verified selection,
   // not merely the preceding filled state.
   await until('('+filled+')&&window.inputs===2&&document.querySelector("#edit").value==='+JSON.stringify(choice.text)+'&&('+shadow+').querySelector("button[data-style][aria-pressed=true]")?.dataset.style==='+JSON.stringify(choice.style));
   const switched=await evaluate('document.querySelector("#edit").value');
   assert.equal(switched,choice.text);
   assert.notEqual(switched,first);
   assert.equal(await evaluate('window.inputs'),2);assert.equal(await evaluate('window.sent'),0);
   assert.equal(requests.filter(x=>x.method==="POST"&&x.path==="/v1/ios/ai/generate").length,1);
   assert.equal(await evaluate('window.fixtureErrors'),0);
   assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
   assert.ok(requests.filter(x=>x.path.startsWith("/v1/ios/")).every(x=>x.origin==="http://127.0.0.1:18765"&&!x.cookie&&x.status<400));
   await click('document.querySelector("#fixture-close")');
   await until('!document.querySelector("[data-rc-ios-poc]")&&!document.querySelector("#edit")');
   // Existing draft is detected at association time; it cannot cause a
   // generation, display receipt, debit, or overwritten draft.
   await evaluate('window.nextDraft="Existing user draft"');
   await click('document.querySelector("[data-testid=reply]")');
   await until('document.querySelector("[data-rc-ios-poc]")?.dataset.state==="protected"');
   await wait(300);
   assert.equal(await evaluate('document.querySelector("#edit").value'),"Existing user draft");
   assert.equal(requests.filter(x=>x.method==="POST"&&x.path==="/v1/ios/ai/generate").length,1);
   assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
   await click('document.querySelector("#fixture-close")');
   await until('!document.querySelector("[data-rc-ios-poc]")&&!document.querySelector("#edit")');
   // Already connected: the trusted Reply click alone starts generation.
   await click('document.querySelector("[data-testid=reply]")');
   await until(filled);
   assert.match(await evaluate('document.querySelector("#edit").value'),/^\[TEST DRAFT — DO NOT SEND\] /);
   await wait(300);
   assert.equal(await evaluate('window.inputs'),3);
   assert.equal(await evaluate('window.sent'),0);
   assert.equal(requests.filter(x=>x.method==="POST"&&x.path==="/v1/ios/ai/generate").length,2);
   assert.equal(requests.filter(x=>x.method==="POST"&&x.path.endsWith("/display-outcome")).length,2);
   assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,198);
   assert.equal(await evaluate('window.fixtureErrors'),0);
   await click(control("close"));assert.equal(await evaluate('!!document.querySelector("[data-rc-ios-poc]")'),false);
  });
  assert.equal(errors,0);
 }finally{await close(apiServer);await close(pageServer);f.sql.close();}
});

test("explicit abandon creates server tombstone for missing request, never silently clears it",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);
  const input=m.input();
  // Persist a request journal, but fail the first dispatch BEFORE it reaches
  // the server: use a separate transport fixture for the current instance.
  const saved=[...m.records.entries()].find(([k])=>k==="rh-ios-fixture-v1");
  assert.ok(saved);
  const r=JSON.parse(saved[1]);r.journal={ownerId:"test-user",requestId:input.requestId};
  m.records.set(saved[0],JSON.stringify(r));
  const next=m.create();await next.initialize();await next.confirmIdentity("test-user");next.setEditor("123");
  await assert.rejects(next.recoverSettlement(),{code:"RECOVERY_REQUIRED"});
  assert.equal(next.view().recoveryRequired,true);
  const released=await next.recoverSettlement({abandon:true});
  assert.equal(released.recoveryRequired,false);assert.equal(released.result,null);
  assert.equal(f.sql.prepare("SELECT status FROM ai_requests WHERE user_id=? AND request_id=?").get("test-user",input.requestId).status,"upstream_failed");
  assert.equal(m.calls.filter(x=>x.path.endsWith("/abandon")).length,1);
  assert.equal(m.calls.filter(isDisplayed).length,0);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,200);
 }finally{f.sql.close();}
});

test("local web approval helper checks actual Worker identity and CSRF without wrapper",async()=>{
 const f=setup();f.env.WEB_ORIGIN="http://127.0.0.1:5173";
 try{
  const approval=localWebApproval(f);
  assert.equal((await approval.identity()).userId,"test-user");
  const b=await f.issue();await approval.approve(b.deviceCode);
  assert.equal((await f.exchange(b.deviceToken)).status,"approved");
 }finally{f.sql.close();}
});

test("GM adapter serializes same-origin operations and rejects outdated tab checkpoint",async()=>{
 const f=setup();f.env.WEB_ORIGIN="http://127.0.0.1:5173";
 try{
  const m=mobileFixture(f),approval=localWebApproval(f);
  const records=new Map();let holder=false,seq=0;
  const gm={async getValue(k,d){return records.has(k)?records.get(k):d;},async setValue(k,v){records.set(k,v);}};
  const locks={async request(name,options,fn){
   assert.equal(name,"rh-ios-local-mvp-storage-v1");
   assert.deepEqual(options,{mode:"exclusive",ifAvailable:true});
   if(holder)return fn(null);
   holder=true;try{return await fn({name});}finally{holder=false;}
  }};
  const make=()=>createLocalGmSession({gm,locks,fetchImpl:m.fetchImpl,clock:m.clock,randomUUID:()=>{seq++;return randomUUID();}});
  const first=await make();await first.initialize();
  const second=await make();await second.initialize();
  assert.equal(seq,1);
  const pending=await first.beginBinding();
  await assert.rejects(second.beginBinding(),{code:"STORAGE_RECOVERY_REQUIRED"});
  assert.equal(second.view().blocked,true);
  assert.equal(m.calls.filter(c=>c.path==="/v1/ios/device-code").length,1);
  await approval.approve(pending.auth.deviceCode);m.tick(3000);
  const review=await first.pollBinding();await first.confirmIdentity(review.auth.ownerId);first.setEditor("123");
  const third=await make();await third.initialize();await third.confirmIdentity("test-user");third.setEditor("123");
  // Confirming identical identity preserves identical checkpoint.
  const input=m.input();
  const both=await Promise.allSettled([first.generate(input,()=>true),third.generate(m.input(),()=>true)]);
  assert.equal(both.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(both.filter(x=>x.status==="rejected"&&x.reason.code==="BUSY").length,1);
  assert.equal(m.calls.filter(c=>c.path==="/v1/ios/ai/generate").length,1);
  assert.equal(m.calls.filter(isDisplayed).length,1);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
  let chosen=0;await first.useCandidate(()=>{chosen++;});assert.equal(chosen,1);
  await third.logout();
  await assert.rejects(first.useCandidate(()=>{chosen++;}),{code:"STORAGE_RECOVERY_REQUIRED"});
  assert.equal(chosen,1);assert.equal(first.view().result,null);
 }finally{f.sql.close();}
});
test("GM adapter refuses missing Web Locks rather than unsafe fallback",async()=>{
 let reads=0;const gm={async getValue(){reads++;},async setValue(){throw Error("unexpected write");}};
 await assert.rejects(createLocalGmSession({gm,fetchImpl:async()=>{throw Error("unexpected fetch");},randomUUID}),{code:"STORAGE_RECOVERY_REQUIRED"});
 assert.equal(reads,0);
});

test("expired pending authorization survives reopening without blocking explicit fresh binding",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),first=m.create();await first.initialize();
  await first.beginBinding();
  // Model a stored code whose local deadline elapsed before reopening.
  // Do not advance only the client clock relative to the real Worker clock.
  const record=JSON.parse(m.records.get("rh-ios-fixture-v1"));
  record.auth.expiresAt=m.clock()-1;
  m.records.set("rh-ios-fixture-v1",JSON.stringify(record));
  const second=m.create(),expired=await second.initialize();
  assert.equal(expired.auth.status,"expired");assert.equal(expired.blocked,false);
  assert.equal(JSON.parse(m.records.get("rh-ios-fixture-v1")).auth,null);
  assert.equal(m.calls.filter(c=>c.path==="/v1/ios/exchange").length,0);
  const pending=await second.beginBinding();assert.equal(pending.auth.status,"pending");
  assert.equal(m.calls.filter(c=>c.path==="/v1/ios/device-code").length,2);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM sessions WHERE kind='extension'").get().n,0);
 }finally{f.sql.close();}
});

test("legacy journal with unknown ACK eligibility preserves ready reservation until expiry",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);
  const input=m.input(),id=input.requestId;
  const balance=()=>f.sql.prepare("SELECT free_balance,free_generation_reserved FROM credit_accounts WHERE user_id='test-user'").get();
  // Worker completes generation but the response is lost before client ACK.
  m.lose("/v1/ios/ai/generate");
  await assert.rejects(c.generate(input,()=>true),{code:"TRANSPORT_UNCERTAIN"});
  assert.equal(c.view().result,null);
  assert.equal(c.view().recoveryRequired,true);
  assert.equal(balance().free_balance,200);
  assert.equal(balance().free_generation_reserved,1);
  // Old checkpoints do not prove ACK was never eligible; keep old behavior.
  const legacy=JSON.parse(m.records.get("rh-ios-fixture-v1"));
  delete legacy.journal.ackMayHaveBeenSent;
  m.records.set("rh-ios-fixture-v1",JSON.stringify(legacy));
  const next=m.create();await next.initialize();await next.confirmIdentity("test-user");next.setEditor("123");
  await assert.rejects(next.recoverSettlement({abandon:true}),{code:"RECOVERY_REQUIRED"});
  assert.equal(next.view().result,null);
  assert.equal(balance().free_generation_reserved,1);
  assert.equal(m.calls.filter(x=>x.path.endsWith("/abandon")).length,0);
  assert.equal(m.calls.filter(isDisplayed).length,0);
  // Simulate deadline passing on the isolated SQLite fixture only.
  f.sql.prepare("UPDATE ai_requests SET response_expires_at=? WHERE user_id='test-user' AND request_id=?").run(Date.now()-1000,id);
  const settled=await next.recoverSettlement({abandon:true});
  assert.equal(settled.recoveryRequired,false);assert.equal(settled.result,null);
  assert.equal(balance().free_balance,200);
  assert.equal(balance().free_generation_reserved,0);
  assert.equal(m.calls.filter(x=>x.path.endsWith("/abandon")).length,1);
  assert.equal(m.calls.filter(isDisplayed).length,0);
  const generated=await next.generate(m.input(),()=>true);
  assert.equal(generated.result.replyEligible,true);
  assert.equal(balance().free_balance,199);
  assert.equal(balance().free_generation_reserved,0);
  assert.equal(m.calls.filter(isDisplayed).length,1);
 }finally{f.sql.close();}
});

function stagingSetup(){
 const f=setup();
 Object.assign(f.env,{ENVIRONMENT:"staging",API_ORIGIN:IOS_STAGING_API,WEB_ORIGIN:IOS_STAGING_WEB,IOS_MVP_ENABLED:"0",IOS_STAGING_ENABLED:"1",AI_MODE:"mock",PAYMENTS_ENABLED:"0",XIAODOU_WEBHOOKS_ENABLED:"0"});
 return f;
}
test("Staging iOS is separately opt-in, exact HTTPS X origin only; Production never enabled",async()=>{
 const f=stagingSetup();
 try{
  const opts={method:"GET"};
  const disabled=async()=>assert.equal((await f.call("/v1/ios/me",opts)).status,404);
  f.env.IOS_STAGING_ENABLED=undefined;await disabled();
  f.env.IOS_STAGING_ENABLED="0";await disabled();
  f.env.IOS_STAGING_ENABLED="1";
  f.env.AI_VISIBLE_DELIVERY_SCHEMA_READY="0";await disabled();f.env.AI_VISIBLE_DELIVERY_SCHEMA_READY="1";
  assert.equal((await f.call("/v1/ios/me",opts)).status,401);
  const pre=await f.call("/v1/ios/ai/generate",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type, idempotency-key"}});
  assert.equal(pre.status,204);assert.equal(pre.headers.get("Access-Control-Allow-Origin"),"https://x.com");assert.equal(pre.headers.get("Access-Control-Allow-Credentials"),null);
  for(const origin of ["https://twitter.com","https://www.x.com","https://evil.invalid","http://127.0.0.1:18765","null",""]){
   const res=await f.call("/v1/ios/me",{...opts,origin});assert.equal(res.status,403);assert.equal(res.headers.get("Access-Control-Allow-Origin"),null);
  }
  assert.equal((await f.call("/v1/ios/me",{...opts,headers:{Cookie:"rc_session="+"b".repeat(64)}})).status,403);
  assert.equal((await f.call("/v1/ios/device-code",{headers:{Authorization:"Bearer "+"a".repeat(64)},body:{deviceId:randomUUID()}})).status,403);
  assert.equal((await f.call("/v1/ios/admin/users",opts)).status,404);
  assert.equal((await f.call("/v1/ios/me?extra=1",opts)).status,404);
  assert.equal((await f.call("/v1/ios/me",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"GET","Access-Control-Request-Headers":"x-csrf-token"}})).status,403);
  f.env.AI_MODE="production";assert.equal((await f.call("/v1/ios/me",opts)).status,401); // authentication only; no model call
  f.env.AI_MODE="invalid";await disabled();f.env.AI_MODE="mock";
  f.env.WEB_ORIGIN="https://app.x-reply-helper.top";await disabled();f.env.WEB_ORIGIN=IOS_STAGING_WEB;
  f.env.API_ORIGIN="https://api.x-reply-helper.top";await disabled();f.env.API_ORIGIN=IOS_STAGING_API;
  const foreign=await worker.fetch(new Request("https://api.x-reply-helper.top/v1/ios/me",{headers:{Origin:"https://x.com"}}),f.env);assert.equal(foreign.status,404);
  f.env.ENVIRONMENT="production";await disabled();
  f.env.ENVIRONMENT="development";f.env.API_ORIGIN="http://127.0.0.1:8787";await disabled();
  const config=JSON.parse(readFileSync(new URL("../wrangler.jsonc",import.meta.url),"utf8"));
  assert.equal(config.env.staging.vars.API_ORIGIN,IOS_STAGING_API);assert.equal(config.env.staging.vars.WEB_ORIGIN,IOS_STAGING_WEB);
  assert.notEqual(config.env.staging.vars.IOS_STAGING_ENABLED,"1");
  assert.notEqual(config.env.production.vars.IOS_STAGING_ENABLED,"1");
 }finally{f.sql.close();}
});

test("Staging transport and GM profile use actual Worker with mock AI, isolated namespace and no external I/O",async()=>{
 const f=stagingSetup();
 try{
  await withProvider(()=>{throw Error("External fetch prohibited in Staging fixture");},async external=>{
   const records=new Map(),requests=[],locksUsed=[];
   const gm={async getValue(k,d){return records.has(k)?records.get(k):d;},async setValue(k,v){records.set(k,v);}};
   const locks={async request(name,opts,fn){locksUsed.push(name);assert.deepEqual(opts,{mode:"exclusive",ifAvailable:true});return fn({name});}};
   let now=Date.now();
   const fetchImpl=async(url,init)=>{
    assert.equal(new URL(url).origin,IOS_STAGING_API);
    assert.equal(init.credentials,"omit");assert.equal(init.redirect,"error");assert.equal(init.referrerPolicy,"no-referrer");
    assert.equal(init.headers.has("Origin"),false);assert.equal(init.headers.has("Cookie"),false);
    const headers=new Headers(init.headers);headers.set("Origin","https://x.com");
    // Construct Request only. Never call fetch against the Staging address.
    const res=await worker.fetch(new Request(url,{method:init.method,headers,...(init.body===undefined?{}:{body:init.body})}),f.env);
    requests.push({method:init.method,path:new URL(url).pathname,status:res.status,eventType:init.body?JSON.parse(init.body).eventType:undefined});
    Object.defineProperty(res,"url",{value:url});return res;
   };
   const opts={gm,locks,clock:()=>now,randomUUID,fetchImpl};
   const local=await createLocalGmSession({...opts,fetchImpl:()=>{throw Error("Local fetch must not run");}});
   await local.initialize();
   const localDevice=records.get("rh-ios-fixture-device-v1");
   const c=await createStagingGmSession(opts);await c.initialize();
   assert.notEqual(records.get("rh-ios-staging-device-v1"),localDevice);
   assert.equal(requests.length,0);
   const pending=await c.beginBinding();
   assert.equal(pending.auth.verificationUrl,IOS_STAGING_WEB+"/account?device_code="+pending.auth.deviceCode);
   await f.approve(pending.auth.deviceCode);now+=3000;
   const review=await c.pollBinding();assert.equal(review.auth.ownerId,"test-user");
   assert.equal(review.auth.accountLabel,"v***@example.test");
   assert.ok(!JSON.stringify(review).includes("v2@example.test"));
   await c.confirmIdentity("test-user");c.setEditor("123");
   const input={requestId:randomUUID(),sourceText:"Synthetic staging fixture",sourceUrl:"https://x.com/example/status/123",replyStyle:"natural-friendly"};
   const v=await c.generate(input,()=>true);
   assert.equal(v.result.replyEligible,true);assert.equal(Object.keys(v.result.result.replies).length,3);
   assert.equal(v.recoveryRequired,false);
   let chosen=0;await c.useCandidate(()=>{chosen++;});assert.equal(chosen,1);
   assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
   assert.equal(requests.filter(x=>x.path==="/v1/ios/ai/generate").length,1);
   assert.equal(requests.filter(isDisplayed).length,1);
   const next=await createStagingGmSession(opts);assert.equal((await next.initialize()).auth.status,"identity-review");
   await next.confirmIdentity("test-user");assert.equal(next.view().result,null);
   await next.logout();
   assert.equal(records.get("rh-ios-fixture-device-v1"),localDevice);
   assert.equal(records.has("rh-ios-fixture-v1"),false);
   assert.ok(locksUsed.includes("rh-ios-local-mvp-storage-v1"));
   assert.ok(locksUsed.includes("rh-ios-staging-storage-v1"));
   assert.equal(external.length,0);
  });
 }finally{f.sql.close();}
});

test("Staging transport rejects arbitrary hosts and redirects without widening local transport",async()=>{
 let calls=0;
 const fake=async(url,init)=>{calls++;assert.equal(url,IOS_STAGING_API+"/v1/ios/me");assert.equal(init.redirect,"error");const r=new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json"}});Object.defineProperty(r,"url",{value:IOS_STAGING_API+"/unexpected"});return r;};
 for(const origin of ["https://api.x-reply-helper.top","http://127.0.0.1:8787",IOS_STAGING_API+"/","https://evil.invalid"]){
  assert.throws(()=>createStagingIosTransport({origin,fetchImpl:fake}),{code:"INVALID_STAGING_ORIGIN"});
 }
 assert.throws(()=>createLocalIosTransport({origin:IOS_STAGING_API,fetchImpl:fake}),{code:"INVALID_FIXTURE_ORIGIN"});
 assert.throws(()=>createStagingIosTransport(),{code:"INVALID_STAGING_ORIGIN"});
 const send=createStagingIosTransport({fetchImpl:fake});
 await assert.rejects(send({method:"GET",path:"/v1/me?x=1",bearer:"a".repeat(64)}),{code:"INVALID_DESCRIPTOR"});
 assert.equal(calls,0);
 await assert.rejects(send({method:"GET",path:"/v1/me",bearer:"a".repeat(64)}),{code:"TRANSPORT_UNCERTAIN"});
 assert.equal(calls,1);
});

test("Staging acceptance bundle is separate, syntactically valid and inert outside exact top-level X",async()=>{
 const code=buildStagingIosCandidate();
 const meta=code.split("// ==/UserScript==")[0];
 assert.match(meta,/STAGING ACCEPTANCE ONLY/);
 assert.deepEqual(meta.match(/\/\/ @match .+/g),["// @match https://x.com/*"]);
 assert.match(meta,/\/\/ @inject-into content/);
 assert.match(meta,/\/\/ @grant GM.getValue/);
 assert.match(meta,/\/\/ @grant GM.setValue/);
 assert.match(meta,/\/\/ @noframes/);
 assert.match(code,/\[TEST DRAFT — DO NOT SEND\]/);
 assert.match(code,/RhStagingMvp\.createStagingGmSession/);
 assert.doesNotMatch(code,/const location=Object.freeze/);
 new Script(code);
 for(const [origin,frame] of [["https://twitter.com",false],["http://127.0.0.1:18765",false],["https://x.com",true]]){
  const window={location:{origin}};window.top=frame?{}:window;
  // No GM, fetch, DOM or navigation available: wrong target must return
  // before accessing any of them.
  await runInNewContext(code,{window});
 }
});

test("expired confirmed session can rebind explicitly only when no unsettled journal exists",async()=>{
 const f=setup();
 try{
  const m=mobileFixture(f),first=m.create();await m.bind(first);
  const key="rh-ios-fixture-v1";
  const checkpoint=JSON.parse(m.records.get(key));
  // Age the isolated fixture's entire session lifetime, not just its end:
  // the schema requires expires_at > created_at even for expired rows.
  const expiredAt=Math.min(m.clock(),Date.now())-1000;
  checkpoint.auth.expiresAt=expiredAt;
  const aged=f.sql.prepare("UPDATE sessions SET created_at=?,expires_at=? WHERE kind='extension'").run(expiredAt-86400000,expiredAt);
  assert.equal(Number(aged.changes),1);
  const baseline=m.calls.length;
  const uncertain={...checkpoint,journal:{ownerId:checkpoint.auth.ownerId,requestId:randomUUID()}};
  const raw=JSON.stringify(uncertain);m.records.set(key,raw);
  const protectedSession=m.create();
  await assert.rejects(protectedSession.initialize(),{code:"STORAGE_RECOVERY_REQUIRED"});
  assert.equal(protectedSession.view().blocked,true);
  assert.equal(protectedSession.view().recoveryRequired,true);
  assert.equal(m.records.get(key),raw);
  assert.throws(()=>protectedSession.beginBinding(),{code:"STORAGE_RECOVERY_REQUIRED"});
  assert.equal(m.calls.length,baseline);
  // Independent synthetic scenario: a settled, expired checkpoint.
  m.records.set(key,JSON.stringify(checkpoint));
  const reopened=m.create();const expired=await reopened.initialize();
  assert.equal(expired.auth.status,"expired");assert.equal(expired.blocked,false);
  assert.equal(JSON.parse(m.records.get(key)).auth,null);
  assert.equal(m.calls.length,baseline);
  const next=await reopened.beginBinding();assert.equal(next.auth.status,"pending");
  assert.equal(m.calls.length,baseline+1);
  assert.equal(m.calls.at(-1).path,"/v1/ios/device-code");
 }finally{f.sql.close();}
});

test("P0: close or replace editor before presentation releases reservation without ACK, next generation succeeds",async()=>{
 for(const mode of ["close","replace","not-visible"]){
  const f=setup();try{
   const m=mobileFixture(f),c=m.create();await m.bind(c);
   const input=m.input(),balance=()=>f.sql.prepare("SELECT free_balance,free_generation_reserved FROM credit_accounts WHERE user_id='test-user'").get();
   let started,finish;
   const entered=new Promise(resolve=>{started=resolve;});
   const hold=new Promise(resolve=>{finish=resolve;});
   const pending=c.generate(input,async candidate=>{assert.equal(Object.keys(candidate.replies).length,3);started();await hold;return mode!=="not-visible";});
   await entered;
   assert.deepEqual({...balance()},{free_balance:200,free_generation_reserved:1});
   assert.equal(c.view().result,null);
   if(mode==="close")c.setEditor(null);
   if(mode==="replace")c.setEditor("456");
   finish();
   await assert.rejects(pending,{code:"PRESENTATION_RELEASED"});
   assert.deepEqual({...balance()},{free_balance:200,free_generation_reserved:0});
   assert.equal(c.view().recoveryRequired,false);
   assert.equal(m.calls.filter(isDisplayed).length,0);
   assert.equal(m.calls.filter(isUnshown).length,1);assert.equal(m.calls.filter(x=>x.path.endsWith("/abandon")).length,0);
   assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,0);
   c.setEditor("123");assert.equal((await c.generate(m.input(),()=>true)).result.replyEligible,true);
   assert.deepEqual({...balance()},{free_balance:199,free_generation_reserved:0});
  }finally{f.sql.close();}
 }
});

test("P0: lost generation response and reopen releases undisplayed ready request without second model call or ACK",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);const input=m.input();
  m.lose("/v1/ios/ai/generate");
  await assert.rejects(c.generate(input,()=>{throw Error("No candidate reached presentation");}),{code:"TRANSPORT_UNCERTAIN"});
  assert.equal(JSON.parse(m.records.get("rh-ios-fixture-v1")).journal.ackMayHaveBeenSent,false);
  const reopened=m.create();await reopened.initialize();const v=await reopened.confirmIdentity("test-user");
  assert.equal(v.recoveryRequired,false);assert.equal(v.result,null);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,200);
  assert.equal(f.sql.prepare("SELECT free_generation_reserved FROM credit_accounts WHERE user_id='test-user'").get().free_generation_reserved,0);
  assert.equal(m.calls.filter(isDisplayed).length,0);
  assert.equal(m.calls.filter(isUnshown).length,1);assert.equal(m.calls.filter(x=>x.path.endsWith("/abandon")).length,0);
  reopened.setEditor("123");assert.equal((await reopened.generate(m.input(),()=>true)).result.replyEligible,true);
 }finally{f.sql.close();}
});

test("P0: closing during delayed ACK is charged only after presentation; terminal settlement does not block next editor",async()=>{
 const f=setup();try{
  const m=mobileFixture(f),c=m.create();await m.bind(c);
  const input=m.input();let presented=false,started,finish;
  const entered=new Promise(resolve=>{started=resolve;});
  const hold=new Promise(resolve=>{finish=resolve;});
  m.afterResponse(async path=>{if(path.endsWith("/display-outcome")){assert.equal(presented,true);started();await hold;}});
  const pending=c.generate(input,candidate=>{
   assert.equal(Object.keys(candidate.replies).length,3);
   assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,200);
   presented=true;return true;
  });
  await entered;assert.equal(JSON.parse(m.records.get("rh-ios-fixture-v1")).journal.ackMayHaveBeenSent,true);
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
  c.setEditor(null);finish();
  const settled=await pending;assert.equal(settled.result,null);assert.equal(settled.recoveryRequired,false);
  assert.equal(m.calls.filter(isDisplayed).length,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
  m.afterResponse(null);c.setEditor("123");assert.equal((await c.generate(m.input(),()=>true)).result.replyEligible,true);
 }finally{f.sql.close();}
});

test("iOS undisplayed release is exact-request atomic and cannot refund an ACK winner",async()=>{
 const f=setup();try{
  const s=await f.link(),headers={Authorization:"Bearer "+s.accessToken};
  for(const order of ["discard-first","ack-first"]){
   const requestId=randomUUID(),body={requestId,post:{text:"Synthetic fixture",url:"https://x.com/example/status/123"},outputSchemaVersion:2,deliveryProtocol:"visible-v1"};
   await f.json(await f.call("/v1/ios/ai/generate",{headers,body}));
   const path="/v1/ios/ai/requests/"+requestId;
   const discard=()=>f.call(path+"/display-outcome",{headers,body:unshown(requestId)});
   const ack=()=>f.call(path+"/display-outcome",{headers,body:displayed(requestId)});
   const state=async()=>(await f.json(await f.call(path,{method:"GET",headers}))).state;
   if(order==="discard-first"){
    assert.equal((await f.json(await discard())).released,true);
    assert.equal((await f.json(await discard())).released,true);
    assert.equal(await state(),"released");
    assert.equal((await ack()).status,409);
   }else{
    assert.equal((await f.json(await ack())).alreadyConfirmed,false);
    assert.equal((await f.json(await discard())).released,false);
    assert.equal(await state(),"delivered");
    assert.equal((await f.json(await ack())).alreadyConfirmed,true);
   }
  }
  assert.equal(f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,199);
  assert.equal(f.sql.prepare("SELECT free_generation_reserved FROM credit_accounts WHERE user_id='test-user'").get().free_generation_reserved,0);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind='generation_release'").get().n,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_usage_costs WHERE user_id='test-user'").get().n,2);
 }finally{f.sql.close();}
});

test("iOS paid credit release and ACK race settle exactly one terminal effect",async()=>{
 const f=setup();try{
  f.sql.prepare("UPDATE credit_batches SET remaining_credits=0,permanently_revoked_credits=200 WHERE id='free-batch'").run();
  f.sql.prepare("UPDATE credit_accounts SET free_balance=0,paid_balance=5 WHERE user_id='test-user'").run();
  f.sql.prepare("INSERT INTO credit_batches(id,user_id,bucket,source_kind,grant_credits,remaining_credits,granted_at,history_confidence,status) VALUES('paid-fixture','test-user','paid','legacy_paid',5,5,1,'tracked','active')").run();
  const s=await f.link(),headers={Authorization:"Bearer "+s.accessToken};
  const requestId=randomUUID(),body={requestId,post:{text:"Synthetic paid fixture",url:"https://x.com/example/status/123"},outputSchemaVersion:2,deliveryProtocol:"visible-v1"};
  await f.json(await f.call("/v1/ios/ai/generate",{headers,body}));
  const path="/v1/ios/ai/requests/"+requestId;
  const [release,ack]=await Promise.all([f.call(path+"/display-outcome",{headers,body:unshown(requestId)}),f.call(path+"/display-outcome",{headers,body:displayed(requestId)})]);
  assert.equal(release.status,200);
  const settled=await f.json(await f.call(path,{method:"GET",headers}));
  assert.ok(["released","delivered"].includes(settled.state));
  assert.equal(ack.status,settled.state==="released"?409:200);
  const a=f.sql.prepare("SELECT paid_balance,paid_generation_reserved FROM credit_accounts WHERE user_id='test-user'").get();
  assert.equal(a.paid_balance,settled.state==="released"?5:4);assert.equal(a.paid_generation_reserved,0);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind IN ('generation_debit','generation_release') AND reference_id=?").get("test-user:"+requestId).n,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_usage_costs WHERE request_id=?").get(requestId).n,1);
 }finally{f.sql.close();}
});

test("same account shares one balance, display-event and usage accounting across Chrome and iOS",async()=>{
 const f=stagingSetup();try{
  const mobile=await f.link(),mh={Authorization:"Bearer "+mobile.accessToken};
  const desktopCode=await f.json(await f.call("/v1/extension/device-code",{origin:f.env.EXTENSION_ORIGIN,body:{deviceId:randomUUID()}}));
  await f.approve(desktopCode.deviceCode);
  const desktop=await f.json(await f.call("/v1/extension/exchange",{origin:f.env.EXTENSION_ORIGIN,body:{deviceToken:desktopCode.deviceToken}}));
  const dh={Authorization:"Bearer "+desktop.accessToken};
  const payload=requestId=>({requestId,post:{text:"Synthetic unified fixture",url:"https://x.com/example/status/123"},outputSchemaVersion:2,deliveryProtocol:"visible-v1"});
  const mid=randomUUID(),did=randomUUID();
  const invalid=payload(randomUUID());delete invalid.deliveryProtocol;
  assert.equal((await f.call("/v1/ios/ai/generate",{headers:mh,body:invalid})).status,400);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_requests").get().n,0);
  await f.json(await f.call("/v1/ios/ai/generate",{headers:mh,body:payload(mid)}));
  await f.json(await f.call("/v1/ios/ai/requests/"+mid+"/display-outcome",{headers:mh,body:displayed(mid)}));
  const afterMobile=await f.json(await f.call("/v1/entitlements",{method:"GET",origin:f.env.EXTENSION_ORIGIN,headers:dh}));
  assert.equal(afterMobile.quota.freeRemaining,199);
  await f.json(await f.call("/v1/ai/generate",{origin:f.env.EXTENSION_ORIGIN,headers:dh,body:payload(did)}));
  assert.equal((await f.call("/v1/ai/requests/"+did+"/delivered",{origin:f.env.EXTENSION_ORIGIN,headers:dh,body:{requestId:did}})).status,409);
  await f.json(await f.call("/v1/ai/requests/"+did+"/display-outcome",{origin:f.env.EXTENSION_ORIGIN,headers:dh,body:displayed(did)}));
  const afterDesktop=await f.json(await f.call("/v1/ios/entitlements",{method:"GET",headers:mh}));
  assert.equal(afterDesktop.quota.freeRemaining,198);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_accounts").get().n,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_requests WHERE user_id='test-user' AND delivery_protocol='visible-v1' AND consumed=1").get().n,2);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_display_events WHERE user_id='test-user' AND event_type='displayed'").get().n,2);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM ai_usage_costs WHERE user_id='test-user'").get().n,2);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM credit_ledger WHERE kind='generation_debit'").get().n,2);
 }finally{f.sql.close();}
});
