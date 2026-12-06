// Isolated native Safari integration fixture. Only loopback, synthetic
// account and mock model. The page never receives the web approval cookie
// or reads GM storage. Native Userscripts must inject the separate artifact.
import {fixture,worker} from "../tests/helpers/payment-v2.mjs";
import {createServer} from "node:http";
import {randomBytes,randomUUID,createHash,createHmac} from "node:crypto";
import {writeFileSync,renameSync,existsSync,unlinkSync} from "node:fs";
import {resolve} from "node:path";
const out=resolve(process.argv[2]||"");
if(!process.argv[2]||!existsSync(out))throw Error("Local fixture output directory required");
const f=fixture();
Object.assign(f.env,{ENVIRONMENT:"development",API_ORIGIN:"http://127.0.0.1:8787",WEB_ORIGIN:"http://127.0.0.1:5173",IOS_MVP_ENABLED:"1",AI_MODE:"mock",PAYMENTS_ENABLED:"0"});
f.DB.batch=async statements=>{f.sql.exec("BEGIN");try{
 const result=statements.map(s=>{if(/\bRETURNING\b/i.test(s.query)){const rows=f.sql.prepare(s.query).all(...s.args);return {results:rows,meta:{changes:rows.length}};}
 return {results:[],meta:{changes:Number(f.sql.prepare(s.query).run(...s.args).changes)}};});
 f.sql.exec("COMMIT");return result;
}catch(e){f.sql.exec("ROLLBACK");throw e;}};
const token=randomBytes(32).toString("hex"),now=Date.now();
f.sql.prepare("INSERT INTO sessions(id,token_hash,user_id,kind,created_at,expires_at) VALUES(?,?,'test-user','web',?,?)")
 .run(randomUUID(),createHash("sha256").update(token).digest("hex"),now,now+600000);
const approval={Origin:f.env.WEB_ORIGIN,Cookie:"rc_session="+token,"X-Reply-Copilot-Action":"1","X-CSRF-Token":createHmac("sha256",f.env.AUTH_HASH_SECRET).update("csrf:"+token).digest("hex")};
const nonce=randomUUID().replaceAll("-",""),pagePath="/rh-mvp/"+nonce+"/reply",reportPath="/rh-mvp-report/"+nonce;
let issuedCode=null,approved=false,expected=null,report=null,errors=0,pageHits=0,approvalStarted=false;
const calls=[];
function save(){
 const state={pageUrl:"http://127.0.0.1:18765"+pagePath,pageHits,issued:!!issuedCode,approved,errors,calls,
  balance:f.sql.prepare("SELECT free_balance FROM credit_accounts WHERE user_id='test-user'").get().free_balance,
  report:report?{state:report.state,inputs:report.inputs,submits:report.submits,hostCount:report.hostCount,inline:report.inline,
   empty:report.text==="",correctDraft:!!expected&&report.text===expected}:null};
 const path=resolve(out,"mvp-native-evidence.json");
 writeFileSync(path+".tmp",JSON.stringify(state,null,2)+"\n");renameSync(path+".tmp",path);
}
const html='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><base href="https://x.com/home"><link rel="icon" href="data:,"><title>RH local MVP fixture</title><style>body{font:16px system-ui;margin:12px}article,form{margin:8px 0}textarea{box-sizing:border-box;width:100%;font:16px system-ui;min-height:72px}button{min-height:44px}main,form,section{min-width:0;max-width:100%}</style></head>'+
 '<body><main><h1>RH local MVP fixture</h1><article data-testid="tweet"><a href="https://x.com/alex/status/123"><time>now</time></a><div data-testid="tweetText">Building in public.</div><button type="button" data-testid="reply">Reply</button></article></main><script>'+
 'let inputs=0,submits=0;document.querySelector("[data-testid=reply]").addEventListener("click",e=>{if(!e.isTrusted||document.querySelector("form"))return;const dialog=document.createElement("section");dialog.setAttribute("role","dialog");const preview=document.querySelector("article").cloneNode(true);preview.querySelector("button").remove();dialog.append(preview);const form=document.createElement("form");form.addEventListener("submit",e=>{e.preventDefault();submits++});const wrapper=document.createElement("div"),editor=document.createElement("textarea");editor.id="edit";editor.dataset.testid="tweetTextarea_0";editor.setAttribute("aria-label","Post your reply");wrapper.append(editor);form.append(wrapper);const send=document.createElement("button");send.type="submit";send.textContent="Post";send.disabled=true;editor.addEventListener("input",()=>{inputs++;send.disabled=!editor.value});form.append(send);dialog.append(form);document.querySelector("main").append(dialog);editor.focus();});'+
 'let previous="",sending=false;setInterval(async()=>{const e=document.querySelector("#edit"),hosts=[...document.querySelectorAll("[data-rc-ios-poc]")],h=hosts[0];if(!e||sending)return;const r=h?.getBoundingClientRect();const value=JSON.stringify({state:h?.dataset.state||null,inputs,submits,hostCount:hosts.length,text:e.value,inline:!!h&&getComputedStyle(h).position==="static"&&e.parentElement.nextElementSibling===h&&r.left>=-1&&r.right<=document.documentElement.clientWidth+1&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1});if(value===previous)return;sending=true;try{const res=await fetch(location.origin+'+JSON.stringify(reportPath)+',{method:"POST",headers:{"Content-Type":"application/json"},body:value,cache:"no-store"});if(res.ok)previous=value;}finally{sending=false;}},250);'+
 '</script></body></html>';
