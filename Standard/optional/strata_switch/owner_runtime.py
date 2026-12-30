"""Owner-local Strata Control adapter. The desktop's app-* slots are never modified."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import socket
from strata_control import profiles, management

def checked(test, reason):
    if not test:
        raise ValueError(reason)

def run(model, action, instance=''):
    checked(re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9._-]{0,155}',model),'model')
    root=Path(os.environ['STRATA_SETTINGS_FILE']).parent
    path=root/'install'/('strata-'+model+'.json')
    profile='chat-switch-'+hashlib.sha256(model.encode()).hexdigest()[:16]
    def control(name, **params):
        result=management.dispatch(dict(schema_version=1,profile=profile,action='runtime.'+name,params=params))
        checked(result.get('ok'),name)
        return result
    if action=='stop':
        plan=control('stop.plan')['plan']
        checked(instance and instance==plan['instance_id'],'instance')
        control('stop',wait_s=60,if_owner_id=plan['owner_id'],if_instance_id=instance)
        return {'state':'stopped'}
    checked(action in ('start','plan'),'action')
    checked(path.is_file() and path.resolve().parent==(root/'install').resolve(),'config')
    checked(json.loads(path.read_text(encoding='utf-8-sig'))['model_name']==model,'name')
    checked(control('status')['state']=='stopped','occupied')
    with socket.socket() as probe:
        probe.bind(('127.0.0.1',0))
        port=probe.getsockname()[1]
    if not (profiles.profile_dir()/(profile+'.json')).exists():
        profiles.create(profile,str(path))
    existing,_=profiles.load(profile)
    checked(Path(existing['source_config']).resolve()==path.resolve(),'source')
    checked(set(existing['overrides']) <= {'host','port'},'settings')
    profiles.set_values(profile,['host=127.0.0.1','port='+str(port)])
    plan=control('start.plan',shutdown_timeout_s=30)['plan']
    launch=plan['launch']
    checked(launch['model_name']==model and launch['effective']['host']=='127.0.0.1' and launch['effective']['port']==port,'launch')
    if action=='plan':
        return {'state':'planned'}
    started=management.runtime_action('start',profile,wait=300,shutdown_timeout=30,die_with_pid=os.getppid(),if_profile_revision=launch['profile_revision'],if_source_sha256=plan['source_sha256'])
    checked(started.get('ok'),'start')
    status=control('status')
    checked(status['state']=='ready' and status.get('instance_id'),'not-ready')
    return {'state':'ready','port':port,'instance':status['instance_id']}

if __name__=='__main__':
    try:
        print(json.dumps(run(*sys.argv[1:])),flush=True)
    except Exception as exc:
        print(json.dumps({'state':'failed','reason':type(exc).__name__,'line':exc.__traceback__.tb_lineno,
                          'step':exc.__traceback__.tb_next.tb_lineno if exc.__traceback__.tb_next else 0}),flush=True)
        sys.exit(1)

