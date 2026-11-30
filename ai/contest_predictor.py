"""Reuse loaded lesion specialists with spatially aligned three-view maps."""
import os
import numpy as np
from fastapi import HTTPException
from contest_bridge import memory_gate
KEYS=('MA','HE','EX','SE','IRMA','NV')


def loaded_predictor(get_models, gate=memory_gate):
    def predict(image,version):
        import cv2
        expected=os.getenv('LESION_MODEL_VERSION','lesion-v0')
        if version!=expected:
            raise HTTPException(409,'Requested lesion checkpoint is not loaded')
        models=get_models()
        if models is None or not models.loaded:
            raise HTTPException(503,'Lesion specialists are unavailable')
        # The original specialists use raw RGB rather than grader CLAHE.
        rgb=np.asarray(image)
        gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
        yy,xx=np.where(gray>7)
        if not len(xx):raise HTTPException(422,'Image has no retinal field')
        x0,x1=int(xx.min()),int(xx.max())+1;y0,y1=int(yy.min()),int(yy.max())+1
        crop=rgb[y0:y1,x0:x1]
        views=[]
        for flip in (None,1,0):
            gate()
            raw=models.predict(np.ascontiguousarray(crop if flip is None else np.flip(crop,axis=flip)))
            maps={key:(p if flip is None else np.flip(p,axis=flip)) for key,p in raw.items()}
            views.append(maps)
        available=set(views[0])
        shape=(min(512,crop.shape[1]),min(512,crop.shape[0]))
        p=np.zeros((6,shape[1],shape[0]),dtype='float32');var=np.zeros_like(p)
        for i,key in enumerate(KEYS):
            if key not in available:continue
            stack=np.stack([cv2.resize(v[key],shape,interpolation=cv2.INTER_LINEAR) for v in views])
            p[i]=stack.mean(axis=0);var[i]=stack.var(axis=0)
        return dict(rgb=cv2.resize(crop,shape,interpolation=cv2.INTER_AREA),p=p,var=var,
            image_size=list(image.size),map_box=[x0,y0,x1,y1],anatomy={},calibrated=False,available_keys=sorted(available))
    return predict
