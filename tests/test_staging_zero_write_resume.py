import importlib.util, pathlib, unittest, copy
p=pathlib.Path(__file__).resolve().parents[1]/'scripts/guarded-staging-zero-write-resume-20261202.py'
spec=importlib.util.spec_from_file_location('guard',p)
g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
class ResumeTests(unittest.TestCase):
 def fixture(self):
  b=[{'name':f's{i}','type':'secret_text'} for i in range(28)]+[{'name':f'p{i}','type':'plain_text','text':'x'} for i in range(31)]+[{'name':'DB','type':'d1','id':g.DB},{'name':'ENVIRONMENT','type':'plain_text','text':'staging'},{'name':'API_ORIGIN','type':'plain_text','text':g.HOST},{'name':'WEB_ORIGIN','type':'plain_text','text':'https://staging.x-reply-helper.top'}]
  def v(id,num,etag,items):return {'id':id,'number':num,'annotations':{'workers/message':'Staging zero-write assertions only '+g.SOURCE,'workers/triggered_by':'version_upload'},'resources':{'bindings':items,'script':{'etag':etag,'handlers':['fetch','scheduled']},'script_runtime':{'compatibility_date':'2026-10-14','usage_model':'standard'}}}
  return v(g.OLD,153,g.ETAG,b),v(g.NEW,154,g.NEW_ETAG,copy.deepcopy(b)+[{'name':g.FLAG,'type':'plain_text','text':'1'}])
 def test_exact_delta(self):
  a,b=self.fixture();old,want=g.validate_versions(a,b);self.assertEqual(len(old),63);self.assertEqual(len(want),64);self.assertEqual(want.pop(g.FLAG),{'type':'plain_text','text':'1'});self.assertEqual(old,want)
 def test_reject_wrong_version_or_code(self):
  for key,value in [('id','other'),('number',155)]:
   a,b=self.fixture();b[key]=value
   with self.assertRaises(RuntimeError):g.validate_versions(a,b)
  a,b=self.fixture();b['resources']['script']['etag']='wrong'
  with self.assertRaises(RuntimeError):g.validate_versions(a,b)
 def test_reject_extra_config(self):
  a,b=self.fixture();b['resources']['bindings'][-1]['text']='0'
  with self.assertRaises(RuntimeError):g.validate_versions(a,b)
  a,b=self.fixture();b['resources']['bindings'][0]['name']='extra'
  with self.assertRaises(RuntimeError):g.validate_versions(a,b)
 def test_no_upload_or_sql(self):
  source=p.read_text()
  self.assertNotIn("api('POST','/versions'",source)
  self.assertNotIn('/d1/',source)
  self.assertNotIn("version_id':'latest'",source)
if __name__=='__main__':unittest.main()
