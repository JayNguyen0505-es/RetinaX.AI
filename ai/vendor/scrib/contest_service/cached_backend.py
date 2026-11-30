"""Real CPU adapter trainer over offline frozen-detector caches.

Call after pipeline inference. It reads only declared train feedback, source
replay and source/APTOS anchors. It cannot promote models or fit the grader.
"""
import json
from pathlib import Path
import numpy as np
from .service import APIError,CacheBackend,ROOT
from ..core import CLASSES,TOLERANCE,adapter_predict,image_features,scribble_mask
from ..learning import sample_pixels,uniform_batch,train_adapter

class CachedResearchBackend(CacheBackend):
    def __init__(self,*,rows,case_loader,evaluator,metric_fn,state_root=None):
        self.state_root=Path(state_root or ROOT/'source-adapters').resolve()
        self.state_root.mkdir(parents=True,exist_ok=True)
        # Deployment inputs are explicit; experimental manifests are never imported.
        self.rows=[dict(row) for row in rows]
        allowed={'fgadr','aptos','eyepacs','clinic-consented'}
        for row in self.rows:
            source=str(row.get('source','')).lower()
            if source not in allowed:
                raise ValueError('source-only cache policy rejects unknown or external-test datasets')
            if row.get('role') in ('feedback','replay') and row.get('split')!='train':
                raise ValueError('feedback and replay must use a declared train split')
        self.load_case=case_loader
        self.evaluate=evaluator
        self.canary_metrics=metric_fn
        self.by_id={r['id']:r for r in self.rows}
        if len(self.by_id)!=len(self.rows):raise ValueError('ambiguous case ids')
        super().__init__(self.load,self.fit)
    def weights(self,version):
        if version=='lesion-v0':return np.zeros((3,8),'float32')
        if not version.startswith('lesion-v') or not version[8:].isdigit():raise APIError(400,'invalid model version')
        file=self.state_root/(version+'.npz')
        if not file.exists():raise APIError(404,'model artifact missing')
        with np.load(file) as a:return a['weights'].copy()
    def load(self,case_id,version):
        if case_id not in self.by_id:raise APIError(404,'unknown case')
        c=self.load_case(self.by_id[case_id]);weights=self.weights(version)
        for k in range(3):c['p'][k]=adapter_predict(c['p'][k],image_features(c['rgb'],c['p'][k]),weights[k])
        c['map_box']=[0,0,*c['image_size'].tolist()]
        c['image_size']=c['image_size'].tolist()
        c['anatomy']={'outside':c['fov']==0,'disc':c['disc']>0}
        if c['vessel'] is not None:c['anatomy']['vessel']=c['vessel']
        c['calibrated']=False
        return c
    def fit(self,feedback,parent,version):
        previous=self.weights(parent);rng=np.random.default_rng(20261129)
        batches=[[] for _ in range(3)];replay=[[] for _ in range(3)];distill=[[] for _ in range(3)]
        for f in feedback:
            row=self.by_id.get(f['case_id'])
            if row is None or row['role']!='feedback' or row['split']!='train':
                raise APIError(409,'research training requires a declared TRAIN feedback case')
            c=self.load_case(row)
            has_pixels=False
            for k in range(3):
                if not c['available'][k]:continue
                labels=scribble_mask(f.get('scribbles',[]),CLASSES[k],c['p'].shape[-2:],c['image_size'])
                batch=sample_pixels(c,labels,k,4096,rng)
                if batch is not None:
                    has_pixels=True
                    batches[k].append(batch);distill[k].append(uniform_batch(c,k,rng,truth=False,n=1024,exclude=labels>=0))
            if not has_pixels:
                raise APIError(409,'feedback has no supported MA/HE/EX training pixels')
        for row in self.rows:
            if row['role']!='replay':continue
            c=self.load_case(row)
            for k in range(3):
                if c['available'][k]:replay[k].append(uniform_batch(c,k,rng,n=512))
        candidate=np.stack([train_adapter(previous[k],batches[k],replay[k],distill[k],rng,True) for k in range(3)])
        anchors=[r for r in self.rows if r['role'] in ('anchor','healthy_anchor')]
        old=self.canary_metrics(self.evaluate(anchors,previous,canary=True))
        new=self.canary_metrics(self.evaluate(anchors,candidate,canary=True))
        # Immutable initial canary prevents cumulative tolerance drift across versions.
        initial=self.canary_metrics(self.evaluate(anchors,np.zeros_like(previous),canary=True))
        old={k:max(old[k],initial[k]) for k in old}
        artifact=self.state_root/(version+'.npz');tmp=artifact.with_suffix('.tmp.npz')
        np.savez_compressed(tmp,weights=candidate,parent_weights=previous);tmp.replace(artifact)
        return dict(anchor_metrics=new,previous_metrics=old,tolerance=TOLERANCE,artifact=str(artifact))
