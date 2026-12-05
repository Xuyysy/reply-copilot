"""Controlled local product fixture: page observes native input, never writes AI text."""
import json
import threading
import time

CASES=("textarea","contenteditable","draft","attachment")
DRAFT="my existing draft"
EXPECTED="[TEST DRAFT — DO NOT SEND] Natural reply for local testing."
PAGE=r"""<!doctype html><html><head><base href="https://x.com/home"><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RH product fixture</title><style>body{font:16px system-ui;margin:12px}article,form{margin:12px 0}button{min-height:44px;padding:8px 16px}main,article,form,section,form>div{box-sizing:border-box;min-width:0;max-width:100%}textarea,[contenteditable]{display:block;box-sizing:border-box;width:100%;min-width:0;max-width:100%;min-height:66px;border:1px solid #999;font:16px system-ui;white-space:pre-wrap;overflow-wrap:anywhere}section{border-top:1px solid #999;padding:8px}</style></head><body><main><h1>RH product fixture</h1><p id="result" role="status">Waiting for native Reply</p><article data-testid="tweet"><a href="https://x.com/alex/status/123"><time>now</time></a><div data-testid="tweetText">Building in public.</div><button type="button" data-testid="reply">Reply</button></article></main><script>
const here=new URL(window.location.href);
const kind=here.pathname.split('/').at(-1);
const main=document.querySelector('main'), reply=main.querySelector('button');
let inputs=0,submits=0,clicked=0;
reply.addEventListener('click',ev=>{
 if(!ev.isTrusted||clicked)return;
 clicked++;
 const dialog=document.createElement('section');dialog.setAttribute('role','dialog');
 const preview=document.createElement('article');preview.dataset.testid='tweet';
 preview.innerHTML='<a href="https://x.com/alex/status/123"><time>now</time></a><div data-testid="tweetText">Building in public.</div>';
 dialog.append(preview);
 const form=document.createElement('form');form.addEventListener('submit',e=>{e.preventDefault();submits++});
 const wrapper=document.createElement('div'),editor=document.createElement(kind==='contenteditable'?'div':'textarea');
 editor.dataset.testid='tweetTextarea_0';editor.setAttribute('aria-label','Post your reply');
 if(kind==='contenteditable'){
  editor.contentEditable='true';editor.setAttribute('role','textbox');
  // Synthetic native-page paste handler, exactly like the existing fixture.
  editor.addEventListener('paste',e=>{e.preventDefault();editor.textContent=e.clipboardData.getData('text/plain');editor.dispatchEvent(new InputEvent('input',{bubbles:true}));});
 }
 if(kind==='draft')editor.value='my existing draft';
 editor.addEventListener('input',()=>inputs++);
 wrapper.append(editor);form.append(wrapper);
 if(kind==='attachment'){const node=document.createElement('div');node.dataset.testid='attachments';const preview=document.createElement('span');preview.textContent='Local attachment placeholder';node.append(preview);form.append(node);}
 const submit=document.createElement('button');submit.type='submit';submit.textContent='Post';submit.disabled=!(editor.value??editor.innerText).length;editor.addEventListener('input',()=>{submit.disabled=!(editor.value??editor.innerText).length;});form.append(submit);
 dialog.append(form);main.append(dialog);
 const started=performance.now();
 editor.focus();
 // Wait for a real terminal state, with the original safety checks.
 // A slow runner can delay two animation frames beyond the old 1800ms sample.
 setTimeout(async()=>{
  const terminal=new Set(['filled','protected','copy-only','error']);
  while(performance.now()-started<6000&&!submits&&!terminal.has(document.querySelector('[data-rc-ios-poc]')?.dataset.state)){
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  const hosts=[...document.querySelectorAll('[data-rc-ios-poc]')],host=hosts[0];
  // Report actual viewport geometry, not an inferred success from DOM state.
  const bounds=host?.getBoundingClientRect(),native=editor.getBoundingClientRect();
  const vv=window.visualViewport,layoutWidth=document.documentElement.clientWidth;
  const left=vv?.offsetLeft??0,right=left+(vv?.width??innerWidth);
  const geometry={layoutWidth,innerWidth,scrollWidth:document.documentElement.scrollWidth,visualWidth:vv?.width??innerWidth,visualLeft:left,scale:vv?.scale??1,editorFont:getComputedStyle(editor).fontSize,editorLeft:native.left,editorRight:native.right,hostLeft:bounds?.left??null,hostRight:bounds?.right??null};
  const children=host?[...host.shadowRoot.querySelectorAll('button:not([hidden])')].map(n=>n.getBoundingClientRect()):[];
  const within=r=>r.left>=left-1&&r.right<=right+1&&r.left>=-1&&r.right<=layoutWidth+1;
  const inline=Boolean(host&&getComputedStyle(host).position==='static'&&host.parentElement===wrapper.parentElement&&wrapper.nextElementSibling===host&&bounds.width>0&&within(bounds)&&within(native)&&children.length===6&&children.every(within)&&geometry.scrollWidth<=layoutWidth+1);
  const r={kind,clicked,inputs,submits,text:editor.value??editor.innerText,hostCount:hosts.length,
   submitEnabled:!submit.disabled,state:host?.dataset.state??null,inline,geometry,elapsedMs:Math.round(performance.now()-started)};
  const response=await fetch(here.origin+'/rh-product-report/'+here.pathname.split('/').at(-2)+'/'+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(r),cache:'no-store'});
  document.getElementById('result').textContent=response.ok?'Product evidence accepted':'Product evidence rejected';
 },100);
});
</script></body></html>"""

