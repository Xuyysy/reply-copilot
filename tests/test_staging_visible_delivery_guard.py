import importlib.util, pathlib, unittest
p=pathlib.Path(__file__).resolve().parents[1]/'scripts/guarded-staging-visible-delivery-20261202.py'
spec=importlib.util.spec_from_file_location('guard',p)
g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
class GuardTests(unittest.TestCase):
 def fixture(self):
  b={f's{i}':{'type':'secret_text'} for i in range(28)}
  b.update({f'p{i}':{'type':'plain_text','text':'x'} for i in range(31)})
  b.update(DB={'type':'d1','id':g.DB},ENVIRONMENT={'type':'plain_text','text':'staging'},API_ORIGIN={'type':'plain_text','text':g.HOST},WEB_ORIGIN={'type':'plain_text','text':'https://staging.x-reply-helper.top'})
  b['CF_FREE_ZERO_WRITE_ASSERTIONS']={'type':'plain_text','text':'1'}
  b['EXTENSION_ORIGIN']={'type':'plain_text','text':'chrome-extension://kaaehkpihjenlhjjfjcopkjhegmfmchk'}
  del b['p0']
  return b
 def test_only_flag_added(self):
  b=self.fixture(); after=g.expected(b)
  self.assertEqual(len(after),65)
  self.assertEqual(after.pop(g.FLAG),{'type':'plain_text','text':'1'})
  self.assertEqual(after,b)
 def test_reject_production_and_drift(self):
  for name,value in [('DB',{'type':'d1','id':'wrong'}),('ENVIRONMENT',{'type':'plain_text','text':'production'}),('API_ORIGIN',{'type':'plain_text','text':'https://api.x-reply-helper.top'})]:
   b=self.fixture();b[name]=value
   with self.assertRaises(RuntimeError):g.expected(b)
  b=self.fixture();b[g.FLAG]={'type':'plain_text','text':'0'}
  with self.assertRaises(RuntimeError):g.expected(b)
 def test_unknown_and_duplicate_binding(self):
  for b in [[{'name':'x','type':'unknown'}],[{'name':'x','type':'secret_text'}]*2]:
   with self.assertRaises(RuntimeError):g.bindings(b)
 def test_secrets_not_read(self):
  self.assertEqual(g.bindings([{'name':'x','type':'secret_text','text':'never-print'}]),{'x':{'type':'secret_text'}})
 def test_zero_write_flag_must_remain_on(self):
  b=self.fixture();b['CF_FREE_ZERO_WRITE_ASSERTIONS']['text']='0'
  with self.assertRaises(RuntimeError):g.expected(b)
 def test_no_approval_no_network(self):
  from unittest.mock import patch
  with patch.dict('os.environ',{'RELEASE_MODE':'deploy','RELEASE_CONFIRMATION':'CHECK_ONLY'},clear=True),patch('urllib.request.urlopen') as call:
   with self.assertRaises(RuntimeError):g.main()
   call.assert_not_called()
 def test_artifact_hash_and_source(self):
  import tempfile,json,hashlib
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);code=b'AI_VISIBLE_DELIVERY_SCHEMA_READY visible-v1'
   (root/'index.js').write_bytes(code);(root/'manifest.json').write_text(json.dumps({'sourceSha':g.SOURCE,'sha256':hashlib.sha256(code).hexdigest(),'target':g.SCRIPT}))
   self.assertEqual(g.artifact(root),code)
   (root/'index.js').write_bytes(b'tampered')
   with self.assertRaises(RuntimeError):g.artifact(root)
if __name__=='__main__':unittest.main()
