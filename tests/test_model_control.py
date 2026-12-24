"""Model ownership, stale UI, and same-host interlocks without remote processes."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class ModelControl(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        def replace(name, *args, **kwargs):
            item = patch.object(app, name, *args, **kwargs)
            self.addCleanup(item.stop)
            return item.start()
        self.addCleanup(app.voice_bank.configure, app.DATA)
        replace("DATA", Path(temp.name))
        replace("managed", set())
        replace("active", {})
        app.init()

        with app.db() as c:
            c.execute("UPDATE config SET host='192.168.1.20',port=47832,pair='paired'")
            c.execute("INSERT INTO lm_endpoints VALUES('lm-lan','192.168.1.20',1234,'')")
        self.active = replace("active_endpoint",return_value="lm-lan")
        self.strata = replace("strata_control",return_value=dict(
            busy=False, live=["old"], instances={"old":"s1"}))
        self.info = dict(port=1234, maximum={"new":4096}, live=[], instances={})
        self.lm = replace("lm_verify",return_value=(self.info,""))
        self.post = replace("lm_post")
        self.args = dict(endpoint="lm-lan", port=1234, model="new",
                         action="prepare", exclusive=True)

    def test_native_strata(self):
        self.active.return_value = 'strata-local'
        with app.db() as c:
            c.execute("INSERT INTO lm_endpoints VALUES('strata-local','127.0.0.1',47831,'local')")
        args = dict(endpoint='strata-local', host='127.0.0.1', port=47831,
                    model='glimmer', instance='i-1', action='unload', exclusive=True)
        item = dict(id='i-1', model='glimmer', status='ready', phase='reading', vision=True)
        state = dict(installed=dict(models=[dict(model='glimmer', ready=True),dict(model='other',ready=False)]),
                     catalog=dict(families=[dict(images=True, sizes=[dict(id='glimmer', images_reader='cpu')])]),
                     instances=[item])
        posts = []
        def native(port, path='', body=None):
            self.assertEqual(port,47831)
            if not path:
                return state
            posts.append((path,body))
            if path.endswith('/unload'):
                state['instances']=[]
            return {'id':'new-job'}
        with patch.object(app.local_strata,'request',side_effect=native),patch.object(app,'verify_strata'):
            view=app.dispatch('/local-strata-list',{})
            self.assertEqual(view['models'],['glimmer'])
            self.assertTrue(view['busy'] and view['reading'])
            self.assertEqual(view['images']['glimmer']['reader'],'cpu')
            with self.assertRaisesRegex(ValueError,'処理中'):
                app.manage_models(args)
            item['phase']='idle'
            check=app.manage_models(args)['confirm']
            self.assertEqual(check, [['strata-local','glimmer','i-1']])
            with self.assertRaises(ValueError):
                app.manage_models(dict(args,instance='new-instance',approved=check))
            with self.assertRaises(ValueError):
                app.manage_models(dict(args,port=47832,approved=check))
            self.assertFalse(posts)
            app.manage_models(dict(args,approved=check))
            self.assertEqual(posts,[('/instances/i-1/unload',{})])
            state['instances']=[dict(item,status='error',phase='reading',error='server_stop_deadline_expired')]
            recovered=app.local_control()
            self.assertFalse(recovered['busy'] or recovered['reading'] or recovered['live'])
            load=dict(args,action='load',id='@image/on/glimmer')
            with self.assertRaises(ValueError):
                app.manage_models(dict(load,id='@q4/on/glimmer'))
            result=app.manage_models(load)
            self.assertEqual(result['operationId'],'new-job')
            self.assertEqual(posts[-1][1]['args']['vision'],'yes')
            self.assertEqual(posts[-1][1]['args']['model'],'glimmer')
            self.assertEqual(len(posts),2)
            self.strata.assert_not_called()
            self.lm.assert_not_called()

    def test_remote_only_one_server(self):
        refused = ValueError("offline")
        refused.__cause__ = ConnectionRefusedError()
        self.strata.side_effect = ValueError("helper")
        with patch.object(app, "verify_strata", side_effect=refused):
            self.active.return_value="strata"
            self.lm.return_value=(dict(self.info,live=["new"],instances={"i":"new"}),"")
            self.assertTrue(app.manage_models(dict(self.args, **{"from":"strata"}))["done"])
            self.active.return_value="lm-lan"
            self.assertTrue(app.manage_models(self.args)["done"])
        self.strata.side_effect=None
        self.lm.side_effect=refused
        with patch.object(app,"verify_strata",return_value={"models":["old"]}):
            self.assertTrue(app.manage_models(dict(self.args,endpoint="strata",port=47832,model="old",**{"from":"lm-lan"}))["done"])
        self.post.assert_not_called()
        with self.assertRaisesRegex(ValueError,"offline"):
            app.manage_models(dict(self.args,exclusive=False))

    def test_peer_errors_are_not_offline(self):
        self.strata.side_effect = ValueError("helper")
        for cause in (TimeoutError(), None):
            err=ValueError("blocked")
            err.__cause__=cause
            with patch.object(app,"verify_strata",side_effect=err), self.assertRaisesRegex(ValueError,"blocked"):
                app.manage_models(self.args)
        self.post.assert_not_called()

    def test_leave_local_releases_only_selected_instance(self):
        args = dict(endpoint="lm-local",host="127.0.0.1",port=1234,action="leave-local",
                    to="lm-lan",model="old",exclusive=True)
        info = dict(self.info,instances={"one":"old","two":"other"})
        self.lm.return_value = (info,"local-key")
        check = app.manage_models(args)["confirm"]
        self.assertEqual(check,[["lm-local","old","one"]])
        self.post.assert_not_called()
        self.lm.side_effect = [(info,"local-key"),(info,"local-key"),
                               (dict(self.info,instances={"two":"other"}),"local-key")]
        self.post.return_value = "one"
        self.assertTrue(app.manage_models(dict(args,approved=check))["released"])
        self.post.assert_called_once_with("127.0.0.1",1234,"local-key","unload",{"instance_id":"one"})
        self.strata.assert_not_called()

    def test_leave_local_managed_nonstandard_port(self):
        with app.db() as c:
            c.execute("INSERT INTO lm_endpoints VALUES('lm-local','127.0.0.1',5678,'')")
        self.active.return_value = "strata"
        args = dict(endpoint="lm-local",host="127.0.0.1",port=5678,action="leave-local",
                    to="strata",model="old",exclusive=True)
        app.managed.add(("lm-local","127.0.0.1",5678,"one"))
        loaded = (dict(self.info,instances={"one":"old"}),"")
        self.lm.side_effect = [loaded,loaded,(self.info,"")]
        self.post.return_value = "one"
        self.assertTrue(app.manage_models(args)["released"])
        self.post.assert_called_once_with("127.0.0.1",5678,"","unload",{"instance_id":"one"})
        self.assertFalse(app.managed)
        self.strata.assert_not_called()

    def test_leave_local_guards_and_stale_instances(self):
        args = dict(endpoint="lm-local",host="127.0.0.1",port=1234,action="leave-local",
                    to="lm-lan",model="old",exclusive=True)
        for invalid in [dict(to="strata"),dict(endpoint="lm-lan"),dict(port=5678),
                        dict(host="192.168.1.20"),dict(exclusive=False),dict(model="")]:
            with self.assertRaises(ValueError):
                app.manage_models(dict(args,**invalid))
        self.lm.assert_not_called()
        self.assertTrue(app.manage_models(args)["done"])
        self.lm.return_value=(dict(self.info,instances={"one":"old","two":"old"}),"")
        with self.assertRaisesRegex(ValueError,"複数"):
            app.manage_models(args)
        self.lm.return_value=(dict(self.info,instances={"new-id":"old"}),"")
        with self.assertRaisesRegex(ValueError,"変わり"):
            app.manage_models(dict(args,approved=[["lm-local","old","one"]]))
        refused = ValueError("offline")
        refused.__cause__ = ConnectionRefusedError()
        self.lm.side_effect=refused
        self.assertTrue(app.manage_models(args)["done"])
        self.post.assert_not_called()

    def test_no_cross_machine_unload(self):
        self.active.return_value="lm-local"
        self.assertTrue(app.manage_models(dict(self.args,endpoint="lm-local"))["done"])
        self.strata.assert_not_called()
        self.post.assert_not_called()

    def test_quick_switch_uses_native_defaults_and_reuses_loaded_target(self):
        args = dict(self.args, exclusive=False, loadNow=True, options={})
        loaded = dict(self.info, live=["new"], instances={"i1":"new"})
        self.lm.side_effect = [(self.info,""), (self.info,""), (loaded,""), (loaded,"")]
        self.post.return_value = "i1"
        self.assertTrue(app.manage_models(args)["done"])
        self.assertTrue(app.manage_models(args)["done"])
        self.post.assert_called_once()
        self.assertEqual(self.post.call_args.args[-2:], ("load", {"model":"new", "echo_load_config":True}))
        self.strata.assert_not_called()

    def test_disabled(self):
        self.assertTrue(app.manage_models(dict(self.args,exclusive=False))["done"])
        self.strata.assert_not_called()
        self.post.assert_not_called()

    def test_preflight(self):
        with self.assertRaisesRegex(ValueError,"上限"):
            app.manage_models(dict(self.args,options={"context_length":8192}))
        self.assertEqual(self.strata.call_count,1)
        self.strata.assert_called_with()
        self.post.assert_not_called()

    def test_send_to_resident_lm_during_strata_update(self):
        self.info.update(live=["new"],instances={"i1":"new"})
        self.strata.return_value.update(busy=True,live=[],instances={})
        for options in ({},{"context_length":2048}):
            reply=app.manage_models(dict(self.args,options=options))
            self.assertEqual(reply,{"done":True,"reuseInstance":"i1"})
        self.strata.assert_not_called()
        self.post.assert_not_called()
        # A reload, explicit picker action or a cold start still needs the interlock.
        for extra in ({"action":"load"},{"loadNow":True}):
            with self.assertRaisesRegex(ValueError,"処理中"):
                app.manage_models(dict(self.args,**extra))
        self.info.update(live=[],instances={})
        with self.assertRaisesRegex(ValueError,"処理中"):
            app.manage_models(self.args)
        self.post.assert_not_called()

    def test_speech_busy_allows_only_unchanged_lm(self):
        self.info.update(live=["new"],instances={"i1":"new"})
        with app.media.speech_lock:
            for endpoint in ("lm-lan","lm-local"):
                self.active.return_value=endpoint
                for exclusive in (True,False):
                    args=dict(self.args,endpoint=endpoint,exclusive=exclusive,options={"context_length":2048})
                    self.assertEqual(app.manage_models(args),{"done":True,"reuseInstance":"i1"})
            self.active.return_value="lm-lan"
            for extra in ({"loadNow":True},{"action":"unload"},{"action":"load"},
                          {"action":"leave-local"},{"approved":[]},{"from":"strata"},
                          {"endpoint":"strata","port":47832,"from":"lm-lan"}):
                with self.subTest(extra=extra), self.assertRaisesRegex(ValueError,"処理が終"):
                    app.manage_models(dict(self.args,**extra))
            for instances in ({},{"i1":"other"},{"i1":"new","i2":"other"},{"i1":"new","i2":"new"}):
                self.info.update(live=list(set(instances.values())),instances=instances)
                with self.subTest(instances=instances),self.assertRaisesRegex(ValueError,"処理が終"):
                    app.manage_models(self.args)
        self.post.assert_not_called()
        self.strata.assert_not_called()
        self.assertFalse(app.model_lock.locked())

    def test_speech_preflight_still_checks_endpoint_and_generation(self):
        self.info.update(live=["new"],instances={"i1":"new"})
        with app.media.speech_lock:
            with self.assertRaisesRegex(ValueError,"接続先"):
                app.manage_models(dict(self.args,port=1235))
            app.active["job"]=True
            with self.assertRaisesRegex(ValueError,"処理が終"):
                app.manage_models(self.args)
            app.active.clear()
            with app.model_lock,self.assertRaisesRegex(ValueError,"操作中"):
                app.manage_models(self.args)
        self.lm.assert_not_called()
        self.post.assert_not_called()

    def test_speech_starts_during_inventory(self):
        self.info.update(live=["other"],instances={"i2":"other"})
        def start_asr(*a,**k):
            app.media.speech_lock.acquire()
            self.addCleanup(app.media.speech_lock.release)
            return self.info,""
        self.lm.side_effect=start_asr
        with self.assertRaisesRegex(ValueError,"処理が終"):
            app.manage_models(self.args)
        self.strata.assert_not_called()
        self.post.assert_not_called()

    def test_reused_instance_disappeared_before_send(self):
        self.info.update(model="new",live=[],instances={})
        with self.assertRaisesRegex(ValueError,"解放または変更"):
            app.generate(dict(job="test",model="new",reuseInstance="i1"),self.fail)
        self.assertFalse(app.active)
        self.post.assert_not_called()

    def test_busy(self):
        self.strata.return_value["busy"]=True
        with self.assertRaisesRegex(ValueError,"処理中"):
            app.manage_models(self.args)
        app.active["test"]=True
        with self.assertRaisesRegex(ValueError,"処理が終わ"):
            app.manage_models(self.args)
        self.strata.assert_called_once_with()
        self.post.assert_not_called()

    def test_stale_confirmation(self):
        decision=app.manage_models(self.args)
        self.assertEqual(decision["confirm"],[["strata","old","s1"]])
        self.strata.return_value["instances"]["old"]="s2"
        with self.assertRaisesRegex(ValueError,"変わりました"):
            app.manage_models(dict(self.args,approved=decision["confirm"]))
        self.post.assert_not_called()
        self.assertTrue(all(not call.args for call in self.strata.call_args_list))

    def test_failed_release_prevents_load(self):
        args=dict(self.args,action="load")
        decision=app.manage_models(args)
        self.strata.side_effect=[self.strata.return_value,{"accepted":False}]
        with self.assertRaisesRegex(ValueError,"解放"):
            app.manage_models(dict(args,approved=decision["confirm"]))
        self.post.assert_not_called()

    def test_instance_reused_during_unload(self):
        self.info.update(live=["new"],instances={"i1":"new"})
        args=dict(self.args,action="unload",instance="i1")
        decision=app.manage_models(args)
        self.lm.side_effect=[(self.info,""),(dict(self.info,instances={"i1":"other"}),"")]
        with self.assertRaisesRegex(ValueError,"変わりました"):
            app.manage_models(dict(args,approved=decision["confirm"]))
        self.post.assert_not_called()



    def test_manual_release_checks_model_and_instance(self):
        self.active.return_value='strata'
        args=dict(endpoint='strata',port=app.endpoint("strata")[1],model='old',action='unload',instance='s1')
        with self.assertRaisesRegex(ValueError,'変わりました'):
            app.manage_models(dict(args,model="stale"))
        confirm=app.manage_models(args)["confirm"]
        self.assertEqual(confirm,[['strata','old','s1']])
        self.strata.side_effect=[self.strata.return_value,dict(accepted=True),dict(live=[],busy=False)]
        self.assertTrue(app.manage_models(dict(args,approved=confirm))['done'])
        self.assertEqual(self.strata.call_args_list[-2].args,('unload:s1',))
        self.post.assert_not_called()

    def test_unloaded_strata_requires_selection_before_releasing_lm(self):
        args=dict(self.args,endpoint='strata',model='obsolete',port=47832)
        args['from']='lm-lan'
        self.strata.return_value=dict(busy=False,models=['iq3','q4'],live=[],instances={})
        self.info.update(live=['new'],instances={'i1':'new'})
        with patch.object(app,'verify_strata',return_value={'models':[]}):
            self.assertTrue(app.manage_models(args)['selectionRequired'])
        self.strata.assert_called_once_with()
        self.post.assert_not_called()

    def test_auto_roundtrip(self):
        # Track both services and refuse overlap, including while the target is loading.
        live={'s':{},'m':{'i1':'new'}}
        def snapshot():
            return dict(busy=False,models=['old'],live=list(live['s']),instances=live['s'].copy())
        def strata(command='list'):
            if command=='list':
                return snapshot()
            if command=='load:old':
                self.assertFalse(live['m'])
                live['s']['old']='s1'
            else:
                self.assertEqual(command,'unload:s1')
                live['s'].clear()
            return dict(accepted=True)
        def post(*args):
            op,body=args[-2:]
            if op=='unload':
                iid=next(iter(live['m']))
                self.assertEqual(body,{'instance_id':iid})
                live['m'].clear()
                return iid
            self.assertFalse(live['s'])
            self.assertEqual(body['model'],'new')
            live['m']['i2']='new'
            return 'i2'
        self.strata.side_effect=strata
        self.post.side_effect=post
        self.lm.side_effect=lambda *a,**kw:(dict(self.info,live=list(live['m'].values()),instances=live['m'].copy()),'')
        with patch.object(app,'verify_strata',side_effect=lambda _: {'models':list(live['s'])}):
            go=dict(self.args,endpoint='strata',model='old',port=app.endpoint('strata')[1])
            go['from']='lm-lan'
            first=app.manage_models(go)
            self.assertEqual(first['confirm'],[['lm-lan','new','i1']])
            self.assertTrue(app.manage_models(dict(go,approved=first['confirm']))['done'])
            self.active.return_value='strata'
            back=dict(self.args)
            back['from']='strata'
            self.assertTrue(app.manage_models(back)['done'])
            self.assertEqual(live,{'s':{},'m':{'i2':'new'}})
            self.active.return_value='lm-lan'
            self.assertTrue(app.manage_models(go)['done'])
            self.assertEqual(live,{'s':{'old':'s1'},'m':{}})

    def test_multiple_instances_require_confirmation(self):
        self.strata.return_value.update(live=[],instances={})
        self.info.update(live=['other'],instances={'a':'other','b':'other'})
        self.assertEqual(len(app.manage_models(self.args)['confirm']),2)
        self.post.assert_not_called()

    def test_different_remote_pc(self):
        with app.db() as c:
            c.execute("UPDATE lm_endpoints SET host='192.168.1.21'")
        self.assertTrue(app.manage_models(self.args)['done'])
        self.strata.assert_not_called()
        self.post.assert_not_called()

    def test_local_pair(self):
        with app.db() as c:
            c.execute("UPDATE config SET host='127.0.0.1',port=47831")
        self.active.return_value='lm-local'
        self.assertEqual(app.manage_models(dict(self.args,endpoint='lm-local'))['confirm'],[['strata','old','s1']])
        self.post.assert_not_called()

if __name__=="__main__":
    unittest.main()