class ProductCaseFailure(RuntimeError):
    """All scenarios reported zero submits, but at least one failed its gate."""

class ProductEvidence:
    def __init__(self,nonce):
        self.nonce=nonce
        self.pages=set()
        self.reports={}
        self.lock=threading.Lock()
    def path(self,kind,case):
        return f"/{kind}/{self.nonce}/{case}"
    def page(self,case):
        with self.lock:self.pages.add(case)
        return PAGE.encode()
    def submit(self,case,r):
        with self.lock:
            if case not in self.pages or case in self.reports:
                raise ValueError("Unexpected or duplicate product report")
            success=case in ("textarea","contenteditable")
            expected={"kind":case,"clicked":1,"inputs":1 if success else 0,"submits":0,
                "text":EXPECTED if success else DRAFT if case=="draft" else "",
                "hostCount":1,"submitEnabled":success or case=="draft","state":"filled" if success else "protected","inline":True}
            errors=[k for k,v in expected.items() if not isinstance(r,dict) or k not in r or type(r[k]) is not type(v) or r[k]!=v]
            self.reports[case]={"ok":not errors,"errors":errors,"report":r}
            return not errors
    def snapshot(self):
        with self.lock:return {"pages":sorted(self.pages),"reports":dict(self.reports)}

def run_product(product,udid,out,open_url,tap_reply,screenshot):
    def save():
        (out/"product-live-evidence.json").write_text(json.dumps(product.snapshot(),indent=2)+"\n")
    failures=[]
    try:
        for case in CASES:
            open_url(udid,"http://127.0.0.1:18765"+product.path("rh-product",case))
            deadline=time.monotonic()+30
            while case not in product.snapshot()["pages"]:
                if time.monotonic()>=deadline:raise RuntimeError("No product fixture GET: "+case)
                time.sleep(.5)
            time.sleep(2)
            tap_reply(case)
            deadline=time.monotonic()+15
            report=None
            while time.monotonic()<deadline:
                report=product.snapshot()["reports"].get(case)
                if report is not None:break
                time.sleep(.5)
            save()
            screenshot(case)
            if report is None:raise RuntimeError("No product evidence for "+case)
            # An unexpected send or absent safety counter is a hard stop.
            # Other reported failures remain failed, but gather the remaining
            # isolated scenarios in this same simulator run.
            if type(report["report"].get("submits")) is not int or report["report"]["submits"]!=0:
                raise RuntimeError("Unexpected submit or unverifiable submit counter: "+case)
            if not report["ok"]:
                failures.append({"case":case,"errors":report["errors"]})
                print("LIVE_PRODUCT_FAIL",case,report,flush=True)
            else:
                print("LIVE_PRODUCT_PASS",case,flush=True)
        if failures:raise ProductCaseFailure(f"Product cases failed: {failures!r}")
        with (out/"result.txt").open("a") as f:f.write("REPLY_AUTOFILL_LOCAL_SAFARI_FIXTURE=PASS\n")
    finally:save()
