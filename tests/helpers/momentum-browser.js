import {spawn} from 'node:child_process';import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';
export async function withMomentumBrowser(html,action,{extensionPath=null,fixtureUrl=null,fixtureResponses={},fixtureDocuments={}}={}){
 const dir=mkdtempSync(path.join(tmpdir(),'xrh-momentum-'));let chrome,buffer='',seq=0,session,extensionSession=null;const fixtureRequests=[];const pending=new Map();
 const call=(method,params={},sid=session)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Isolated browser command timeout: '+method));},30000);pending.set(id,{resolve,reject,timer});chrome.stdio[3].write(JSON.stringify({id,method,params,...(sid?{sessionId:sid}:{})})+'\0');});
 try{
  writeFileSync(path.join(dir,'index.html'),'<meta name="viewport" content="width=device-width, initial-scale=1">'+html);
  chrome=spawn(process.env.CHROME_BINARY || (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome'),['--headless=new',...(process.env.CI?['--no-sandbox','--disable-dev-shm-usage']:[]),'--no-first-run','--disable-background-networking','--remote-debugging-pipe',...(extensionPath?['--enable-unsafe-extension-debugging','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']:[]),`--user-data-dir=${path.join(dir,'profile')}`,'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
  chrome.stdio[4].on('data',c=>{buffer+=c;let n;while((n=buffer.indexOf('\0'))>=0){const r=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);if(r.method==='Fetch.requestPaused'){const q=r.params;fixtureRequests.push(q.request.url);const extraDocument=q.resourceType==='Document'&&Object.hasOwn(fixtureDocuments,q.request.url);const isFixture=q.resourceType==='Document'&&(q.request.url===fixtureUrl||extraDocument);const jsonFixture=q.request.method==='GET'&&Object.hasOwn(fixtureResponses,q.request.url);void call(isFixture||jsonFixture?'Fetch.fulfillRequest':'Fetch.failRequest',isFixture||jsonFixture?{requestId:q.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:isFixture?'text/html; charset=utf-8':'application/json'}],body:Buffer.from(isFixture?'<meta name="viewport" content="width=device-width, initial-scale=1">'+(extraDocument?fixtureDocuments[q.request.url]:html):JSON.stringify(fixtureResponses[q.request.url])).toString('base64')}:{requestId:q.requestId,errorReason:'BlockedByClient'},r.sessionId).catch(()=>{});}const p=pending.get(r.id);if(p){pending.delete(r.id);clearTimeout(p.timer);r.error?p.reject(Error(r.error.message)):p.resolve(r);}}});
  if(extensionPath){
   if(!fixtureUrl)throw Error('Missing offline fixture URL');
   const loaded=await call('Extensions.loadUnpacked',{path:extensionPath},null);
   const extensionId=loaded.result.id;
   if(!/^[a-p]{32}$/.test(extensionId))throw Error('Invalid fixture extension ID');
   const extensionTarget=(await call('Target.createTarget',{url:'about:blank'},null)).result.targetId;
   extensionSession=(await call('Target.attachToTarget',{targetId:extensionTarget,flatten:true},null)).result.sessionId;
   await call('Page.enable',{},extensionSession);
   await call('Page.navigate',{url:'chrome-extension://'+extensionId+'/privacy.html'},extensionSession);
   for(let i=0;i<150;i++){const r=await call('Runtime.evaluate',{expression:'Boolean(globalThis.chrome?.storage?.local)',returnByValue:true},extensionSession);if(r.result.result.value)break;if(i===149)throw Error('Extension storage not ready');await new Promise(r=>setTimeout(r,20));}
  }
  const id=(await call('Target.createTarget',{url:'about:blank'},null)).result.targetId;session=(await call('Target.attachToTarget',{targetId:id,flatten:true},null)).result.sessionId;await call('Page.enable');if(fixtureUrl)await call('Fetch.enable',{patterns:[{urlPattern:'https://*',requestStage:'Request'},{urlPattern:'http://*',requestStage:'Request'}]});await call('Page.navigate',{url:fixtureUrl??pathToFileURL(path.join(dir,'index.html')).href});
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.result.exceptionDetails)throw Error(r.result.exceptionDetails.exception?.description);return r.result.result.value;};
  for(let i=0;i<150;i++){if(await evaluate('document.readyState==="complete"&&Boolean(window.momentumReady)'))break;if(i===149)throw Error('Fixture not ready');await new Promise(r=>setTimeout(r,10));}
  const evaluateExtension=async expression=>{if(!extensionSession)throw Error('No extension session');const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},extensionSession);if(r.result.exceptionDetails)throw Error(r.result.exceptionDetails.exception?.description);return r.result.result.value;};
  return await action({evaluate,call,evaluateExtension,fixtureRequests});
 }finally{
  if(chrome&&chrome.exitCode===null){const exited=new Promise(r=>chrome.once('exit',r));void call('Browser.close',{},null).catch(()=>{});const timer=setTimeout(()=>chrome.kill(),1500);await exited;clearTimeout(timer);}for(const p of pending.values())clearTimeout(p.timer);rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
}
