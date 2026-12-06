import json
import pathlib
import threading
import unittest
from urllib.request import urlopen, Request
from urllib.error import HTTPError
from http.server import ThreadingHTTPServer
from fixture_server import Evidence, handler, missing_marker_recoverable, validate_install_metadata, INSTALL_SPECS, loading_verified, PARSER_DELAY_SECONDS, request_context, mvp_local_gate

class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.e=Evidence()
        self.e.pages.update((1,2))
        self.e.issued.update((1,2))
        self.e.control.update((1,2))
    def valid(self,phase):
        return {"probe":{"nonce":self.e.nonce,"phase":phase,"prior":phase-1,"stored":phase,
                         "http":200,"challenge":self.e.challenges[phase],"error":None,"readyState":"loading"},
                "isolation":True,"corsDenied":True}
    def test_two_phases(self):
        self.assertTrue(self.e.submit(1,self.valid(1)))
        self.assertTrue(self.e.submit(2,self.valid(2)))
    def test_phase_order(self): self.assertFalse(self.e.submit(2,self.valid(2)))
    def test_missing_marker(self): self.assertFalse(self.e.submit(1,{"probe":None,"isolation":True,"corsDenied":True}))
    def test_wrong_challenge(self):
        r=self.valid(1);r["probe"]["challenge"]="wrong";self.assertFalse(self.e.submit(1,r))
    def test_type_strict(self):
        r=self.valid(1);r["probe"]["stored"]=True;self.assertFalse(self.e.submit(1,r))
    def test_page_world_exposure(self):
        r=self.valid(1);r["isolation"]=False;self.assertFalse(self.e.submit(1,r))
    def test_no_challenge(self):
        self.e.issued.clear();self.assertFalse(self.e.submit(1,self.valid(1)))
    def test_control_must_be_phase_specific(self):
        self.assertTrue(self.e.submit(1,self.valid(1)))
        self.e.control={1}
        self.assertFalse(self.e.submit(2,self.valid(2)))
    def test_duplicate(self):
        self.assertTrue(self.e.submit(1,self.valid(1)))
        with self.assertRaises(ValueError): self.e.submit(1,self.valid(1))
    def test_http_no_cors_and_nonce(self):
        server=ThreadingHTTPServer(("127.0.0.1",0),handler(self.e,True))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            base=f"http://127.0.0.1:{server.server_port}"
            self.e.control.clear()
            control=base+self.e.path("cors-control",1)
            with self.assertRaises(HTTPError) as exc: urlopen(control,timeout=3)
            self.assertEqual(exc.exception.code,403)
            self.assertEqual(self.e.control,set())
            with urlopen(Request(control,headers={"Origin":"http://127.0.0.1:18765"}),timeout=3) as res:
                self.assertIsNone(res.headers.get("Access-Control-Allow-Origin"))
                self.assertEqual(res.read(),b"cors control")
            self.assertEqual(self.e.control,{1})
            with urlopen(base+self.e.path("challenge",1),timeout=3) as res:
                self.assertIsNone(res.headers.get("Access-Control-Allow-Origin"))
                self.assertEqual(res.read().decode(),self.e.challenges[1])
            with self.assertRaises(HTTPError) as exc: urlopen(base+"/challenge/wrong/1",timeout=3)
            self.assertEqual(exc.exception.code,404)
        finally:
            server.shutdown();server.server_close();thread.join(3)
    def test_recover_only_missing_marker(self):
        report={"ok":False,"errors":["missing userscript marker","challenge not requested"],"report":{"probe":None,"isolation":True,"corsDenied":True}}
        self.assertTrue(missing_marker_recoverable(1,report))
        self.assertFalse(missing_marker_recoverable(2,report))
        self.assertFalse(missing_marker_recoverable(1,None))
        report["errors"].append("GM visible in page world or isolation missing")
        self.assertFalse(missing_marker_recoverable(1,report))
    def test_wrong_challenge_not_recoverable(self):
        self.assertFalse(self.e.submit(1,dict(self.valid(1),probe=dict(self.valid(1)["probe"],challenge="wrong"))))
        self.assertFalse(missing_marker_recoverable(1,self.e.snapshot()["reports"][1]))
    def test_new_attempt_fresh_nonce_and_state(self):
        other=Evidence()
        self.assertNotEqual(other.nonce,self.e.nonce)
        self.assertEqual(other.snapshot()["reports"],{})
        self.assertEqual(other.snapshot()["pages"],[])
    def test_install_routes_exact_nonce_only(self):
        e=Evidence({"probe":b"test probe","product":b"test product"})
        server=ThreadingHTTPServer(("127.0.0.1",0),handler(e,False))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            base=f"http://127.0.0.1:{server.server_port}"
            for key,expected in e.install_scripts.items():
                with urlopen(base+e.path("rh-install",key+".user.js"),timeout=3) as res:
                    self.assertEqual(res.read(),expected)
                    self.assertEqual(res.headers.get_content_type(),"text/plain")
            with self.assertRaises(HTTPError) as exc:urlopen(base+"/rh-install/wrong/probe.user.js",timeout=3)
            self.assertEqual(exc.exception.code,404)
            with self.assertRaises(HTTPError) as exc:urlopen(base+e.path("rh-install","other.user.js"),timeout=3)
            self.assertEqual(exc.exception.code,404)
            self.assertEqual(e.snapshot()["install_reads"],{"probe":1,"product":1})
        finally:
            server.shutdown();server.server_close();thread.join(3)

    def test_fast_loading_gate_unchanged(self):
        for phase in (1,2):self.assertTrue(self.e.submit(phase,self.valid(phase)))
        self.assertTrue(loading_verified(self.e.snapshot()))
        self.e.reports[1]["report"]["probe"]["readyState"]="complete"
        self.assertFalse(loading_verified(self.e.snapshot()))
    def test_controlled_resource_required_for_timing(self):
        self.e.controlled_loading=True
        for phase in (1,2):self.assertTrue(self.e.submit(phase,self.valid(phase)))
        self.assertFalse(loading_verified(self.e.snapshot()))
        for phase in (1,2):
            self.assertTrue(self.e.begin_parser_resource(phase))
            self.e.finish_parser_resource(phase,PARSER_DELAY_SECONDS)
        self.assertTrue(loading_verified(self.e.snapshot()))
        self.e.parser_resources[2]["elapsed_ms"]=1
        self.assertFalse(loading_verified(self.e.snapshot()))
    def test_mvp_gate_requires_product_and_verified_safe_transport_not_timing(self):
        fast={"product_ok":True,"timing":False}
        controlled={"transport_observed":True,"native_fetch_verified":True,"timing":False}
        self.assertTrue(mvp_local_gate(fast,controlled))
        self.assertFalse(mvp_local_gate(dict(fast,product_ok=False),controlled))
        self.assertFalse(mvp_local_gate(fast,dict(controlled,native_fetch_verified=False)))
        self.assertFalse(mvp_local_gate(fast,dict(controlled,transport_observed=False)))
    def test_fast_page_does_not_have_delay(self):
        self.assertNotIn(b"rh-parser-resource",self.e.probe_page(1))
        self.assertFalse(self.e.begin_parser_resource(1))
    def test_controlled_http_resource_scope(self):
        e=Evidence(controlled_loading=True)
        server=ThreadingHTTPServer(("127.0.0.1",0),handler(e,False))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            base=f"http://127.0.0.1:{server.server_port}"
            with self.assertRaises(HTTPError) as exc:urlopen(base+e.path("rh-parser-resource",1),timeout=5)
            self.assertEqual(exc.exception.code,404)
            with urlopen(base+e.path("rh-probe",1),timeout=5) as res:
                self.assertIn(e.path("rh-parser-resource",1).encode(),res.read())
            with urlopen(base+e.path("rh-parser-resource",1),timeout=5) as res:
                self.assertEqual(res.read(),b"/* inert local parser-blocking resource */")
            self.assertGreaterEqual(e.snapshot()["parser_resources"][1]["elapsed_ms"],2000)
            for path in (e.path("rh-parser-resource",1),"/rh-parser-resource/wrong/1",e.path("rh-parser-resource",2)):
                with self.assertRaises(HTTPError) as exc:urlopen(base+path,timeout=5)
                self.assertEqual(exc.exception.code,404)
        finally:
            server.shutdown();server.server_close();thread.join(3)

    def test_request_context_redacts_all_values(self):
        observed=request_context({"Origin":"safari-web-extension://synthetic-id","Cookie":"synthetic=secret","Authorization":"Bearer synthetic","Referer":"https://example.invalid/private"})
        self.assertEqual(observed,{"origin_kind":"safari-extension","cookie_present":True,"authorization_present":True,"referer_present":True})
        self.assertNotIn("synthetic",json.dumps(observed))
    def test_request_context_origin_categories(self):
        for origin,kind in [(None,"absent"),("null","opaque"),("http://127.0.0.1:18765","fixture-page"),("http://127.0.0.1:18766","fixture-challenge"),("https://example.invalid","other")]:
            with self.subTest(origin=origin):
                self.assertEqual(request_context({} if origin is None else {"Origin":origin}),{"origin_kind":kind,"cookie_present":False,"authorization_present":False,"referer_present":False})
    def test_transport_cookie_exact_synthetic(self):
        e=Evidence(controlled_loading=True)
        self.assertTrue(e.transport_cookie({"Cookie":"other=1; rh_ci_transport="+e.nonce}))
        self.assertFalse(e.transport_cookie({"Cookie":"rh_ci_transport=wrong"}))
        self.assertFalse(e.transport_cookie({"Cookie":"other="+e.nonce}))
    def test_transport_requests_require_scoped_page_and_order(self):
        e=Evidence(controlled_loading=True)
        h={"Authorization":"Bearer rh-fixture-"+e.nonce}
        b={"kind":"local-transport","nonce":e.nonce}
        self.assertFalse(e.transport_request("direct",h,b))
        e.transport["page"]=True
        self.assertFalse(e.transport_request("landing",h,b))
        self.assertTrue(e.transport_request("direct",h,b))
        self.assertFalse(e.transport_request("direct",h,b))
        self.assertTrue(e.transport_request("redirect",h,b))
        self.assertTrue(e.transport_request("landing",{},b))
        self.assertFalse(e.snapshot()["transport"]["requests"]["landing"]["fixture_bearer_present"])
        self.assertNotIn("Bearer",json.dumps(e.snapshot()))
    def test_transport_observation_does_not_assume_redirect_success(self):
        e=Evidence(controlled_loading=True)
        e.transport["page"]=e.transport["cookie_seeded"]=True
        h={"Authorization":"Bearer rh-fixture-"+e.nonce}
        b={"kind":"local-transport","nonce":e.nonce}
        for kind in ("direct","redirect"):self.assertTrue(e.transport_request(kind,h,b))
        direct={"status":200,"exactResponseUrl":True,"exactBody":True}
        self.assertTrue(e.submit_transport({"cookieSeeded":True,"marker":{"direct":direct,"redirect":{"status":0,"exactResponseUrl":False,"exactBody":False}}}))
        self.assertNotIn("landing",e.snapshot()["transport"]["requests"])
    def test_transport_missing_cookie_rejected(self):
        e=Evidence(controlled_loading=True);e.transport["page"]=True
        marker={k:{"status":200,"exactResponseUrl":True,"exactBody":True} for k in ("direct","redirect")}
        self.assertFalse(e.submit_transport({"cookieSeeded":True,"marker":marker}))
    def test_transport_endpoint_cookie_and_fixed_redirect(self):
        e=Evidence(controlled_loading=True)
        page=ThreadingHTTPServer(("127.0.0.1",0),handler(e,False))
        challenge=ThreadingHTTPServer(("127.0.0.1",0),handler(e,True))
        threads=[threading.Thread(target=s.serve_forever,daemon=True) for s in (page,challenge)]
        for t in threads:t.start()
        try:
            origin=f"http://127.0.0.1:{page.server_port}"
            other=f"http://127.0.0.1:{challenge.server_port}"
            with urlopen(origin+e.path("rh-transport","page"),timeout=3) as res:
                self.assertIn("HttpOnly",res.headers["Set-Cookie"])
                self.assertIn(e.path("rh-transport",""),res.headers["Set-Cookie"])
            with urlopen(Request(origin+e.path("rh-transport","cookie-check"),headers={"Cookie":"rh_ci_transport="+e.nonce}),timeout=3) as res:self.assertEqual(res.status,200)
            data=json.dumps({"kind":"local-transport","nonce":e.nonce}).encode()
            headers={"Authorization":"Bearer rh-fixture-"+e.nonce,"Content-Type":"application/json"}
            with urlopen(Request(other+e.path("rh-transport","direct"),data=data,headers=headers),timeout=3) as res:self.assertEqual(res.read(),b"local transport direct")
            # No follow: inspect exact fixed local destination, never contact
            # the real simulator port from this synthetic test.
            import http.client
            conn=http.client.HTTPConnection("127.0.0.1",challenge.server_port,timeout=3)
            try:
                conn.request("POST",e.path("rh-transport","redirect"),body=data,headers=headers)
                res=conn.getresponse()
                self.assertEqual(res.status,307)
                self.assertEqual(res.getheader("Location"),"http://127.0.0.1:18765"+e.path("rh-transport","landing"))
                res.read()
            finally:conn.close()
        finally:
            for s in (page,challenge):s.shutdown();s.server_close()
            for t in threads:t.join(3)

    def test_native_fetch_requires_positive_sources_and_zero_landing(self):
        for outcome in ("valid","no-direct","landing","cookie"):
            with self.subTest(outcome=outcome):
                e=Evidence(controlled_loading=True);e.transport["page"]=e.transport["cookie_seeded"]=True
                h={"Origin":"http://127.0.0.1:18765","Authorization":"Bearer rh-fixture-"+e.nonce}
                b={"kind":"local-transport","nonce":e.nonce}
                for k in ("direct","redirect","fetch-direct","fetch-redirect"):
                    if outcome=="no-direct" and k=="fetch-direct":continue
                    headers=dict(h)
                    if outcome=="cookie" and k=="fetch-direct":headers["Cookie"]="rh_ci_transport="+e.nonce
                    self.assertTrue(e.transport_request(k,headers,b))
                if outcome=="landing":e.transport["fetch_landing_hits"]=1
                direct={"status":200,"exactResponseUrl":True,"exactBody":True}
                blocked={"status":0,"exactResponseUrl":False,"exactBody":False}
                self.assertTrue(e.submit_transport({"cookieSeeded":True,"marker":{"direct":direct,"redirect":blocked,"nativeFetch":{"direct":direct,"redirect":blocked}}}))
                self.assertEqual(e.snapshot()["transport"]["report"]["native_fetch_verified"],outcome=="valid")
    def test_native_fetch_cors_only_exact_local_fixture_and_landing_counted(self):
        import http.client
        e=Evidence(controlled_loading=True);e.transport["page"]=True
        for challenge_only in (True,False):
            server=ThreadingHTTPServer(("127.0.0.1",0),handler(e,challenge_only))
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            conn=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=3)
            try:
                if challenge_only:
                    path=e.path("rh-transport","fetch-direct")
                    for origin,status in (("http://127.0.0.1:18765",204),("https://x.com",403),("null",403)):
                        conn.request("OPTIONS",path,headers={"Origin":origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization, content-type"})
                        res=conn.getresponse();self.assertEqual(res.status,status)
                        self.assertEqual(res.getheader("Access-Control-Allow-Origin"),origin if status==204 else None);res.read()
                else:
                    for method in ("GET","OPTIONS","POST"):
                        conn.request(method,e.path("rh-transport","fetch-landing"))
                        res=conn.getresponse();self.assertEqual(res.status,409);res.read()
                    self.assertEqual(e.snapshot()["transport"]["fetch_landing_hits"],3)
            finally:conn.close();server.shutdown();server.server_close();thread.join(3)

class InstallMetadataTests(unittest.TestCase):
    def actual_probe(self):
        return pathlib.Path(__file__).with_name("injection-probe.user.js").read_bytes()
    def test_actual_probe_namespace_is_not_name(self):
        fields=validate_install_metadata("probe",self.actual_probe())
        self.assertEqual(fields["name"],["Reply Helper isolated simulator GM probe"])
        self.assertEqual(fields["namespace"],["reply-helper-ci"])
    def test_product_compact_header(self):
        data=("// ==UserScript==\n"+"\n".join("// @"+k+(" "+v if v else "") for k,values in INSTALL_SPECS["product"].items() for v in values)+"\n// ==/UserScript==\nvoid 0;\n").encode()
        self.assertEqual(validate_install_metadata("product",data),INSTALL_SPECS["product"])
    def test_reject_duplicate_name(self):
        data=self.actual_probe().replace(b"// ==/UserScript==",b"// @name Other\n// ==/UserScript==")
        with self.assertRaises(RuntimeError):validate_install_metadata("probe",data)
    def test_reject_wider_match(self):
        data=self.actual_probe().replace(b"http://127.0.0.1/*",b"*://*/*")
        with self.assertRaises(RuntimeError):validate_install_metadata("probe",data)
    def test_reject_include_or_require(self):
        for line in (b"// @include *",b"// @require https://example.invalid/a.js"):
            data=self.actual_probe().replace(b"// ==/UserScript==",line+b"\n// ==/UserScript==")
            with self.assertRaises(RuntimeError):validate_install_metadata("probe",data)
    def test_reject_extra_grant(self):
        data=self.actual_probe().replace(b"// ==/UserScript==",b"// @grant GM.setClipboard\n// ==/UserScript==")
        with self.assertRaises(RuntimeError):validate_install_metadata("probe",data)
    def test_reject_wrong_run_at(self):
        with self.assertRaises(RuntimeError):validate_install_metadata("probe",self.actual_probe().replace(b"document-start",b"document-idle"))
    def test_reject_second_metadata_block(self):
        with self.assertRaises(RuntimeError):validate_install_metadata("probe",self.actual_probe()*2)
if __name__=="__main__": unittest.main()
