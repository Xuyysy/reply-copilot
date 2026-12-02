#!/usr/bin/env python3
"""Review candidate: resume only the pinned inactive Staging version; never upload."""
import json, os, pathlib, subprocess, tempfile, time, urllib.request, urllib.error

ACCOUNT='cb5fc919a9f05dcf39b3ca29c9538a1f'
SCRIPT='reply-copilot-api-staging'
SOURCE='15765c7cc62bff992745879c2f48410a5bccf3ed'
OLD='cd9869e1-377b-4bdd-9b21-e02cf253687c'
DEP='6e11632b-f1da-4145-aa0e-c1dbd1dbcf01'
ETAG='82af10d620f8a0a5b63f00cf60eef847af3202eb7b429f7d47f56de1d38ccdba'
HASH='68751b921fc59bbf7460f84d1c4a6880c6e22364e8f45b380b1522c9655b902f'
DB='cd44bb44-b525-42c4-b286-2cc84dae7fdb'
NEW='851cbfa3-c92f-4d2b-9517-3b46093b138e'
NEW_ETAG='8f7fc491e1c9ffef23a3f4d3f97d011565d66069d4b49a401141a485cf6b1b29'
FLAG='CF_FREE_ZERO_WRITE_ASSERTIONS'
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
    require(len(old)==63 and sum(b['type']=='secret_text' for b in old.values())==28,'BASELINE_BINDING_COUNT')
    require(old.get('DB')=={'type':'d1','id':DB},'DB_MISMATCH')
    require(old.get('ENVIRONMENT')=={'type':'plain_text','text':'staging'},'ENV_MISMATCH')
    require(old.get('API_ORIGIN')=={'type':'plain_text','text':HOST},'ORIGIN_MISMATCH')
    require(old.get('WEB_ORIGIN')=={'type':'plain_text','text':'https://staging.x-reply-helper.top'},'WEB_ORIGIN_MISMATCH')
    require(FLAG not in old,'FLAG_ALREADY_PRESENT')
    return {**old,FLAG:{'type':'plain_text','text':'1'}}

def validate_versions(oldv,newv):
    require(oldv['id']==OLD and newv['id']==NEW and oldv['number']==153 and newv['number']==154,'VERSION_ID_OR_NUMBER')
    require(newv['annotations'].get('workers/message')=='Staging zero-write assertions only '+SOURCE and newv['annotations'].get('workers/triggered_by')=='version_upload','UPLOAD_PROVENANCE')
    old,new=oldv['resources'],newv['resources']
    require(old['script']['etag']==ETAG and new['script']['etag']==NEW_ETAG,'CODE_ETAG_MISMATCH')
    require(old['script_runtime']==new['script_runtime']=={'compatibility_date':'2026-10-14','usage_model':'standard'},'RUNTIME_MISMATCH')
    require(set(old['script']['handlers'])==set(new['script']['handlers'])=={'fetch','scheduled'},'HANDLERS')
    oldbind=bindings(old['bindings']);want=expected(oldbind)
    require(bindings(new['bindings'])==want,'BINDING_DELTA')
    return oldbind,want

def main():
    mode=os.environ.get('RELEASE_MODE')
    require((mode,os.environ.get('RELEASE_CONFIRMATION')) in [('check','CHECK_ONLY'),('deploy','ACTIVATE_UPLOADED_STAGING_ZERO_WRITE')],'INVALID_APPROVAL')
    require(os.environ.get('GITHUB_ACTOR')=='Xuyysy' and os.environ.get('GITHUB_REPOSITORY')=='Xuyysy/reply-copilot' and os.environ.get('GITHUB_REF')=='refs/heads/main' and os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch','OWNER_GATE')
    require(os.environ.get('CLOUDFLARE_ACCOUNT_ID')==ACCOUNT,'ACCOUNT_MISMATCH')
    token=os.environ.get('CLOUDFLARE_API_TOKEN')
    require(bool(token),'MISSING_TOKEN')
    def api(method,path,body=None,ctype='application/json'):
        if body is not None and not isinstance(body,bytes): body=json.dumps(body).encode()
        req=urllib.request.Request(BASE+path,data=body,method=method,headers={'Authorization':'Bearer '+token,'Content-Type':ctype})
        try:
            with urllib.request.urlopen(req,timeout=60) as res: obj=json.load(res)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f'CF_{method}_{path}_{e.code}') from None
        require(obj.get('success'),'CF_UNSUCCESSFUL_'+method+'_'+path)
        return obj['result']
    def active():
        d=api('GET','/deployments')['deployments'][0]
        require(len(d['versions'])==1 and d['versions'][0]['percentage']==100,'NOT_SINGLE_VERSION')
        return d['versions'][0]['version_id'],d['id']
    def latest(): return api('GET','/versions')['items'][0]['id']
    def details(v): return api('GET','/versions/'+v)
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
    require(active()==(OLD,DEP) and latest()==NEW,'STALE_BASELINE')
    oldv=details(OLD);newv=details(NEW)
    oldbind,want=validate_versions(oldv,newv)
    before=settings()
    require(before['bindings']==want,'LATEST_SETTINGS_MISMATCH')
    require(before['compatibility_date']=='2026-10-14' and before.get('compatibility_flags',[])==[] and before['usage_model']=='standard','RUNTIME')
    require(cron()==['0 3 * * *'],'CRON_DRIFT')
    health();auth_gate()
    print('RESUME_PRECHECK_OK',NEW,flush=True)
    if mode=='check':return
    require(active()==(OLD,DEP) and latest()==NEW and settings()==before and cron()==['0 3 * * *'],'PREACTIVATION_DRIFT')
    validate_versions(details(OLD),details(NEW))
    try:
        activate(NEW,'Approved Staging zero-write assertion flag only: resume')
        wait(NEW)
        require(latest()==NEW and settings()==before and cron()==['0 3 * * *'],'POSTFLIGHT_DRIFT')
        validate_versions(details(OLD),details(NEW))
        health();auth_gate()
        print('XRH_STAGING_ZERO_WRITE_SUCCESS '+json.dumps({'sourceSha':SOURCE,'version':NEW,'previousVersion':OLD,'deployment':active()[1],'bindingCount':len(want),'workerSha256':HASH,'resumedUpload':True}),flush=True)
    except Exception:
        if active()[0]==NEW:
            activate(OLD,'Rollback Staging zero-write flag: failed postflight')
            wait(OLD)
            after=settings()
            require(after['bindings'] in (oldbind,want) and {k:v for k,v in after.items() if k!='bindings'}=={k:v for k,v in before.items() if k!='bindings'} and cron()==['0 3 * * *'],'ROLLBACK_DRIFT')
            require(bindings(details(OLD)['resources']['bindings'])==oldbind,'ROLLBACK_ACTIVE_BINDINGS')
            health()
            print('XRH_STAGING_ROLLED_BACK',OLD,flush=True)
        raise

if __name__=='__main__':main()
