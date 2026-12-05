import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
from product_fixture import ProductEvidence,CASES,EXPECTED,DRAFT,run_product,ProductCaseFailure
class ProductTests(unittest.TestCase):
    def setUp(self):self.e=ProductEvidence("a"*32)
    def valid(self,case):
        success=case in ("textarea","contenteditable")
        return dict(kind=case,clicked=1,inputs=int(success),submits=0,text=EXPECTED if success else DRAFT if case=="draft" else "",hostCount=1,submitEnabled=success or case=="draft",state="filled" if success else "protected",inline=True)
    def test_all_cases(self):
        for case in CASES:
            self.e.page(case);self.assertTrue(self.e.submit(case,self.valid(case)))
    def test_reject_submit(self):
        self.e.page("textarea");r=self.valid("textarea");r["submits"]=1;self.assertFalse(self.e.submit("textarea",r))
    def test_no_input_reject(self):
        self.e.page("textarea");r=self.valid("textarea");r["inputs"]=0;self.assertFalse(self.e.submit("textarea",r))
    def test_draft_overwrite_reject(self):
        self.e.page("draft");r=self.valid("draft");r["text"]=EXPECTED;self.assertFalse(self.e.submit("draft",r))
    def test_duplicate_reject(self):
        self.e.page("draft");self.assertTrue(self.e.submit("draft",self.valid("draft")))
        with self.assertRaises(ValueError):self.e.submit("draft",self.valid("draft"))
    def test_no_page_reject(self):
        with self.assertRaises(ValueError):self.e.submit("draft",self.valid("draft"))
    def test_boolean_not_integer(self):
        self.e.page("textarea");r=self.valid("textarea");r["inputs"]=True;self.assertFalse(self.e.submit("textarea",r))
    def test_copy_only_not_fill(self):
        self.e.page("contenteditable");r=self.valid("contenteditable");r["state"]="copy-only";self.assertFalse(self.e.submit("contenteditable",r))
    def test_disabled_submit_rejects_fill(self):
        self.e.page("textarea");r=self.valid("textarea");r["submitEnabled"]=False;self.assertFalse(self.e.submit("textarea",r))
    def test_attachment_does_not_enable_submit(self):
        self.e.page("attachment");r=self.valid("attachment");r["submitEnabled"]=True;self.assertFalse(self.e.submit("attachment",r))
    def test_layout_failure_rejected(self):
        self.e.page("textarea");r=self.valid("textarea");r["inline"]=False;self.assertFalse(self.e.submit("textarea",r))
    def drive(self,failed,send=False):
        visits=[]
        def open_url(udid,url):self.e.page(url.rsplit("/",1)[-1])
        def tap(case):
            visits.append(case);r=self.valid(case)
            if case==failed:r["inline"]=False
            if send and case==failed:r["submits"]=1
            self.e.submit(case,r)
        with tempfile.TemporaryDirectory() as tmp,patch("product_fixture.time.sleep"):
            with self.assertRaises(RuntimeError if send else ProductCaseFailure) as exc:
                run_product(self.e,"mock",Path(tmp),open_url,tap,lambda case:None)
            if send:self.assertNotIsInstance(exc.exception,ProductCaseFailure)
            self.assertTrue((Path(tmp)/"product-live-evidence.json").exists())
            self.assertFalse((Path(tmp)/"result.txt").exists())
        return visits
    def test_collect_all_non_send_failures(self):
        self.assertEqual(self.drive("textarea"),list(CASES))
    def test_stop_immediately_on_submit(self):
        self.assertEqual(self.drive("textarea",send=True),["textarea"])
    def test_verifying_is_not_terminal_pass(self):
        self.e.page("textarea");r=self.valid("textarea");r["state"]="verifying";self.assertFalse(self.e.submit("textarea",r))
if __name__=="__main__":unittest.main()
