"""Local-only two-navigation evidence gate. No page injection or real X/API traffic."""
import argparse
import hashlib
import json
import pathlib
import re
import secrets
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from product_fixture import ProductEvidence, CASES, run_product, ProductCaseFailure

PAGE = r"""<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reply Helper GM probe</title></head><body><h1>Isolated GM probe</h1><p id="status">Waiting for Userscripts</p><script>
(async()=>{
  const [nonce, phaseText]=location.pathname.split('/').slice(2);
  const phase=Number(phaseText);
  const isolated=()=>typeof window.GM==='undefined' && typeof window.GM_info==='undefined' && typeof window.GM_xmlhttpRequest==='undefined';
  const isolationBefore=isolated();
  let corsDenied=false;
  try { await fetch('http://127.0.0.1:18766/cors-control/'+nonce+'/'+phase,{mode:'cors',cache:'no-store',signal:AbortSignal.timeout(5000)}); } catch (_) {corsDenied=true;}
  const deadline=Date.now()+25000;
  let report=null;
  while (Date.now()<deadline) {
    const value=document.documentElement.getAttribute('data-rh-probe-result');
    if(value!==null) {try {report=JSON.parse(value);} catch (_) {} break;}
    await new Promise(r=>setTimeout(r,200));
  }
  const res=await fetch('/report/'+nonce+'/'+phase,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({probe:report,isolation:isolationBefore && isolated(),corsDenied}),cache:'no-store'});
  document.getElementById('status').textContent=res.ok?'Evidence accepted':'Evidence rejected';
})().catch(e=>document.getElementById('status').textContent='Fixture error: '+e);
</script></body></html>"""

TRANSPORT_PAGE=r"""<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>Local GM transport observation</title></head><body><h1>Local transport observation</h1><script>
(async()=>{
 const path=location.pathname.replace(/page$/,'');
 const seeded=await fetch(path+'cookie-check',{cache:'no-store',credentials:'same-origin'});
 const cookieSeeded=seeded.ok;
 const deadline=Date.now()+36000;
 let marker=null;
 while(Date.now()<deadline){
  const value=document.documentElement.getAttribute('data-rh-transport-result');
  if(value!==null){try{marker=JSON.parse(value);}catch(_){}break;}
  await new Promise(r=>setTimeout(r,150));
 }
 const res=await fetch(path+'report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cookieSeeded,marker}),cache:'no-store'});
 document.body.append(res.ok?'Transport observed':'Transport evidence rejected');
})().catch(()=>document.body.append('Transport fixture error'));
</script></body></html>"""

PARSER_DELAY_SECONDS=2.0

def request_context(headers):
    # Passive classification only. Never retain raw Origin/Referer, Cookie,
    # Authorization, or any header values that may identify a real user.
    origin=headers.get("Origin")
    if origin is None:kind="absent"
    elif origin=="null":kind="opaque"
    elif origin=="http://127.0.0.1:18765":kind="fixture-page"
    elif origin=="http://127.0.0.1:18766":kind="fixture-challenge"
    elif origin.startswith(("safari-web-extension://","safari-extension://")):kind="safari-extension"
    else:kind="other"
    return {"origin_kind":kind,"cookie_present":bool(headers.get("Cookie")),
            "authorization_present":bool(headers.get("Authorization")),
            "referer_present":bool(headers.get("Referer"))}

