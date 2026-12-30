"""Small CPU output-LoRA experiment for a frozen, already-local Standard 4B.

Non-selected vocabulary rows remain exactly zero in B. Their *full* softmax
normalizer is computed once in blocks, not approximated by a sampled vocabulary.
No model Hub, microphone, database or cloud trainer is used.
"""
from pathlib import Path
import argparse
import json
import math
import numpy as np
import gguf

from .head import load_head,save_lora
from .features import extract,signature
from core.config import digest

def write(path,info):
    path.write_text(json.dumps(info,ensure_ascii=False,indent=2),"utf8")

def stack(work):
    entries=json.loads((work/"index.json").read_text("utf8"))
    x,y,owner,primary,pairs=[],[],[],[],[]
    lookup={}
    for idx,item in enumerate(entries):
        p=work/"features"/item["file"]
        if digest(p)!=item["sha256"]:
            raise ValueError("Feature mismatch")
        with np.load(p,allow_pickle=False) as clip:
            assert clip["x"].shape==(item["lossTokens"],2560)
            x.append(clip["x"])
            y.append(clip["y"])
            owner.extend([idx]*len(y[-1]))
        primary.append(item["kind"]=="chosen")
        if primary[-1]:
            lookup[item["id"]]=idx
        else:
            pairs.append((lookup[item["id"]],idx))
    return (np.concatenate(x),np.concatenate(y),np.asarray(owner),np.asarray(primary),
            np.array(pairs,dtype=np.int32))

def backbone(model,x,active,block=2048):
    """Float32 reference projection of Q6_K, with a separate fixed log-partition for all untouched tokens."""
    reader,t=load_head(model)
    base=np.empty((len(x),len(active)),np.float32)
    tail=np.full(len(x),-np.inf,dtype=np.float64)
    for start in range(0,len(t.data),block):
        stop=min(start+block,len(t.data))
        weights=gguf.quants.dequantize(t.data[start:stop],t.tensor_type)
        unscaled=x@weights.T
        a,b=np.searchsorted(active,[start,stop])
        if b>a:
            cols=active[a:b]-start
            base[:,a:b]=unscaled[:,cols]
            unscaled[:,cols]=-np.inf
        high=unscaled.max(axis=1)
        if not np.isfinite(high).all():
            raise ArithmeticError("A projection block has no tail")
        unscaled-=high[:,None]
        np.exp(unscaled,out=unscaled)
        tail=np.logaddexp(tail,high+np.log(unscaled.sum(axis=1,dtype=np.float64)))
        if stop>=len(t.data) or start%(block*20)==0:
            print("Output rows",stop,len(t.data),flush=True)
    if not np.isfinite(base).all() or not np.isfinite(tail).all():
        raise ArithmeticError("Non-finite projection")
    return base,tail.astype(np.float32)

def likelihood(logits,tail,labels):
    high=np.maximum(tail,np.max(logits,axis=1))
    numer=np.exp(logits-high[:,None])
    denom=np.sum(numer,axis=1)+np.exp(tail-high)
    ll=logits[np.arange(len(logits)),labels]-high-np.log(denom)
    return ll,numer/denom[:,None]

def objective(scores,primary,pairs,ref=None,beta=.20):
    """Mean sequence preference loss and d(loss)/d(sequence log probability)."""
    plus,minus=pairs.T
    diff=(scores[plus]-scores[minus])-(ref[plus]-ref[minus])
    loss=np.logaddexp(0.,-beta*diff).mean()
    weight=-beta/len(pairs)/(1.+np.exp(np.clip(beta*diff,-65,65)))
    grad=np.zeros(len(primary),np.float32)
    np.add.at(grad,plus,weight)
    np.add.at(grad,minus,-weight)
    return float(loss),grad

def completion_weights(owner, primary):
    """Balance the influence of long and short replies without overweighting one-token turns."""
    lengths=np.bincount(owner,minlength=len(primary))
    weights=primary[owner].astype(np.float32)/np.sqrt(lengths[owner].astype(np.float32))
    return weights/weights.sum()


