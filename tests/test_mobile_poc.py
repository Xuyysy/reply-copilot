"""Offline synthetic X fixtures. Requires Python Playwright and Chromium."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,json
ROOT=Path(__file__).resolve().parents[1]
SCRIPT=ROOT/'dist/userscript-staging/x-reply-helper-staging.user.js'
# Pure in-memory fixture, no navigation/network. A test-only location object
# supplies the mock X URL; the shipped bundle retains its real host guard.
FIXTURE_URL='https://x.com/home'
FIXTURE_SCRIPT=SCRIPT.read_text().replace('const globalThis=Object.create(null);','const globalThis=Object.create(null);\nconst location={get href(){return window.fixtureHref},get hostname(){return new URL(window.fixtureHref).hostname}};')
HTML='''<!doctype html><html><base href="https://x.com/home"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;margin:12px}textarea{width:95%;height:80px}[contenteditable]{min-height:65px;border:1px solid #aaa}button{padding:10px}article,form{margin:8px 0}</style><body><main id="main"></main><script>
const main=document.querySelector('main');window.sent=0;window.options={};window.fixtureHref="https://x.com/home";
function article(id,modern=false,quoted=false){const a=document.createElement('article');if(!modern)a.dataset.testid='tweet';a.innerHTML=modern?`<a aria-hidden="true" href="/alex/status/${id}">time</a><div dir="auto" class="whitespace-pre-wrap">Building in public.</div><div data-engagement-action="reply"><a class="reply" href="/compose/post?in_reply_to=${id}">Reply</a></div>`:`<a href="/alex/status/${id}"><time>now</time></a><div data-testid="tweetText">Building in public.</div><button class="reply" data-testid="reply">Reply</button>`;if(quoted){const q=document.createElement('div');q.dataset.testid='quoteTweet';q.innerHTML='<a href="/quoted/status/777"><time>quote</time></a><div data-testid="tweetText">Nested</div><button data-testid="reply" id="quote-reply">Reply</button>';a.append(q);}return a;}
function editor(kind){const e=document.createElement(kind==='old'?'div':'textarea');e.id='edit';e.setAttribute('aria-label','Post your reply');e.dataset.testid='tweetTextarea_0';if(kind==='old'){e.contentEditable='true';e.setAttribute('role','textbox');if(options.acceptPaste!==false)e.addEventListener('paste',ev=>{ev.preventDefault();e.textContent=ev.clipboardData.getData('text/plain');e.dispatchEvent(new InputEvent('input',{bubbles:true}));});}return e;}
function openComposer(id){const o=options;let area;if(o.modal){area=document.createElement('section');area.setAttribute('role','dialog');main.append(area);}else{window.fixtureHref=new URL(o.badRoute?'/compose/post?in_reply_to=999':o.legacyRoute?'/compose/tweet':'/compose/post?in_reply_to='+id,'https://x.com').href;main.replaceChildren();area=main;}if(!o.noPreview)area.append(article(o.badPreview?999:id,!!o.modern));const f=document.createElement('form');f.addEventListener('submit',ev=>{ev.preventDefault();window.sent++;});const wrap=document.createElement('div'),e=editor(o.kind);wrap.append(e);if(o.mirror){e.style.color='transparent';const m=document.createElement('div');m.setAttribute('aria-hidden','true');m.style.whiteSpace='pre-wrap';wrap.append(m);if(o.mirror==='good')e.addEventListener('input',()=>m.textContent=e.value);}f.append(wrap);if(o.attachment){const m=document.createElement('div');m.dataset.testid='attachments';m.innerHTML='<span>attachment</span>';f.append(m);}const b=document.createElement('button');b.type='submit';b.textContent='Post';b.disabled=true;if(o.ariaDisabled)b.setAttribute('aria-disabled','true');e.addEventListener('input',()=>{if(o.sendDisabled)return;const enable=()=>{b.disabled=!(e.value??e.textContent).length;};if(o.sendDelay)setTimeout(enable,o.sendDelay);else enable();});if(!o.noSend)f.append(b);if(o.duplicateSend){const b2=b.cloneNode(true);b2.disabled=false;f.append(b2);}area.append(f);if(o.secondEditor){const f2=document.createElement('form');f2.append(editor('new'));area.append(f2);}if(o.draft){if(e.localName==='textarea')e.value=o.draft;else e.textContent=o.draft;}if(!o.noFocus)e.focus();if(o.reset)e.addEventListener('input',()=>{queueMicrotask(()=>{e.value='';});});}
window.setup=(opts)=>{window.options=opts;main.replaceChildren();const a=article(123,!!opts.modern,!!opts.quote);main.append(a);a.querySelector('.reply').addEventListener('click',ev=>{ev.preventDefault();openComposer(123);});if(opts.quote)a.querySelector('#quote-reply').addEventListener('click',()=>openComposer(777));};
</script>'''
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
    def run(name,opts,check,click='.reply'):
        ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        pg=ctx.new_page(); errs=[]; requests=[]
        pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('request',lambda r:requests.append(r.url))
        pg.route('**/*',lambda r:r.abort())
        try:
            pg.set_content(HTML);pg.evaluate('(o)=>setup(o)',opts);pg.add_script_tag(content=FIXTURE_SCRIPT);pg.locator(click).click();check(pg)
            assert pg.evaluate('window.sent')==0,'unexpected submit';assert requests==[],requests;assert not errs,errs
            results.append({'name':name,'status':'PASS'});print('PASS',name,flush=True)
        except Exception as e:results.append({'name':name,'status':'FAIL','error':str(e)});print('FAIL',name,str(e),flush=True)
        finally:ctx.close()
    def wait(pg,st):pg.locator(f'[data-rc-ios-poc][data-state="{st}"]').wait_for(timeout=1800)
    def raw(pg):return pg.locator('#edit').first.evaluate('(e)=>e.value??e.innerText')
    def filled(pg):
        wait(pg,'filled');assert 'TEST DRAFT' in raw(pg);assert pg.locator('[data-rc-ios-poc]').count()==1;assert pg.locator('[data-rc-ios-poc]').evaluate('(e)=>getComputedStyle(e).position')=='static';assert pg.locator('[data-rc-ios-poc]').evaluate('(e)=>e.getBoundingClientRect().right<=innerWidth')
    def style(pg):
        filled(pg);pg.locator('[data-style="light_humor"]').click();wait(pg,'filled');assert 'mock joke' in raw(pg)
    def protected(pg):wait(pg,'protected');assert raw(pg)=='my draft'
    def typed(pg):pg.locator('#edit').fill('my draft');protected(pg);pg.wait_for_timeout(550);assert raw(pg)=='my draft'
    def after_edit(pg):filled(pg);pg.locator('#edit').fill('my draft');protected(pg);assert pg.locator('[data-style="light_humor"]').is_disabled()
    def empty(pg):pg.wait_for_timeout(650);assert raw(pg)=='';assert pg.locator('[data-rc-ios-poc][data-state="filled"]').count()==0
    def rejected(pg):wait(pg,'copy-only');assert pg.locator('[data-action="copy"]').is_enabled()
    def changed(pg):pg.evaluate("window.fixtureHref='https://x.com/compose/post?in_reply_to=999'; document.querySelector('#main').append(document.createElement('i'))");empty(pg)
    def close(pg):pg.locator('[data-action="close"]').click();empty(pg);assert pg.locator('[data-rc-ios-poc]').count()==0
    def retry(pg):
        filled(pg);before=raw(pg);pg.locator('[data-action=retry]').click();wait(pg,'filled');assert raw(pg)!=before and 'second mock' in raw(pg)
    def late_attachment(pg):
        pg.evaluate("const m=document.createElement('div');m.dataset.testid='attachments';m.innerHTML='<span>attachment</span>';document.querySelector('form').append(m)");empty(pg)
    def replaced(pg):
        pg.locator('#edit').evaluate('(e)=>e.replaceWith(e.cloneNode(true))');empty(pg)
    def route_only(pg):
        pg.evaluate("window.fixtureHref='https://x.com/compose/post?in_reply_to=999'");empty(pg)
    def remount(pg):filled(pg);pg.locator('[data-rc-ios-poc]').evaluate('(e)=>e.remove()');wait(pg,'filled');assert pg.locator('[data-rc-ios-poc]').count()==1
    def manual_copy(pg):
        rejected(pg);fallback=pg.locator('[data-action="manual-copy"]');assert fallback.is_visible();assert fallback.get_attribute('readonly') is not None;assert fallback.evaluate('(e)=>parseFloat(getComputedStyle(e).fontSize)>=16');assert 'TEST DRAFT' in fallback.input_value();assert raw(pg)==''
        pg.locator('[data-style="light_humor"]').click();wait(pg,'copy-only');assert 'mock joke' in fallback.input_value()
    def send_unready(pg):
        rejected(pg);assert 'TEST DRAFT' in raw(pg);assert pg.locator('[data-action="manual-copy"]').is_visible()
    def failed_clipboard(pg):
        filled(pg);pg.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('test refusal'))},configurable:true})");pg.locator('[data-action="copy"]').click();wait(pg,'copy-only');assert pg.locator('[data-action="manual-copy"]').input_value()==raw(pg)
    run('modern route textarea auto-fill + style',{'modern':True},style)
    run('legacy route contenteditable auto-fill + style',{'legacyRoute':True,'kind':'old'},style)
    run('legacy dialog auto-fill',{'modal':True,'kind':'old'},filled)
    run('exact modern route without preview',{'modern':True,'noPreview':True},filled)
    run('outer quote identity',{'quote':True},filled)
    run('nested quote click blocked',{'quote':True},empty,'#quote-reply')
    run('preexisting draft',{'draft':'my draft'},protected)
    run('typing while loading',{},typed)
    run('edited AI draft not overwritten',{},after_edit)
    run('wrong reply route',{'badRoute':True},empty)
    run('conflicting preview identity',{'badPreview':True},empty)
    run('multiple new editors',{'secondEditor':True},empty)
    run('attachment protected',{'attachment':True},empty)
    run('no native focus fallback',{'noFocus':True},rejected)
    run('contenteditable paste refused',{'kind':'old','acceptPaste':False},rejected)
    run('transparent mirror verified',{'mirror':'good'},filled)
    run('transparent mirror mismatch',{'mirror':'bad'},rejected)
    run('controlled editor reset',{'reset':True},rejected)
    run('late result after route change',{},changed)
    run('close during generation',{},close)
    run('native rerender remount once',{},remount)
    run('retry replaces exact untouched mock draft',{},retry)
    run('attachment arrives while generating',{},late_attachment)
    run('editor replaced while generating',{},replaced)
    run('route changes without DOM mutation',{},route_only)
    run('native send stays disabled',{'sendDisabled':True},send_unready)
    run('native send aria disabled',{'ariaDisabled':True},send_unready)
    run('native send missing',{'noSend':True},send_unready)
    run('native send ambiguous',{'duplicateSend':True},send_unready)
    run('native send enabled after controlled delay',{'sendDelay':150},filled)
    run('manual fallback retains selected candidate',{'kind':'old','acceptPaste':False},manual_copy)
    run('clipboard refused exposes selectable draft',{},failed_clipboard)
    browser.close()
print(f"{sum(r['status']=='PASS' for r in results)}/{len(results)} pass")
(ROOT/'tests/results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
raise SystemExit(any(r['status']!='PASS' for r in results))