class Evidence:
    def __init__(self,install_scripts=None,controlled_loading=False):
        self.nonce=secrets.token_hex(16)
        self.install_scripts=dict(install_scripts or {})
        self.install_reads={}
        self.controlled_loading=controlled_loading
        self.parser_resources={}
        self.request_contexts={}
        self.transport={"page":False,"cookie_seeded":False,"requests":{},"report":None,"fetch_landing_hits":0}
        self.product=ProductEvidence(self.nonce)
        self.challenges={i:secrets.token_hex(16) for i in (1,2)}
        self.bootstrap_seen=threading.Event()
        self.pages=set()
        self.issued=set()
        self.control=set()
        self.reports={}
        self.lock=threading.Lock()
    def path(self,kind,phase):
        return f"/{kind}/{self.nonce}/{phase}"
    def snapshot(self):
        with self.lock:
            return {"nonce":self.nonce,"pages":sorted(self.pages),"issued":sorted(self.issued),
                    "cors_control_phases":sorted(self.control),"reports":dict(self.reports),
                    "install_reads":dict(self.install_reads),"controlled_loading":self.controlled_loading,
                    "parser_resources":dict(self.parser_resources),"request_contexts":dict(self.request_contexts),"transport":json.loads(json.dumps(self.transport))}
    def transport_cookie(self,headers):
        # Only check the exact synthetic, short-lived cookie. Never log values.
        return ("rh_ci_transport="+self.nonce) in (headers.get("Cookie") or "").split("; ") 
    def transport_request(self,kind,headers,body):
        with self.lock:
            if not self.controlled_loading or not self.transport["page"] or kind in self.transport["requests"]:return False
            if kind=="landing" and "redirect" not in self.transport["requests"]:return False
            record=request_context(headers)
            record["seed_cookie_present"]=self.transport_cookie(headers)
            record["fixture_bearer_present"]=headers.get("Authorization")=="Bearer rh-fixture-"+self.nonce
            record["body_valid"]=body=={"kind":"local-transport","nonce":self.nonce}
            self.transport["requests"][kind]=record
            return record["body_valid"]
    def submit_transport(self,body):
        with self.lock:
            if not self.controlled_loading or not self.transport["page"] or self.transport["report"] is not None:raise ValueError("unexpected transport report")
            marker=body.get("marker") if isinstance(body,dict) else None
            native=marker.get("nativeFetch") if isinstance(marker,dict) else None
            if isinstance(marker,dict):marker={k:v for k,v in marker.items() if k!="nativeFetch"}
            valid=isinstance(marker,dict) and set(marker)=={"direct","redirect"} and all(
                isinstance(x,dict) and set(x)=={"status","exactResponseUrl","exactBody"} and
                type(x["status"]) is int and 0<=x["status"]<=599 and type(x["exactResponseUrl"]) is bool and type(x["exactBody"]) is bool
                for x in marker.values())
            direct=self.transport["requests"].get("direct",{})
            redirect=self.transport["requests"].get("redirect",{})
            # This is an observation, not a declaration of security. Both
            # initial POSTs need actual synthetic body/auth, but landing may
            # be blocked; its cookie/auth presence is recorded, never assumed.
            ok=bool(valid and body.get("cookieSeeded") is True and self.transport["cookie_seeded"]
                    and direct.get("body_valid") and direct.get("fixture_bearer_present")
                    and redirect.get("body_valid") and redirect.get("fixture_bearer_present")
                    and marker["direct"]=={"status":200,"exactResponseUrl":True,"exactBody":True})
            if valid and marker["redirect"]["exactBody"]:
                ok=ok and marker["redirect"]=={"status":200,"exactResponseUrl":True,"exactBody":True} and self.transport["requests"].get("landing",{}).get("body_valid") is True
            # No claim from client error alone: require positive direct POST,
            # actual redirect source POST, and zero destination hits.
            good={"status":200,"exactResponseUrl":True,"exactBody":True}
            blocked={"status":0,"exactResponseUrl":False,"exactBody":False}
            records=self.transport["requests"]
            native_verified=bool(self.transport["cookie_seeded"] and isinstance(native,dict) and set(native)=={"direct","redirect"}
                and native["direct"]==good and native["redirect"]==blocked and self.transport["fetch_landing_hits"]==0
                and all(records.get(k,{}).get("body_valid") is True
                    and records[k].get("fixture_bearer_present") is True
                    and records[k].get("origin_kind")=="fixture-page"
                    and not records[k].get("cookie_present") and not records[k].get("referer_present")
                    for k in ("fetch-direct","fetch-redirect")))
            self.transport["report"]={"observed":bool(ok),"marker":marker if valid else None,"cookie_control":body.get("cookieSeeded") is True if isinstance(body,dict) else False,
                "native_fetch_verified":native_verified,
                "native_fetch_report":native if isinstance(native,dict) and set(native)=={"direct","redirect"} and all(
                    isinstance(v,dict) and set(v)=={"status","exactResponseUrl","exactBody"} and
                    type(v["status"]) is int and 0<=v["status"]<=599 and type(v["exactResponseUrl"]) is bool and type(v["exactBody"]) is bool
                    for v in native.values()) else None}
            return bool(ok)
    def probe_page(self,phase):
        with self.lock:self.pages.add(phase)
        if not self.controlled_loading:return PAGE.encode()
        # Separate, deliberately parser-blocked navigation. The resource
        # contains no code to alter readyState, GM, the marker or the report.
        tag='<script src="'+self.path("rh-parser-resource",phase)+'"></script>'
        return PAGE.replace("</head>",tag+"</head>",1).encode()
    def begin_parser_resource(self,phase):
        with self.lock:
            if not self.controlled_loading or phase not in self.pages or phase in self.parser_resources:return False
            self.parser_resources[phase]={"completed":False}
            return True
    def finish_parser_resource(self,phase,elapsed):
        with self.lock:
            self.parser_resources[phase]={"completed":True,"elapsed_ms":round(elapsed*1000)}
    def read_install(self,key):
        with self.lock:
            if key not in self.install_scripts:return None
            self.install_reads[key]=self.install_reads.get(key,0)+1
            return self.install_scripts[key]
    def submit(self,phase,body):
        # The report must come from the controlled page and contain a challenge
        # available only from the separate origin. This is not remote attestation.
        with self.lock:
            if phase in self.reports: raise ValueError("duplicate report")
            if phase not in self.pages: raise ValueError("page never requested")
            p=body.get("probe") if isinstance(body,dict) else None
            errors=[]
            if not isinstance(p,dict):
                errors.append("missing userscript marker")
            else:
                expected={"nonce":self.nonce,"phase":phase,"prior":phase-1,"stored":phase,
                          "http":200,"challenge":self.challenges[phase],"error":None}
                for key,value in expected.items():
                    if key not in p or type(p[key]) is not type(value) or p[key]!=value:
                        errors.append("mismatch: "+key)
                if p.get("readyState") not in ("loading","interactive","complete"):
                    errors.append("invalid readyState")
            if not isinstance(body,dict) or body.get("isolation") is not True:
                errors.append("GM visible in page world or isolation missing")
            if not isinstance(body,dict) or body.get("corsDenied") is not True or phase not in self.control:
                errors.append("cross-origin control missing or unexpectedly accessible")
            if phase not in self.issued: errors.append("challenge not requested")
            if phase==2 and not self.reports.get(1,{}).get("ok"):
                errors.append("first phase not accepted")
            self.reports[phase]={"ok":not errors,"errors":errors,"report":body}
            return not errors

