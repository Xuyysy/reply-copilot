#!/usr/bin/env python3
import importlib.util, os, pathlib, tempfile
p=pathlib.Path(__file__).resolve().parents[1]/'scripts/guarded-staging-notification-parent-20261216.py'
spec=importlib.util.spec_from_file_location('guard',p)
g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
assert g.SOURCE=='363a89335db6a12472aeb0c1e3951f92912c9a98'
b={f'secret{i}':{'type':'secret_text'} for i in range(28)}
b.update({'DB':{'type':'d1','id':g.DB},'ENVIRONMENT':{'type':'plain_text','text':'staging'},'API_ORIGIN':{'type':'plain_text','text':g.HOST},'WEB_ORIGIN':{'type':'plain_text','text':'https://staging.x-reply-helper.top'},'CF_FREE_ZERO_WRITE_ASSERTIONS':{'type':'plain_text','text':'1'},'EXTENSION_ORIGIN':{'type':'plain_text','text':'chrome-extension://kaaehkpihjenlhjjfjcopkjhegmfmchk'},g.FLAG:{'type':'plain_text','text':'1'}})
b.update({f'var{i}':{'type':'plain_text','text':'test'} for i in range(31)})
assert len(b)==66 and g.expected(b)==b
for name in ('DB','ENVIRONMENT',g.FLAG):
    bad={**b,name:{'type':'plain_text','text':'wrong'}}
    try: g.expected(bad)
    except RuntimeError: pass
    else: raise AssertionError('drift accepted: '+name)
with tempfile.TemporaryDirectory() as tmp:
    root=pathlib.Path(tmp); (root/'index.js').write_bytes(b'wrong'); (root/'manifest.json').write_text('{}')
    try: g.artifact(root)
    except RuntimeError: pass
    else: raise AssertionError('wrong bundle accepted')
if 'RUNNER_TEMP' in os.environ:
    root=pathlib.Path(os.environ['RUNNER_TEMP'])/'worker-artifact'
    if root.exists(): assert len(g.artifact(root))==902062
print('Guard tests passed; no external calls')