async function bytes(req,limit=32768){let n=0,parts=[];for await(const part of req){n+=part.length;if(n>limit)throw Error("size");parts.push(part);}return Buffer.concat(parts);}
const page=createServer(async(req,res)=>{
 try{
  if(req.method==="GET"&&req.url===pagePath){pageHits++;save();res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});return res.end(html);}
  if(req.method==="POST"&&req.url===reportPath){
   const r=JSON.parse((await bytes(req,8192)).toString("utf8"));
   if(!r||typeof r.text!=="string"||r.text.length>4096||!Number.isInteger(r.inputs)||!Number.isInteger(r.submits)||!Number.isInteger(r.hostCount)||typeof r.inline!=="boolean"||!(r.state===null||typeof r.state==="string"))throw Error("report");
   report=r;save();res.writeHead(204);return res.end();
  }
  res.writeHead(404);res.end();
 }catch{errors++;save();res.writeHead(400);res.end();}
});
const api=createServer(async(req,res)=>{
 try{
  if(!req.url?.startsWith("/v1/ios/")){res.writeHead(404);return res.end();}
  const body=await bytes(req),headers=new Headers();
  for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(","):v);
  const response=await worker.fetch(new Request(f.env.API_ORIGIN+req.url,{method:req.method,headers,...(["GET","OPTIONS","HEAD"].includes(req.method)?{}:{body})}),f.env);
  const data=Buffer.from(await response.arrayBuffer());
  if(response.status===200&&req.method==="POST"){
   if(req.url==="/v1/ios/device-code")issuedCode=JSON.parse(data).deviceCode;
   if(req.url==="/v1/ios/ai/generate")expected="[TEST DRAFT — DO NOT SEND] "+JSON.parse(JSON.parse(data).raw).replies.light_humor;
  }
  calls.push({path:req.url,method:req.method,status:response.status,origin:headers.get("Origin"),cookie:headers.has("Cookie")});save();
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(data);
 }catch{errors++;save();res.writeHead(500);res.end();}
});
const listen=(server,port)=>new Promise((ok,no)=>{server.once("error",no);server.listen(port,"127.0.0.1",ok);});
await listen(page,18765);await listen(api,8787);save();
const flag=resolve(out,"mvp-approve-local");
const interval=setInterval(async()=>{
 if(approvalStarted||!issuedCode||!existsSync(flag))return;
 approvalStarted=true;unlinkSync(flag);
 try{const r=await f.call("/v1/extension/approve",{body:{deviceCode:issuedCode},headers:approval});
  if(r.status!==200)throw Error("approval status");approved=true;
 }catch{errors++;}save();
},250);
function stop(){clearInterval(interval);page.closeAllConnections();api.closeAllConnections();page.close();api.close();f.sql.close();process.exit(0);}
process.on("SIGTERM",stop);process.on("SIGINT",stop);