def handler(evidence,challenge_only):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,fmt,*args):
            print(("challenge" if challenge_only else "fixture"),fmt%args,flush=True)
        def send_bytes(self,status,body,kind="text/plain",extra=None):
            self.send_response(status)
            self.send_header("Content-Type",kind)
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            # Deliberately no Access-Control-Allow-Origin.
            for key,value in (extra or {}).items():self.send_header(key,value)
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        def fetch_landing(self):
            if not challenge_only and evidence.controlled_loading and self.path==evidence.path("rh-transport","fetch-landing"):
                with evidence.lock:evidence.transport["fetch_landing_hits"]+=1
                self.send_bytes(409,b"unexpected redirect destination")
                return True
            return False
        def fixture_fetch_cors(self):
            if (challenge_only and evidence.controlled_loading and evidence.transport["page"]
                    and self.path in [evidence.path("rh-transport",k) for k in ("fetch-direct","fetch-redirect")]
                    and self.headers.get("Origin")=="http://127.0.0.1:18765"):
                return {"Access-Control-Allow-Origin":"http://127.0.0.1:18765","Vary":"Origin"}
            return None
        def do_OPTIONS(self):
            if self.fetch_landing():return
            cors=self.fixture_fetch_cors()
            if not cors or self.headers.get("Access-Control-Request-Method")!="POST":return self.send_bytes(403,b"not permitted")
            headers={h.strip().lower() for h in self.headers.get("Access-Control-Request-Headers","").split(",")}
            if not headers or not headers<={"authorization","content-type"}:return self.send_bytes(403,b"not permitted")
            return self.send_bytes(204,b"",extra={**cors,"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"Authorization, Content-Type"})
        def do_GET(self):
            if self.fetch_landing():return
            if not challenge_only and evidence.controlled_loading:
                if self.path==evidence.path("rh-transport","page"):
                    with evidence.lock:evidence.transport["page"]=True
                    cookie="rh_ci_transport="+evidence.nonce+"; Path=/rh-transport/"+evidence.nonce+"/; Max-Age=60; HttpOnly; SameSite=Lax"
                    return self.send_bytes(200,TRANSPORT_PAGE.encode(),"text/html; charset=utf-8",{"Set-Cookie":cookie})
                if self.path==evidence.path("rh-transport","cookie-check"):
                    with evidence.lock:
                        seeded=evidence.transport["page"] and evidence.transport_cookie(self.headers)
                        evidence.transport["cookie_seeded"]=bool(seeded)
                    return self.send_bytes(200 if seeded else 409,b"cookie control")
            if not challenge_only:
                for key in ("probe","product"):
                    if self.path==evidence.path("rh-install",key+".user.js"):
                        content=evidence.read_install(key)
                        if content is not None:return self.send_bytes(200,content,"text/plain; charset=utf-8")
                        return self.send_bytes(404,b"not found")
            if not challenge_only:
                for case in CASES:
                    if self.path==evidence.product.path("rh-product",case):
                        return self.send_bytes(200,evidence.product.page(case),"text/html; charset=utf-8")
            if not challenge_only and self.path=="/":
                evidence.bootstrap_seen.set()
                return self.send_bytes(200,b"<title>Reply Helper local fixture</title><h1>Local fixture ready</h1>","text/html")
            for phase in (1,2):
                if challenge_only and self.path==evidence.path("cors-control",phase):
                    if self.headers.get("Origin")!="http://127.0.0.1:18765":
                        return self.send_bytes(403,b"invalid origin")
                    with evidence.lock:
                        if phase not in evidence.pages:
                            return self.send_bytes(409,b"page not requested")
                        evidence.control.add(phase)
                        evidence.request_contexts["cors-"+str(phase)]=request_context(self.headers)
                    return self.send_bytes(200,b"cors control")
                if challenge_only and self.path==evidence.path("challenge",phase):
                    with evidence.lock:
                        if phase not in evidence.pages:
                            return self.send_bytes(409,b"page not requested")
                        evidence.issued.add(phase)
                        evidence.request_contexts["gm-"+str(phase)]=request_context(self.headers)
                    return self.send_bytes(200,evidence.challenges[phase].encode())
                if not challenge_only and self.path==evidence.path("rh-parser-resource",phase):
                    if not evidence.begin_parser_resource(phase):return self.send_bytes(404,b"not found")
                    started=time.monotonic()
                    time.sleep(PARSER_DELAY_SECONDS)
                    evidence.finish_parser_resource(phase,time.monotonic()-started)
                    return self.send_bytes(200,b"/* inert local parser-blocking resource */","application/javascript")
                if not challenge_only and self.path==evidence.path("rh-probe",phase):
                    return self.send_bytes(200,evidence.probe_page(phase),"text/html; charset=utf-8")
            self.send_bytes(404,b"not found")
        def do_POST(self):
            if self.fetch_landing():return
            if challenge_only and evidence.controlled_loading:
                for kind in ("fetch-direct","fetch-redirect"):
                    if self.path!=evidence.path("rh-transport",kind):continue
                    cors=self.fixture_fetch_cors()
                    if not cors:return self.send_bytes(403,b"not permitted")
                    try:
                        size=int(self.headers.get("Content-Length","0"))
                        if not 0<size<=2048:raise ValueError("invalid size")
                        body=json.loads(self.rfile.read(size))
                        if not evidence.transport_request(kind,self.headers,body):return self.send_bytes(422,b"invalid local request",extra=cors)
                        if kind=="fetch-redirect":
                            return self.send_bytes(307,b"",extra={**cors,"Location":"http://127.0.0.1:18765"+evidence.path("rh-transport","fetch-landing")})
                        return self.send_bytes(200,b"local transport fetch-direct",extra=cors)
                    except (ValueError,TypeError):return self.send_bytes(400,b"invalid transport request",extra=cors)
            if evidence.controlled_loading:
                for kind in (("direct","redirect") if challenge_only else ("landing","report")):
                    if self.path!=evidence.path("rh-transport",kind):continue
                    try:
                        size=int(self.headers.get("Content-Length","0"))
                        if not 0<size<=2048:raise ValueError("invalid size")
                        body=json.loads(self.rfile.read(size))
                        if kind=="report":
                            if self.headers.get("Origin")!="http://127.0.0.1:18765":return self.send_bytes(403,b"not permitted")
                            ok=evidence.submit_transport(body)
                            return self.send_bytes(200 if ok else 422,b"observed" if ok else b"not observed")
                        if not evidence.transport_request(kind,self.headers,body):return self.send_bytes(422,b"invalid local request")
                        if kind=="redirect":
                            # Only a synthetic token; fixed local target. 307
                            # retains method/body if the client follows it.
                            return self.send_bytes(307,b"",extra={"Location":"http://127.0.0.1:18765"+evidence.path("rh-transport","landing")})
                        return self.send_bytes(200,("local transport "+kind).encode())
                    except (ValueError,TypeError):return self.send_bytes(400,b"invalid transport request")
            if challenge_only or self.headers.get("Origin")!="http://127.0.0.1:18765":
                return self.send_bytes(403,b"not permitted")
            for case in CASES:
                if self.path==evidence.product.path("rh-product-report",case):
                    try:
                        size=int(self.headers.get("Content-Length","0"))
                        if not 0<size<=8192:raise ValueError("invalid size")
                        ok=evidence.product.submit(case,json.loads(self.rfile.read(size)))
                    except (ValueError,TypeError):
                        return self.send_bytes(400,b"invalid product report")
                    return self.send_bytes(200 if ok else 422,b"accepted" if ok else b"rejected")
            for phase in (1,2):
                if self.path==evidence.path("report",phase):
                    try:
                        size=int(self.headers.get("Content-Length","0"))
                        if not 0<size<=8192: raise ValueError("invalid size")
                        body=json.loads(self.rfile.read(size))
                        ok=evidence.submit(phase,body)
                    except (ValueError,TypeError):
                        return self.send_bytes(400,b"invalid report")
                    return self.send_bytes(200 if ok else 422,b"accepted" if ok else b"rejected")
            self.send_bytes(404,b"not found")
    return Handler

def open_url(udid,url):
    for attempt in range(3):
        try:
            subprocess.run(["xcrun","simctl","openurl",udid,url],check=True,timeout=90)
            return
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
            if attempt==2: raise
            subprocess.run(["xcrun","simctl","bootstatus",udid],check=True,timeout=180)
            time.sleep(5)

def missing_marker_recoverable(phase,report):
    # No retry for actual storage, isolation, challenge mismatch or phase 2.
    return (phase==1 and isinstance(report,dict) and report.get("ok") is False
            and set(report.get("errors",[]))=={"missing userscript marker","challenge not requested"}
            and isinstance(report.get("report"),dict) and report["report"].get("probe") is None)

# Exact, case-sensitive metadata keys. In particular, @namespace is NOT @name.
INSTALL_SPECS={
    "probe":{"name":["Reply Helper isolated simulator GM probe"],
             "namespace":["reply-helper-ci"],"version":["0.1.0"],
             "match":["http://127.0.0.1/*"],"run-at":["document-start"],
             "inject-into":["content"],"grant":["GM.getValue","GM.setValue","GM.xmlHttpRequest"]},
    "product":{"name":["Reply Helper LOCAL Safari fixture ONLY"],
               "namespace":["reply-helper-ci-local-product"],"version":["0.0.1"],
               "match":["http://127.0.0.1/*"],"run-at":["document-idle"],
               "inject-into":["content"],"grant":["GM.setClipboard"],"noframes":[""]}
}

def validate_install_metadata(key,data):
    text=data.decode("utf-8")
    if text.count("// ==UserScript==")!=1 or text.count("// ==/UserScript==")!=1:
        raise RuntimeError("Expected one local metadata block: "+key)
    header,body=text.split("// ==/UserScript==",1)
    lines=header.splitlines()
    if not lines or lines[0]!="// ==UserScript==" or not body.strip():
        raise RuntimeError("Invalid local metadata block: "+key)
    fields={}
    for line in lines[1:]:
        m=re.fullmatch(r"//[ \t]+@([\w-]+)(?:[ \t]+(.*?))?[ \t]*",line)
        if not m:raise RuntimeError("Unexpected local metadata line: "+key)
        fields.setdefault(m.group(1),[]).append((m.group(2) or "").strip())
    expected=INSTALL_SPECS[key]
    if fields!=expected:
        differing=sorted(k for k in set(fields)|set(expected) if fields.get(k)!=expected.get(k))
        raise RuntimeError("Unexpected local install script metadata: "+key+" keys="+",".join(differing))
    return fields

def load_install_scripts(out):
    # Serve only exact CI inputs, never arbitrary paths or remote code.
    sources={"probe":pathlib.Path(__file__).with_name("injection-probe.user.js"),
             "product":out/"local-product-fixture.user.js"}
    scripts={}
    for key,path in sources.items():
        data=path.read_bytes()
        validate_install_metadata(key,data)
        scripts[key]=data
    digests={k:hashlib.sha256(v).hexdigest() for k,v in scripts.items()}
    (out/"served-install-sha256.json").write_text(json.dumps(digests,indent=2)+"\n")
    print("LOCAL_INSTALL_INPUTS=PASS "+json.dumps(digests,sort_keys=True),flush=True)
    return scripts

def loading_verified(snapshot):
    reports=snapshot["reports"]
    if not all(reports.get(i,{}).get("ok") is True and
               reports[i]["report"]["probe"]["readyState"]=="loading" for i in (1,2)):
        return False
    if not snapshot["controlled_loading"]:return True
    resources=snapshot["parser_resources"]
    return all(resources.get(i,{}).get("completed") is True and
               resources[i].get("elapsed_ms",0)>=PARSER_DELAY_SECONDS*1000 for i in (1,2))

def mvp_local_gate(fast,controlled):
    # User approved 2026-12-06: timing is an observation, not a requirement
    # for a document-idle inline product. Never relabel timing.
    return bool(fast["product_ok"] and controlled["transport_observed"] and controlled["native_fetch_verified"])

def run_gate(udid,out,before_probe=None,after_probe=None,on_probe_failure=None):
    out.mkdir(parents=True,exist_ok=True)
    install_scripts=load_install_scripts(out) if before_probe or on_probe_failure else {}
    for attempt in range(1,4):
        attempt_out=out/f"gm-attempt-{attempt}"
        attempt_out.mkdir(exist_ok=False)
        success=run_attempt(udid,out,attempt_out,before_probe if attempt==1 else None,
                            after_probe,on_probe_failure if attempt<3 else None,
                            bootstrap=(attempt==1),install_scripts=install_scripts)
        if success:
            # Retain both timing experiments and their exact outcomes.
            # Require actual editor safety and verified native transport.
            control_out=out/"gm-controlled-loading"
            control_out.mkdir(exist_ok=False)
            controlled=run_attempt(udid,out,control_out,bootstrap=False,
                                   install_scripts=install_scripts,controlled_loading=True)
            with (out/"result.txt").open("a") as file:
                file.write("DOCUMENT_START_CONTROLLED_LOADING="+("PASS" if controlled["timing"] else "NOT_VERIFIED")+"\n")
            ok=mvp_local_gate(success,controlled)
            with (out/"result.txt").open("a") as file:
                file.write("MVP_LOCAL_EDITOR_TRANSPORT="+("PASS" if ok else "NOT_VERIFIED")+"\n")
            if not ok:
                raise RuntimeError("MVP local gates: product="+str(success["product_ok"])+", GM transport observed="+str(controlled["transport_observed"])+", native fetch="+str(controlled["native_fetch_verified"]))
            return
    raise RuntimeError("Exhausted local permission/popup recovery attempts")

def run_attempt(udid,out,attempt_out,before_probe=None,after_probe=None,on_probe_failure=None,bootstrap=True,install_scripts=None,controlled_loading=False):
    evidence=Evidence(install_scripts,controlled_loading=controlled_loading)
    fixture=ThreadingHTTPServer(("127.0.0.1",18765),handler(evidence,False))
    challenge=None
    servers=[]
    def save():
        (attempt_out/"gm-evidence.json").write_text(json.dumps(evidence.snapshot(),indent=2)+"\n")
    try:
        challenge=ThreadingHTTPServer(("127.0.0.1",18766),handler(evidence,True))
        for server in (fixture,challenge):
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            servers.append((server,thread))
        if bootstrap:
            open_url(udid,"http://127.0.0.1:18765/")
            if not evidence.bootstrap_seen.wait(30):
                raise RuntimeError("No actual loopback bootstrap HTTP request observed")
            time.sleep(3)
            if before_probe is not None:before_probe(evidence,udid,open_url)
        for phase in (1,2):
            open_url(udid,"http://127.0.0.1:18765"+evidence.path("rh-probe",phase))
            deadline=time.monotonic()+45
            report=None
            while time.monotonic()<deadline:
                report=evidence.snapshot()["reports"].get(phase)
                if report is not None: break
                time.sleep(1)
            save()
            subprocess.run(["xcrun","simctl","io",udid,"screenshot",str(attempt_out/f"gm-phase-{phase}.png")],check=False,timeout=45)
            if report is None or not report["ok"]:
                if on_probe_failure is not None and missing_marker_recoverable(phase,report):
                    if on_probe_failure(phase,report,evidence,udid,open_url) is True:
                        print("Actual permission/popup action; retain failure and retry with NEW nonce",flush=True)
                        return False
                raise RuntimeError(f"Live GM phase {phase} not verified: {report!r}; check site permission/popup and page evidence")
        snapshot=evidence.snapshot()
        timing=loading_verified(snapshot)
        states=[snapshot["reports"][i]["report"]["probe"]["readyState"] for i in (1,2)]
        print("GM_NAVIGATION_TIMING", "controlled" if controlled_loading else "fast", states, "verified", timing,flush=True)
        if not controlled_loading:
            with (out/"result.txt").open("a") as file:
                file.write("USERSCRIPTS_INJECTION=PASS\nGM_API=PASS\nPAGE_WORLD_ISOLATION=PASS\n"
                           +"DOCUMENT_START_LOADING="+("PASS" if timing else "NOT_VERIFIED")+"\n")
        # Keep functional product evidence distinct from timing.
        product_ok=True
        if after_probe is not None:
            try:after_probe(evidence.product,udid,out,open_url)
            except ProductCaseFailure as exc:
                product_ok=False
                print("Independent product failure retained:",exc,flush=True)
        observed=True
        native_verified=False
        if controlled_loading:
            open_url(udid,"http://127.0.0.1:18765"+evidence.path("rh-transport","page"))
            deadline=time.monotonic()+50
            while time.monotonic()<deadline and evidence.snapshot()["transport"]["report"] is None:time.sleep(.5)
            transport=evidence.snapshot()["transport"]
            observed=bool((transport["report"] or {}).get("observed"))
            native_verified=bool((transport["report"] or {}).get("native_fetch_verified"))
            print("LOCAL_GM_TRANSPORT_OBSERVATION",json.dumps(transport,sort_keys=True),flush=True)
            (out/"local-gm-transport-evidence.json").write_text(json.dumps(transport,indent=2)+"\n")
            with (out/"result.txt").open("a") as file:
                file.write("LOCAL_GM_TRANSPORT_OBSERVATION="+("OBSERVED" if observed else "NOT_VERIFIED")+"\n")
        return {"timing":timing,"product_ok":product_ok,"transport_observed":observed,"native_fetch_verified":native_verified}
    finally:
        save()
        for server,thread in servers:
            server.shutdown()
            thread.join(3)
        fixture.server_close()
        if challenge:challenge.server_close()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--udid")
    parser.add_argument("--out",required=True,type=pathlib.Path)
    parser.add_argument("--validate-install-inputs",action="store_true")
    args=parser.parse_args()
    if args.validate_install_inputs:
        load_install_scripts(args.out)
    else:
        if not args.udid:parser.error("--udid required for live simulator gate")
        run_gate(args.udid,args.out)
