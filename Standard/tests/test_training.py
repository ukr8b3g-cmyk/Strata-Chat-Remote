"""Numerical checks for the optional trainer. Requires a separate numpy + gguf environment."""
import importlib.util
import unittest

available=all(importlib.util.find_spec(x) is not None for x in ("numpy","gguf"))

@unittest.skipUnless(available,"Optional offline training environment only")
class Objective(unittest.TestCase):
    def test_sft_controls_completion_length(self):
        import numpy as np
        from optional.training.fit import completion_weights
        w=completion_weights(np.array([0,1,1,1,1,2,2]),np.array([True,True,False]))
        np.testing.assert_allclose(w,[1/3,1/6,1/6,1/6,1/6,0,0])

    def test_soft_targets_with_inactive_tail(self):
        import numpy as np
        from optional.training.fit import likelihood
        base=np.array([[.3,-.5,.7]])
        tail=np.array([.9])
        labels=np.array([2])
        prior=likelihood(base,tail,labels)[1]
        z=base+np.array([[.14,.08,-.03]])
        desired=.18*prior
        desired[0,2]+=.82
        def loss(x):
            return np.logaddexp.reduce(np.append(x,tail))-(x*desired).sum()
        grad=likelihood(z,tail,labels)[1]-desired
        for i,d in enumerate(np.eye(3)*1e-5):
            self.assertAlmostEqual(grad[0,i],(loss(z+d)-loss(z-d))/2e-5,places=6)

    def test_tail_is_exact(self):
        import numpy as np
        from optional.training.fit import likelihood
        rng=np.random.default_rng(135)
        base=rng.normal(size=(5,17))
        trainable=[0,4,7,10]
        head=base[:,trainable]
        labels=np.array([1,0,3,1,0])
        outside=np.delete(base,trainable,axis=1)
        change=rng.normal(size=(5,4))*.3
        ll,p=likelihood(head+change,np.logaddexp.reduce(outside,axis=1),labels)
        base[:,trainable]+=change
        full=np.exp(base)
        full/=full.sum(axis=1,keepdims=True)
        np.testing.assert_allclose(p,full[:,trainable],rtol=1e-7)
        np.testing.assert_allclose(ll,np.log(full[:,trainable][np.arange(5),labels]),rtol=1e-7)

    def test_dpo_derivative(self):
        import numpy as np
        from optional.training.fit import objective
        scores=np.array([-1.,-3.,-6.,-4.,-5.])
        ref=np.array([-1.,-2.,-3.,-4.,-5.])
        pairs=np.array([[0,1],[2,4]])
        masks=np.array([True,False,True,True,False])
        calc=lambda y:objective(y,masks,pairs,ref)
        _,g=calc(scores)
        self.assertEqual(g[3],0.)
        self.assertLess(g[0],0.)
        self.assertGreater(g[1],0.)
        h=1.e-5
        for i in range(len(g)):
            d=h*np.eye(len(scores))[i]
            actual=(calc(scores+d)[0]-calc(scores-d)[0])/(2*h)
            self.assertAlmostEqual(actual,float(g[i]),places=6)
        self.assertAlmostEqual(calc(ref)[0],float(np.log(2.)),places=7)

    def test_corpus_never_reads_app_history(self):
        from optional.training.features import get_rows,instruction
        rows=get_rows()
        self.assertTrue(any(r.get("rejected") for r in rows))
        for r in rows:
            msgs=instruction(r)
            if msgs:
                self.assertEqual(msgs[-1]["role"],"user")
                self.assertNotIn("rejected",msgs[-1])

    def test_training_does_not_inherit_machine_time(self):
        from core.config import TUNING
        from optional.training.features import instruction
        import copy
        initial=copy.deepcopy(TUNING)
        row={"prompt":[{"role":"user","content":"今の時刻を教えて。"}]}
        messages=instruction(row)
        self.assertTrue(messages)
        self.assertNotIn("今回の基準はこのPCの",str(messages))
        self.assertEqual(initial,TUNING)

    def test_checkpoint_binds_all_three_files(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        import json
        from optional.training.evaluate import checkpoint, digest, standalone
        with TemporaryDirectory() as workspace:
            work=Path(workspace)
            d=work/"adapters"
            d.mkdir()
            for stage in ("sft","dpo"):
                weights=d/(stage+".gguf")
                weights.write_bytes(stage.encode())
                info=dict(stage=stage,base=standalone.ASSETS["standardLLM"]["sha"],
                          adapter=digest(weights),reference=digest(d/"sft.gguf"))
                (d/(stage+".json")).write_text(json.dumps(info),"utf8")
                self.assertEqual(checkpoint(work,stage),weights)
            with self.assertRaises(ValueError):
                checkpoint(work,"../other")
            for field in ("base","reference","adapter","stage"):
                (d/"dpo.json").write_text(json.dumps(dict(info,**{field:"wrong"})),"utf8")
                with self.assertRaises(ValueError):
                    checkpoint(work,"dpo")
            (d/"dpo.json").write_text(json.dumps(info),"utf8")
            (d/"sft.gguf").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                checkpoint(work,"dpo")
            self.assertIsNone(checkpoint(work,"base"))

    def test_test_server_restores_normal_launcher(self):
        from pathlib import Path
        from optional.training.evaluate import launch_with, standalone
        normal=standalone.launch_arguments
        with self.assertRaisesRegex(ValueError,"Unexpected trial model"):
            with launch_with("trial.gguf",Path("derived.gguf")):
                standalone.launch_arguments("server","different.gguf","model",1,{})
        self.assertIs(standalone.launch_arguments,normal)