def fit(model,work,stage):
    if json.loads((work/"inputs.json").read_text("utf8"))!=signature(model):
        raise ValueError("Frozen feature inputs no longer match")
    destination=work/"adapters"
    destination.mkdir(exist_ok=True)
    if (destination/(stage+".gguf")).exists():
        raise FileExistsError("Use a fresh workspace to preserve completed checkpoints")
    x,y,owner,primary,pairs=stack(work)
    if len(pairs)==0 or not any(primary):
        raise ValueError("Both a positive sample and a contrast are required")
    active,labels=np.unique(y,return_inverse=True)
    labels=labels.reshape(-1)
    chosen=primary[owner]
    rank=8
    scale=float(np.sqrt(np.mean(x*x)))
    features=x/scale
    cache=work/"partition.npz"
    if not cache.exists():
        base,tail=backbone(model,x,active)
        with (work/"partition.part").open("wb") as fh:
            np.savez(fh,base=base,tail=tail,ids=active,index=digest(work/"index.json"))
        (work/"partition.part").replace(cache)
    with np.load(cache,allow_pickle=False) as saved:
        if not np.array_equal(saved['ids'],active) or str(saved['index'])!=digest(work/"index.json"):
            raise ValueError("Logit cache mismatch")
        base=saved["base"]
        tail=saved["tail"]
    if stage=="sft":
        rng=np.random.default_rng(1945)
        a=(rng.standard_normal((rank,features.shape[1]))/math.sqrt(features.shape[1])).astype(np.float32)
        b=np.zeros((len(active),rank),np.float32)
        # Early stopping chosen from training-only drift before any evaluation.
        steps=4
        rates=(.0014,.015)
        weights=completion_weights(owner,primary)
        # Distil a small share of the frozen model's distribution, including
        # the fixed, inactive vocabulary through the full normalizer.
        anchor=likelihood(base,tail,labels)[1]
        blend=.18
    elif stage=="dpo":
        # Start and reference the exact scaled fp16 coefficients written for SFT.
        with np.load(destination/"sft-state.npz",allow_pickle=False) as saved:
            if not np.array_equal(active,saved["active"]) or saved["digest"].item()!=digest(destination/"sft.gguf"):
                raise ValueError("SFT reference mismatch")
            a=saved["a"].astype(np.float32)*scale
            b=saved["b"].astype(np.float32)
        steps=3
        rates=(.00042,.005)
    else:
        raise ValueError("Unexpected training stage")
    params=(a,b)
    mu=[np.zeros_like(p) for p in params]
    nu=[np.zeros_like(p) for p in params]
    def evaluate():
        projection=features@a.T
        delta=projection@b.T
        ll,prob=likelihood(base+delta,tail,labels)
        seq=np.bincount(owner,weights=ll,minlength=len(primary))
        return projection,delta,ll,prob,seq
    ref=evaluate()[-1].copy()
    curve=[]
    reference_ce=None
    for step in range(steps+1):
        projection,delta,ll,prob,sequence=evaluate()
        ce=float(-np.mean(ll[chosen]))
        if reference_ce is None:
            reference_ce=ce
        pref_loss,grad=objective(sequence,primary,pairs,ref)
        pos,neg=pairs.T
        metric=dict(step=step,completion_nll=ce,pair_loss=pref_loss,mean_margin=float(
            (sequence[pos]-sequence[neg]).mean()),preferred=int(np.sum(sequence[pos]>sequence[neg])),
            delta_rms=float(np.sqrt(np.mean(delta**2))),delta_max=float(np.max(np.abs(delta))))
        if not np.isfinite(list(metric.values())).all():
            raise ArithmeticError("Non-finite training objective")
        curve.append(metric)
        if step==steps:
            break
        if stage=="sft":
            dz=prob-blend*anchor
            dz[np.arange(len(labels)),labels]-=1.-blend
            dz*=weights[:,None]
        else:
            dz=-prob
            dz[np.arange(len(labels)),labels]+=1
            dz*=grad[owner,None]
        da=(dz@b).T@features
        db=dz.T@projection
        for d,(param,gradient,rate) in enumerate(zip(params,(da,db),rates)):
            mu[d]*=.9
            mu[d]+=.1*gradient
            nu[d]*=.999
            nu[d]+=.001*(gradient*gradient)
            m=mu[d]/(1-.9**(step+1))
            v=nu[d]/(1-.999**(step+1))
            param-=rate*(.25+.75*math.cos(step*math.pi/(steps*2))**2)*m/(np.sqrt(v)+1e-8)
    path=destination/(stage+".gguf")
    save_lora(path,a/scale,b,active)
    np.savez(destination/(stage+"-state.npz"),a=(a/scale).astype(np.float16),b=b.astype(np.float16),
             active=active,digest=digest(path))
    report=dict(stage=stage,scope="training samples only",base=digest(model),adapter=digest(path),
                rank=rank,alpha=rank,primary=int(sum(primary)),pairs=len(pairs),
                positive_tokens=int(chosen.sum()),total_tokens=len(labels),trained_vocab=len(active),
                full_vocab=248320,output_dtype="f16",method="frozen GGUF hidden states, Q6_K float32 projection",
                seed=1945,lr=list(rates),curve=curve)
    if stage=="sft":
        report.update(anchor=blend,weighting="inverse_sqrt_length",trainer=digest(Path(__file__)))
    if stage=="dpo":
        report.update(beta=.20,reference=digest(destination/"sft.gguf"))
    write(destination/(stage+".json"),report)
    print(stage,report["primary"],len(pairs),report["positive_tokens"],len(active),flush=True)
    print("start",curve[0],"end",curve[-1],flush=True)

def main():
    p=argparse.ArgumentParser(description="Explicit local output-LoRA training for Standard only")
    p.add_argument("model",type=Path)
    p.add_argument("work",type=Path)
    p.add_argument("stage",choices=("features","sft","dpo"))
    args=p.parse_args()
    model=args.model.resolve(strict=True)
    work=args.work.resolve()
    if args.stage=="features":
        extract(model,work)
    else:
        fit(model,work,args.stage)
if __name__=="__main__":
    main()
