#!/usr/bin/env python3
"""Review candidate: exact P0 Staging Worker and readiness flag, never migrate or call AI."""
import hashlib, json, os, pathlib, subprocess, tempfile, time, urllib.request, uuid

ACCOUNT='cb5fc919a9f05dcf39b3ca29c9538a1f'
SCRIPT='reply-copilot-api-staging'
SOURCE='1f2d6f54643237676b865d1649f6ec4b2683fae9'
OLD='851cbfa3-c92f-4d2b-9517-3b46093b138e'
DEP='29f43fd8-b27a-4785-9a8b-a38459212ccf'
ETAG='8f7fc491e1c9ffef23a3f4d3f97d011565d66069d4b49a401141a485cf6b1b29'
DB='cd44bb44-b525-42c4-b286-2cc84dae7fdb'
FLAG='AI_VISIBLE_DELIVERY_SCHEMA_READY'
HOST='https://api-staging.x-reply-helper.top'
BASE='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/workers/scripts/'+SCRIPT

def require(ok, message):
    if not ok: raise RuntimeError(message)

def bindings(items):
    out={}
    for b in items:
        n,t=b['name'],b['type']
        require(n not in out and t in ('plain_text','secret_text','d1'),'UNKNOWN_BINDING')
        out[n]={'type':t,**({'text':b['text']} if t=='plain_text' else {'id':b.get('id') or b.get('database_id')} if t=='d1' else {})}
    return out

def expected(old):
    require(len(old)==64 and sum(b['type']=='secret_text' for b in old.values())==28,'BASELINE_BINDING_COUNT')
    require(old.get('DB')=={'type':'d1','id':DB},'DB_MISMATCH')
    require(old.get('ENVIRONMENT')=={'type':'plain_text','text':'staging'},'ENV_MISMATCH')
    require(old.get('API_ORIGIN')=={'type':'plain_text','text':HOST},'ORIGIN_MISMATCH')
    require(old.get('WEB_ORIGIN')=={'type':'plain_text','text':'https://staging.x-reply-helper.top'},'WEB_ORIGIN_MISMATCH')
    require(old.get('CF_FREE_ZERO_WRITE_ASSERTIONS')=={'type':'plain_text','text':'1'},'ZERO_WRITE_GUARD_MISSING')
    require(old.get('EXTENSION_ORIGIN')=={'type':'plain_text','text':'chrome-extension://kaaehkpihjenlhjjfjcopkjhegmfmchk'},'EXTENSION_ORIGIN_MISMATCH')
    require(FLAG not in old,'FLAG_ALREADY_PRESENT')
    return {**old,FLAG:{'type':'plain_text','text':'1'}}

def artifact(root):
    code=(root/'index.js').read_bytes()
    digest=hashlib.sha256(code).hexdigest()
    require(json.loads((root/'manifest.json').read_text())=={'sourceSha':SOURCE,'sha256':digest,'target':SCRIPT},'MANIFEST_MISMATCH')
    require(b'AI_VISIBLE_DELIVERY_SCHEMA_READY' in code and b'visible-v1' in code,'CODE_PROTOCOL_MISSING')
    return code

