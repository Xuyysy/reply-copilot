import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const BASE='20b98dbad05b9482df903424f46286f335183aa0';
test('modern X Chromium A/B: fresh per-snapshot visibility and native reply evidence reduce duplicate reads without changing decisions',{timeout:90000},()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'xrh-modern-speed-'));
 try{
  const files=['post-extractor','reply-detector','composer-adapter','composer-association'];
  const before=files.map(n=>execFileSync('git',['show',BASE+':content/'+n+'.js'],{encoding:'utf8'})).join('\n');
  const after=files.map(n=>readFileSync(new URL('../content/'+n+'.js',import.meta.url),'utf8')).join('\n');
  const run=(before,after)=>{
   const init=source=>{delete globalThis.ZaneReplyCopilotContent;new Function(source)();return globalThis.ZaneReplyCopilotContent;};
   const apis={before:init(before),after:init(after)};
   // Local file only: same X document base as the trusted CDP flow. A file:
   // base URI correctly fails the production same-origin native link guard.
   if(document.baseURI!=='https://x.com/home')throw Error('fixture base URI missing');
   const home='https://x.com/home',compose='https://x.com/compose/post?in_reply_to=202',id='202',url='https://x.com/fixture/status/202',text='Synthetic modern original',quote='Synthetic quoted content';
   const body=t=>'<div dir="auto" class="whitespace-pre-wrap">'+t+'</div>';
   const native='<div data-engagement-action="reply"><a href="'+compose+'">Reply</a></div>';
   const timestamp='<a data-status="active" href="'+url+'">8:58 PM</a>';
   const sourceQuote='<div role="link" data-slot="embedded-tweet-frame" data-href="https://x.com/quoted/status/303"><article>'+body(quote)+'</article></div>';
   const quoteArticle='<article>'+body(quote)+'</article>';
   const wrap=s=>'<div role="link" data-href="'+url+'"><a aria-hidden="true" href="'+url+'"></a><article>'+s+native+'</article></div>';
   const modalArticle='<article><a aria-hidden="true" href="'+url+'"></a>'+body(text)+'</article>';
   const cases=[
    {name:'timeline_linkless',source:wrap(body(text)),preview:body(text)},
    {name:'canonical_article',source:wrap(body(text)),preview:modalArticle,layoutReduction:true},
    {name:'focal_active_renamed',source:'<article>'+timestamp+'<div dir="auto" lang="en">'+text+'</div>'+native+'</article>',preview:body(text),nativeReduction:true},
    {name:'caption_quote',source:wrap(body(text)+sourceQuote),preview:body(text)+quoteArticle,layoutReduction:true},
    {name:'quote_only',source:wrap(sourceQuote),preview:quoteArticle,layoutReduction:true},
    {name:'video_caption',source:wrap(body(text)+'<video preload="none"></video>'),preview:modalArticle,layoutReduction:true},
    {name:'hybrid_legacy_body',source:'<article data-testid="tweet"><a href="'+url+'"><time>now</time></a><div data-testid="tweetText">'+text+'</div>'+native+'</article>',preview:'<div data-testid="tweetText">'+text+'</div>',layoutReduction:true},
   ];
   let queries=0,layout=0,nativeReads=0;
   const q=Element.prototype.querySelectorAll,qd=Document.prototype.querySelectorAll,rect=Element.prototype.getClientRects,style=globalThis.getComputedStyle;
   Element.prototype.querySelectorAll=function(s){queries++;if(s==='[data-engagement-action="reply"] a[href],a[data-engagement-action="reply"][href]')nativeReads++;return q.call(this,s)};
   Document.prototype.querySelectorAll=function(s){queries++;return qd.call(this,s)};
   Element.prototype.getClientRects=function(...args){layout++;return rect.apply(this,args)};
   globalThis.getComputedStyle=function(...args){layout++;return style.apply(this,args)};
   const use=k=>{globalThis.ZaneReplyCopilotContent=apis[k];return apis[k]};
   const projection=f=>({routeAllowed:f.routeAllowed,sourceUnchanged:f.sourceUnchanged,visibleDialogCount:f.visibleDialogCount,editors:f.editors.map(({node,dialog,...data})=>data)});
   const equal=(a,b,msg)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(msg)};
   const results=[];
   const stats=rs=>{const pct=(key,p)=>rs.map(r=>r[key]).sort((a,b)=>a-b)[Math.ceil(rs.length*p)-1];return {n:rs.length,queriesP50:pct('queries',.5),layoutReadsP50:pct('layout',.5),nativeReadsP50:pct('nativeReads',.5),scanP50:pct('ms',.5),scanP95:pct('ms',.95)}};
   for(const c of cases){
    document.body.innerHTML='<main>'+c.source+'</main><div data-base-ui-portal><div role="dialog" data-slot="xds-modal-surface">'+c.preview+'<div data-media-upload-dropzone><form><textarea aria-label="Post your reply" style="width:300px;height:70px"></textarea></form></div></div></div>';
    const article=document.querySelector('main article'),dialog=document.querySelector('[role="dialog"]'),editor=dialog.querySelector('textarea');
    editor.focus();
    const capture=k=>{const api=use(k),p=api.postExtractor.extractPost(article,home);if(!p.ok)throw Error('capture '+c.name+' '+k);return api.composerAssociation.capturePost({...p,replyRouteVerified:true},home);};
    const posts={before:capture('before'),after:capture('after')};
    const snap=(k,diagnostics=false)=>use(k).composerAssociation.snapshot(document,posts[k],home,compose,20,[],diagnostics);
    const reference=snap('before',true),candidate=snap('after',true);
    equal(projection(reference),projection(candidate),'diagnostic parity '+c.name);
    if(reference.editors[0]?.contextMatches!==true)throw Error('not a valid matching fixture '+c.name+': '+JSON.stringify(projection(reference)));
    const rows={before:[],after:[]};
    for(let i=0;i<70;i++)for(const k of i%2?['after','before']:['before','after']){
     queries=layout=nativeReads=0;
     const start=performance.now();let f;
     for(let j=0;j<5;j++){capture(k);f=snap(k);}
     const ms=(performance.now()-start)/5;
     if(f.editors[0]?.contextMatches!==true)throw Error('timed association '+c.name);
     if(i>=10)rows[k].push({queries:queries/5,layout:layout/5,nativeReads:nativeReads/5,ms});
    }
    const b=stats(rows.before),a=stats(rows.after);
    // Mutation on SAME element between snapshots: style hides textarea;
    // the candidate must never reuse the earlier visible/editor result.
    editor.style.display='none';
    const hidden=snap('after');equal(projection(snap('before')),projection(hidden),'hidden parity '+c.name);
    if(hidden.editors.length!==0)throw Error('stale hidden editor '+c.name);
    editor.style.display='block';editor.focus();
    equal(projection(snap('before')),projection(snap('after')),'restored parity '+c.name);
    // Inject explicitly different parent link, then remove it and recheck.
    const conflict=document.createElement('a');conflict.setAttribute('aria-hidden','true');conflict.href='https://x.com/other/status/999';dialog.prepend(conflict);
    const bad=snap('after');equal(projection(snap('before')),projection(bad),'conflict parity '+c.name);
    if(bad.editors[0]?.contextMatches===true)throw Error('accepted conflict '+c.name);
    conflict.remove();
    if(c.nativeReduction){
     // Same source link changes identity: no native-reply memo across calls.
     const link=article.querySelector('[data-engagement-action] a');link.href='https://x.com/compose/post?in_reply_to=999';
     for(const k of ['before','after'])if(use(k).postExtractor.extractPost(article,home).ok)throw Error('stale native route '+k);
     link.href=compose;
    }
    results.push({name:c.name,before:b,after:a,layoutReduction:!!c.layoutReduction,nativeReduction:!!c.nativeReduction});
   }
   Element.prototype.querySelectorAll=q;Document.prototype.querySelectorAll=qd;Element.prototype.getClientRects=rect;globalThis.getComputedStyle=style;
   document.body.innerHTML='<output id="result"></output>';document.getElementById('result').textContent=JSON.stringify(results);
  };
  const escape=s=>JSON.stringify(s).replace(/</g,'\\u003c');
  const file=path.join(dir,'ab.html');
  writeFileSync(file,'<!doctype html><html data-app-version="fixture"><head><base href="https://x.com/home"></head><body><script>try{('+run.toString()+')('+escape(before)+','+escape(after)+')}catch(e){document.body.innerHTML="<output id=result></output>";document.getElementById("result").textContent=JSON.stringify({error:String(e)});}</script></body></html>');
  const browser=process.env.CHROME_BINARY||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const r=spawnSync(browser,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-gpu','--no-first-run','--user-data-dir='+path.join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:65000,maxBuffer:2*1024*1024});
  assert.equal(r.status,0,r.stderr);
  const m=r.stdout.match(/<output id="result">([^<]+)<\/output>/);assert.ok(m,r.stdout.slice(-1200));
  const rows=JSON.parse(m[1]);assert.ok(Array.isArray(rows),JSON.stringify(rows));
  console.log('Modern reply scan A/B '+JSON.stringify({baseline:BASE,environment:'real Chromium synthetic DOM, exact source, no remote traffic or provider; capture+snapshot per sample',rows}));
  assert.equal(rows.length,7);
  for(const row of rows){
   assert.equal(row.after.n,60);
   assert.ok(row.after.queriesP50<=row.before.queriesP50,row.name+' extra selectors');
   assert.ok(row.after.layoutReadsP50<=row.before.layoutReadsP50,row.name+' extra layout reads');
   if(row.layoutReduction)assert.ok(row.after.layoutReadsP50<row.before.layoutReadsP50,row.name+' no layout read saving');
   if(row.nativeReduction)assert.ok(row.after.nativeReadsP50<row.before.nativeReadsP50,row.name+' no native link read saving');
   assert.ok(row.after.scanP95-row.before.scanP95<5,row.name+' material CPU regression');
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
