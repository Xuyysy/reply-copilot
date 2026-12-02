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

# Exercise complete guarded orchestration without any real network or D1 writes.
import contextlib, io, json, hashlib, tempfile
from unittest.mock import patch
from types import SimpleNamespace

class FakeRelease:
 def __init__(self,old):
  self.old=old;self.want=g.expected(old);self.active=g.OLD;self.latest=g.OLD;self.deployment=g.DEP
  self.new='00000000-0000-4000-8000-000000000001';self.writes=[];self.schema_ok=True
  self.bad_upload=False;self.fail_health=False;self.health_count=0
 def rows(self,b):
  return [dict(name=n,**v) for n,v in b.items()]
 def open(self,req,timeout=None):
  method=req.get_method();url=req.full_url
  dbbase='https://api.cloudflare.com/client/v4/accounts/'+g.ACCOUNT+'/d1/database/'+g.DB
  if url==dbbase and method=='GET': result={'name':'reply-copilot-staging','uuid':g.DB}
  elif url==dbbase+'/query' and method=='POST':
   sql=json.loads(req.data)['sql']
   assert sql.startswith('SELECT name,sql FROM sqlite_master WHERE name IN (')
   result=[{'success':True,'meta':{'changes':0,'changed_db':False},'results':[
    {'name':'ai_requests','sql':"CREATE TABLE ai_requests (delivery_protocol TEXT NOT NULL DEFAULT 'legacy' CHECK(delivery_protocol IN ('legacy','visible-v1')), undisplayed_release_ref TEXT)"},
    {'name':'ai_display_events','sql':"CREATE TABLE ai_display_events (UNIQUE(user_id,request_id,event_type,reason,surface), FOREIGN KEY(user_id,request_id) REFERENCES ai_requests(user_id,request_id) ON DELETE CASCADE)"},
    {'name':'ai_display_events_time_idx','sql':'CREATE INDEX ai_display_events_time_idx ON ai_display_events(created_at DESC,id DESC)'},
    {'name':'ai_display_events_user_time_idx','sql':'CREATE INDEX ai_display_events_user_time_idx ON ai_display_events(user_id,created_at DESC,id DESC)'},
    {'name':'ai_requests_undisplayed_release_ref_idx','sql':'CREATE UNIQUE INDEX ai_requests_undisplayed_release_ref_idx ON ai_requests(undisplayed_release_ref) WHERE undisplayed_release_ref IS NOT NULL'}
   ] if self.schema_ok else []}]
  else:
   assert url.startswith(g.BASE),'unexpected target'
   path=url[len(g.BASE):]
   if method=='GET':
    if path=='/deployments':result={'deployments':[{'id':self.deployment,'versions':[{'version_id':self.active,'percentage':100}]}]}
    elif path=='/versions':result={'items':[{'id':self.latest}]}
    elif path=='/settings':result={'bindings':self.rows(self.want if self.latest==self.new else self.old),'compatibility_date':'2026-10-14','compatibility_flags':[]}
    elif path=='/schedules':result={'schedules':[{'cron':'0 3 * * *'}]}
    elif path in ('/versions/'+g.OLD,'/versions/'+self.new):
     b=self.old if path.endswith(g.OLD) else self.want
     if path.endswith(self.new) and self.bad_upload:b={k:v for k,v in b.items() if k!=g.FLAG}
     result={'resources':{'bindings':self.rows(b),'script_runtime':{'usage_model':'standard'},'script':{'etag':g.ETAG,'handlers':['fetch','scheduled']}}}
    else:raise AssertionError('unexpected GET '+path)
   elif method=='POST' and path=='/versions':
    assert self.active==g.OLD and self.latest==g.OLD
    assert b'AI_VISIBLE_DELIVERY_SCHEMA_READY' in req.data and b'fixture-only-secret' not in req.data
    self.writes.append(path);self.latest=self.new;result={'id':self.new}
   elif method=='POST' and path=='/deployments':
    self.writes.append(path)
    self.active=json.loads(req.data)['versions'][0]['version_id'];self.deployment='fixture-new-deployment';result={}
   else:raise AssertionError('unexpected mutation '+method+' '+path)
  return io.BytesIO(json.dumps({'success':True,'result':result}).encode())
 def curl(self,args,**kwargs):
  assert args[-1].startswith(g.HOST+'/')
  if args[-1]==g.HOST+'/health':
   self.health_count+=1
   pathlib.Path(args[args.index('--output')+1]).write_text('{"ok":true,"service":"reply-copilot-api"}')
   return SimpleNamespace(returncode=0,stdout='503' if self.fail_health and self.health_count==2 else '200')
  return SimpleNamespace(returncode=0,stdout='401')

class FlowTests(unittest.TestCase):
 def fake(self):return FakeRelease(GuardTests().fixture())
 def invoke(self,f,mode='deploy'):
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d)/'worker-artifact';root.mkdir()
   code=b'AI_VISIBLE_DELIVERY_SCHEMA_READY visible-v1'
   (root/'index.js').write_bytes(code);(root/'manifest.json').write_text(json.dumps({'sourceSha':g.SOURCE,'sha256':hashlib.sha256(code).hexdigest(),'target':g.SCRIPT}))
   env={'RUNNER_TEMP':d,'RELEASE_MODE':mode,'RELEASE_CONFIRMATION':'CHECK_ONLY' if mode=='check' else 'DEPLOY_STAGING_VISIBLE_DELIVERY','GITHUB_ACTOR':'Xuyysy','GITHUB_REPOSITORY':'Xuyysy/reply-copilot','GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','CLOUDFLARE_ACCOUNT_ID':g.ACCOUNT,'CLOUDFLARE_API_TOKEN':'fixture-only-secret'}
   with patch.dict('os.environ',env,clear=True),patch('urllib.request.urlopen',f.open),patch('subprocess.run',f.curl),patch('time.sleep'),contextlib.redirect_stdout(io.StringIO()):
    g.main()
 def test_read_only_preflight(self):
  f=self.fake();self.invoke(f,'check');self.assertEqual(f.writes,[])
 def test_schema_missing_stops_before_upload(self):
  f=self.fake();f.schema_ok=False
  with self.assertRaisesRegex(RuntimeError,'SCHEMA_COLUMNS'):self.invoke(f)
  self.assertEqual(f.writes,[])
 def test_stale_latest_stops(self):
  f=self.fake();f.latest=f.new
  with self.assertRaisesRegex(RuntimeError,'STALE_BASELINE'):self.invoke(f)
  self.assertEqual(f.writes,[])
 def test_inactive_settings_may_follow_latest(self):
  f=self.fake();self.invoke(f);self.assertEqual(f.writes,['/versions','/deployments']);self.assertEqual(f.active,f.new)
 def test_binding_mismatch_does_not_activate(self):
  f=self.fake();f.bad_upload=True
  with self.assertRaisesRegex(RuntimeError,'CANDIDATE_BINDINGS'):self.invoke(f)
  self.assertEqual(f.writes,['/versions']);self.assertEqual(f.active,g.OLD)
 def test_failed_postflight_never_rolls_back_to_legacy(self):
  f=self.fake();f.fail_health=True
  with self.assertRaisesRegex(RuntimeError,'HEALTH_FAILED'):self.invoke(f)
  self.assertEqual(f.writes,['/versions','/deployments']);self.assertEqual(f.active,f.new)
if __name__=='__main__':unittest.main()