def main():
    mode=os.environ.get('RELEASE_MODE')
    require((mode,os.environ.get('RELEASE_CONFIRMATION')) in [('check','CHECK_ONLY'),('deploy','DEPLOY_STAGING_VISIBLE_DELIVERY')],'INVALID_APPROVAL')
    require(os.environ.get('GITHUB_ACTOR')=='Xuyysy' and os.environ.get('GITHUB_REPOSITORY')=='Xuyysy/reply-copilot' and os.environ.get('GITHUB_REF')=='refs/heads/main' and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch','OWNER_GATE')
    require(os.environ.get('CLOUDFLARE_ACCOUNT_ID')==ACCOUNT,'ACCOUNT_MISMATCH')
    token=os.environ.get('CLOUDFLARE_API_TOKEN')
    require(bool(token),'MISSING_TOKEN')
    code=artifact(pathlib.Path(os.environ['RUNNER_TEMP'])/'worker-artifact')
    def api(method,path,body=None,ctype='application/json',base=BASE):
        if body is not None and not isinstance(body,bytes): body=json.dumps(body).encode()
        req=urllib.request.Request(base+path,data=body,method=method,headers={'Authorization':'Bearer '+token,'Content-Type':ctype})
        try:
            with urllib.request.urlopen(req,timeout=60) as res: obj=json.load(res)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f'CF_{method}_{path}_{e.code}') from None
        require(obj.get('success'),'CF_UNSUCCESSFUL_'+method+'_'+path)
        return obj['result']
    def schema_ready():
        # Only metadata of the already separately migrated Staging database.
        # No DDL, DML, or customer rows. POST is the D1 read-query transport.
        dbbase='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/d1/database/'+DB
        db=api('GET','',base=dbbase)
        require(db.get('name')=='reply-copilot-staging' and db.get('uuid')==DB,'D1_IDENTITY')
        sql="SELECT name,sql FROM sqlite_master WHERE name IN ('ai_requests','ai_display_events','ai_display_events_time_idx','ai_display_events_user_time_idx','ai_requests_undisplayed_release_ref_idx')"
        rs=api('POST','/query',{'sql':sql},base=dbbase)
        require(len(rs)==1 and rs[0].get('success') and rs[0]['meta'].get('changes')==0 and rs[0]['meta'].get('changed_db') is False,'SCHEMA_QUERY_FAILED')
        ddl={r['name']:''.join(r['sql'].split()).lower() for r in rs[0]['results']}
        require(len(ddl)==5 and "delivery_protocoltextnotnulldefault'legacy'check(delivery_protocolin('legacy','visible-v1'))" in ddl.get('ai_requests','') and 'undisplayed_release_reftext' in ddl.get('ai_requests',''),'SCHEMA_COLUMNS')
        require('foreignkey(user_id,request_id)referencesai_requests(user_id,request_id)ondeletecascade' in ddl.get('ai_display_events','') and 'unique(user_id,request_id,event_type,reason,surface)' in ddl.get('ai_display_events',''),'SCHEMA_EVENT_CONSTRAINTS')
        require('onai_display_events(created_atdesc,iddesc)' in ddl.get('ai_display_events_time_idx','') and 'onai_display_events(user_id,created_atdesc,iddesc)' in ddl.get('ai_display_events_user_time_idx','') and 'createuniqueindex' in ddl.get('ai_requests_undisplayed_release_ref_idx','') and 'onai_requests(undisplayed_release_ref)whereundisplayed_release_refisnotnull' in ddl.get('ai_requests_undisplayed_release_ref_idx',''),'SCHEMA_INDEXES')
    def active():
        d=api('GET','/deployments')['deployments'][0]
        require(len(d['versions'])==1 and d['versions'][0]['percentage']==100,'NOT_SINGLE_VERSION')
        return d['versions'][0]['version_id'],d['id']
    def latest(): return api('GET','/versions')['items'][0]['id']
    def details(v): return api('GET','/versions/'+v)['resources']
    def settings():
        s=api('GET','/settings')
        s.pop('annotations',None)
        s['bindings']=bindings(s['bindings'])
        return s
    def cron(): return sorted(x['cron'] for x in api('GET','/schedules')['schedules'])
    def health():
        with tempfile.TemporaryDirectory() as d:
            out=pathlib.Path(d)/'body'
            r=subprocess.run(['curl','--silent','--show-error','--max-time','20','--output',str(out),'--write-out','%{http_code}',HOST+'/health'],capture_output=True,text=True)
            require(r.returncode==0 and r.stdout.strip()=='200','HEALTH_FAILED')
            require(json.loads(out.read_bytes())=={'ok':True,'service':'reply-copilot-api'},'HEALTH_BODY_MISMATCH')
    def auth_gate():
        for path in ('/v1/me','/v1/usage','/v1/entitlements','/v1/ai/requests/active'):
            r=subprocess.run(['curl','--silent','--show-error','--max-time','20','--output','/dev/null','--write-out','%{http_code}',HOST+path],capture_output=True,text=True)
            require(r.returncode==0 and r.stdout.strip()=='401','AUTH_GATE_FAILED '+path)
    def activate(v,msg):
        return api('POST','/deployments',{'strategy':'percentage','versions':[{'version_id':v,'percentage':100}],'annotations':{'workers/message':msg}})
    def wait(v):
        for _ in range(15):
            if active()[0]==v:return
            time.sleep(3)
        raise RuntimeError('VERSION_NOT_ACTIVE')
    require(active()==(OLD,DEP) and latest()==OLD,'STALE_BASELINE')
    old=details(OLD); before=settings(); oldbind=bindings(old['bindings'])
    want=expected(oldbind); want_settings={**before,'bindings':want}
    require(oldbind==before['bindings'] and old['script']['etag']==ETAG,'BASELINE_DRIFT')
    require(set(old['script']['handlers'])=={'fetch','scheduled'},'HANDLERS')
    require(before['compatibility_date']=='2026-10-14' and before.get('compatibility_flags',[])==[],'RUNTIME')
    require(cron()==['0 3 * * *'],'CRON_DRIFT')
    schema_ready(); health(); auth_gate()
    print('PRECHECK_OK',flush=True)
    if mode=='check':return
    metadata={'main_module':'index.js','compatibility_date':'2026-10-14','compatibility_flags':[],
        'usage_model':old['script_runtime']['usage_model'],
        'bindings':[{'name':n,'type':'inherit','version_id':'latest'} for n in sorted(oldbind)]+[{'name':FLAG,'type':'plain_text','text':'1'}],
        'annotations':{'workers/message':'Staging visible delivery P0 '+SOURCE}}
    boundary='xrh-'+uuid.uuid4().hex
    payload=(f'--{boundary}\r\nContent-Disposition: form-data; name="metadata"\r\nContent-Type: application/json\r\n\r\n'.encode()+json.dumps(metadata).encode()+f'\r\n--{boundary}\r\nContent-Disposition: form-data; name="index.js"; filename="index.js"\r\nContent-Type: application/javascript+module\r\n\r\n'.encode()+code+f'\r\n--{boundary}--\r\n'.encode())
    require(active()==(OLD,DEP) and latest()==OLD and settings()==before and cron()==['0 3 * * *'],'PREUPLOAD_DRIFT')
    new=api('POST','/versions',payload,'multipart/form-data; boundary='+boundary)['id']
    print('INACTIVE_VERSION',new,flush=True)
    candidate=details(new)
    require(bindings(candidate['bindings'])==want,'CANDIDATE_BINDINGS')
    require(candidate['script_runtime']==old['script_runtime'] and set(candidate['script']['handlers'])=={'fetch','scheduled'},'CANDIDATE_RUNTIME')
    # Settings may describe the latest uploaded version, not active traffic.
    require(active()==(OLD,DEP) and latest()==new and settings() in (before,want_settings) and cron()==['0 3 * * *'],'PREACTIVATION_DRIFT')
    require(bindings(details(OLD)['bindings'])==oldbind,'OLD_ACTIVE_BINDINGS_DRIFT')
    schema_ready()
    try:
        activate(new,'Approved Staging visible delivery P0 '+SOURCE+'')
        wait(new)
        require(settings()==want_settings and cron()==['0 3 * * *'],'POSTFLIGHT_DRIFT')
        health();auth_gate()
        print('XRH_STAGING_VISIBLE_DELIVERY_SUCCESS '+json.dumps({'sourceSha':SOURCE,'version':new,'previousVersion':OLD,'deployment':active()[1],'bindingCount':len(want),'workerSha256':hashlib.sha256(code).hexdigest()}),flush=True)
    except Exception:
        # Once activation is attempted, visible-v1 requests may exist. Never
        # blindly activate the legacy Worker or switch readiness off.
        print('STOP: activation/postflight uncertain; inspect exact active version and use compatible recovery only; no automatic rollback',flush=True)
        raise

if __name__=='__main__':main()
