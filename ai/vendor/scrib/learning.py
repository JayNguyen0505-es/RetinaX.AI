"""Sparse partial BCE, previous-model distillation, L2-SP and source replay.

Only a linear residual adapter over frozen image/probability features is fitted.
An eight-parameter head per class makes gradient audits exact and CPU-friendly.
"""
import numpy as np
from scipy.special import expit,logit
from .core import image_features,adapter_predict

def sample_pixels(case,labels,key,cap,rng):
    mask=labels>=0
    idx=np.flatnonzero(mask)
    if len(idx)>cap:idx=rng.choice(idx,cap,replace=False)
    if not len(idx):return None
    feat=image_features(case['rgb'],case['p'][key]).reshape(-1,8)[idx]
    return feat,logit(np.clip(case['p'][key].ravel()[idx],1e-5,1-1e-5)),labels.ravel()[idx].astype('float32')

def gradient(weights,batch):
    if batch is None:return np.zeros_like(weights)
    x,z,y=batch
    return x.T@(expit(z+x@weights)-y)/len(y)

def cosine(a,b):
    return float(a@b/(np.linalg.norm(a)*np.linalg.norm(b)+1e-12))

def train_adapter(previous,batches,replay,unscribbled,rng,guarded=True,steps=100,lr=.2):
    weights=previous.copy()
    if not batches:return weights
    for step in range(steps):
        batch=batches[int(rng.integers(len(batches)))]
        grad=gradient(weights,batch)
        if guarded:
            # L2-SP: keep the new head near its previous value.
            grad+=.05*(weights-previous)
            if replay:
                grad+=.5*gradient(weights,replay[step%len(replay)])
            if unscribbled:
                # Soft previous-model targets on unannotated pixels; no hard pseudo-labels.
                x,z,_=unscribbled[step%len(unscribbled)]
                teacher=expit(z+x@previous)
                grad+=.5*(x.T@(expit(z+x@weights)-teacher)/len(z))
        weights-=lr*np.clip(grad,-2,2)
    return weights.astype('float32')

def uniform_batch(case,key,rng,n=1024,truth=True,exclude=None):
    support=case['fov'].astype(bool)
    if exclude is not None:support&=~exclude
    ids=np.flatnonzero(support)
    if not len(ids):return None
    # Uniform FOV sample preserves natural lesion prevalence for distillation.
    if truth:
        positives=np.flatnonzero((case['truth'][key]>0)&support)
        chosen_pos=rng.choice(positives,min(n//4,len(positives)),replace=False) if len(positives) else []
        ids=np.r_[chosen_pos,rng.choice(ids,min(n-len(chosen_pos),len(ids)),replace=False)].astype(int)
    else:ids=rng.choice(ids,min(n,len(ids)),replace=False)
    x=image_features(case['rgb'],case['p'][key]).reshape(-1,8)[ids]
    p=case['p'][key].ravel()[ids]
    y=case['truth'][key].ravel()[ids] if truth else p
    return x,logit(np.clip(p,1e-5,1-1e-5)),y.astype('float32')
