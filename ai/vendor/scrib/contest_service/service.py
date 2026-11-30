"""Dependency-light WSGI service implementing CONTRACT_contest_v2.

RX2 can mount create_app() with Starlette WSGIMiddleware. No socket is opened
on import. Real case loading and training are injected, fail-closed interfaces.
"""
from __future__ import annotations
import copy
import hashlib
import hmac
import json
import os
import re
import sqlite3
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import cv2
import numpy as np
from ..core import (CLASSES,TOLERANCE,canary_pass,feedback_signals,grid_regions,
                    local_refine,png64,scribble_mask,uncertainty,binary)

ROOT=Path(os.environ.get('CONTEST_STATE_ROOT', Path(__file__).resolve().parents[3]/'contest-state')).resolve()

def now():
    return datetime.now(timezone.utc).isoformat()

class APIError(Exception):
    def __init__(self, status, message):
        self.status,self.message=status,message

class FakeBackend:
    """Explicit synthetic CPU fixtures. Outputs are never research results."""
    fake=True
    def case(self, case_id, version):
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,120}',case_id):
            raise APIError(400,'invalid case_id')
        rng=np.random.default_rng(int(hashlib.sha256(case_id.encode()).hexdigest()[:8],16))
        rgb=rng.integers(20,200,(64,96,3),dtype='uint8')
        p=np.zeros((6,64,96),'float32')+.03
        p[:,20:28,30:38]=.75
        return dict(rgb=rgb,p=p,var=p*(1-p)*.05,disagreement=np.zeros_like(p),
                    image_size=[960,640],map_box=[0,0,960,640],anatomy={},calibrated=False)
    def train(self,feedback,parent,version):
        # A fake training completion exercises registry lifecycle only.
        baseline={'MA_f1':.5,'HE_f1':.5,'EX_f1':.5,'aptos_specificity':.98}
        return dict(anchor_metrics=baseline,previous_metrics=baseline,tolerance=TOLERANCE,
                    artifact=None,fake_model=True)

class CacheBackend:
    fake=False
    def __init__(self,case_loader,trainer=None):
        self.loader,self.trainer=case_loader,trainer
    def case(self,case_id,version):
        return self.loader(case_id,version)
    def train(self,*args):
        if self.trainer is None:
            raise APIError(503,'production trainer not configured')
        return self.trainer(*args)

class Service:
    def __init__(self,root=None,backend=None,admin_token=None,retrain_enabled=False):
        self.root=Path(root or ROOT/'scrib').resolve()
        self.root.mkdir(parents=True,exist_ok=True)
        self.backend=backend
        self.token=admin_token or os.environ.get('SCRIB_ADMIN_TOKEN')
        self.retrain_enabled=retrain_enabled
        self.lock=threading.RLock()
        self.pool=ThreadPoolExecutor(max_workers=1,thread_name_prefix='scrib-retrain')
        self.db=sqlite3.connect(self.root/'registry.sqlite',check_same_thread=False)
        self.db.execute('PRAGMA journal_mode=WAL')
        for name in ('versions','jobs','feedback','audit'):
            self.db.execute(f'CREATE TABLE IF NOT EXISTS {name} (id TEXT PRIMARY KEY, data TEXT NOT NULL)')
        if not self.all('versions'):
            self.put('versions','lesion-v0',dict(version='lesion-v0',created_at=now(),parent=None,
                trained_on_feedback_ids=[],canary=dict(anchor_metrics={},passed=False,tolerance=TOLERANCE),status='active'))
    def close(self):
        self.pool.shutdown(wait=True)
        self.db.close()
    def all(self,table):
        with self.lock:
            return [json.loads(r[0]) for r in self.db.execute(f'SELECT data FROM {table} ORDER BY rowid')]
    def get(self,table,key):
        with self.lock:
            row=self.db.execute(f'SELECT data FROM {table} WHERE id=?',(key,)).fetchone()
            if row is None:
                raise APIError(404,f'unknown {table} item')
            return json.loads(row[0])
    def put(self,table,key,data):
        with self.lock,self.db:
            self.db.execute(f'INSERT OR REPLACE INTO {table} VALUES (?,?)',(key,json.dumps(data,allow_nan=False)))
    def audit(self,action,details):
        self.put('audit',str(uuid.uuid4()),dict(time=now(),action=action,**details))
    def active(self):
        return next(v['version'] for v in self.all('versions') if v['status']=='active')
    def admin(self,auth):
        expected='Bearer '+self.token if self.token else ''
        if not expected or not hmac.compare_digest(auth or '',expected):
            raise APIError(403,'explicit administrator authorization required')
    def case(self,case_id,version):
        self.get('versions',version)
        if self.backend is None:
            raise APIError(503,'case backend not configured')
        return self.backend.case(case_id,version)
    def maps(self,case_id,version):
        case=self.case(case_id,version)
        response=dict(model_version=version,method='tta+ensemble+entropy',
                      calibrated=bool(case.get('calibrated',False)),per_class={},review_queue=[],
                      fake_model=bool(self.backend.fake))
        x0,y0,x1,y1=case['map_box']; h,w=case['p'].shape[-2:]
        queue=[]
        for i,key in enumerate(CLASSES):
            if key not in case.get('model_available',CLASSES):
                response['per_class'][key]=dict(map_png_b64=png64(np.zeros(case['p'].shape[-2:])),map_box=case['map_box'],regions=[],available=False)
                continue
            p=case['p'][i]; dis=case.get('disagreement')
            u=uncertainty(p,case['var'][i],None if dis is None else dis[i])
            regions=[]
            for j,reg in enumerate(grid_regions(p,u,cut=.3 if key=='MA' else .7)):
                x,y,xx,yy=reg.pop('box')
                rid=f'{case_id}:{version}:{key}:{j}'
                polygon=[[x0+x*(x1-x0)/w,y0+y*(y1-y0)/h],
                         [x0+xx*(x1-x0)/w,y0+y*(y1-y0)/h],
                         [x0+xx*(x1-x0)/w,y0+yy*(y1-y0)/h],
                         [x0+x*(x1-x0)/w,y0+yy*(y1-y0)/h]]
                regions.append(dict(id=rid,polygon=polygon,**reg)); queue.append((reg['score'],rid))
            response['per_class'][key]=dict(map_png_b64=png64(u),map_box=case['map_box'],regions=regions)
        response['review_queue']=[r for _,r in sorted(queue,reverse=True)]
        return response
    def labels(self,case,strokes,key):
        # Rasterization is over the crop, including nonzero origins.
        x0,y0,x1,y1=case['map_box']
        ow,oh=case['image_size']
        transformed=copy.deepcopy(strokes)
        for s in transformed:
            for pt in s.get('points',[]):
                if len(pt)!=2 or not(0<=pt[0]<ow and 0<=pt[1]<oh):
                    raise APIError(400,'scribble point outside image')
                pt[0]-=x0;pt[1]-=y0
        return scribble_mask(transformed,key,case['p'].shape[-2:],(x1-x0,y1-y0))
    def validate(self,feedback):
        reviewer=feedback.get('reviewer_id','')
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',reviewer):
            raise APIError(400,'pseudonymous reviewer_id required')
        version=feedback.get('model_version',self.active())
        case=self.case(feedback['case_id'],version)
        results=[]
        for i,key in enumerate(CLASSES):
            labels=self.labels(case,feedback.get('scribbles',[]),key)
            if (labels>=0).any():
                # Reliability must be supplied by trusted backend anchor reviews.
                rel=case.get('annotator_reliability',{}).get(reviewer,.8)
                results.append(feedback_signals(case['p'][i],labels,case.get('anatomy',{}),rel))
        reasons=sorted({r for x in results for r in x['reasons']})
        if feedback.get('decisions'):
            reasons.append('needs_second_review') # polygon/retype decisions require adjudication before training
        if not results:
            reasons.append('needs_second_review')
        return dict(status='quarantined' if reasons else 'validated',reasons=sorted(set(reasons)),
                    scores={'per_class':[x['scores'] for x in results],
                            'anatomy_available':sorted(case.get('anatomy',{})),
                            'reliability_source':'trusted_anchors' if case.get('annotator_reliability') else 'prior_only'})
    def refine(self,body):
        version=body['model_version'];case=self.case(body['case_id'],version)
        lesions=[]
        x0,y0,x1,y1=case['map_box'];h,w=case['p'].shape[-2:]
        for i,key in enumerate(CLASSES):
            label=self.labels(case,body.get('scribbles',[]),key)
            pp=local_refine(case['rgb'],case['p'][i],label)
            mask=binary(pp,.3 if key=='MA' else .7)
            contours,_=cv2.findContours(mask.astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
            polygons=[]
            for c in contours:
                xy=c[:,0,:].astype(float);xy[:,0]=x0+xy[:,0]*(x1-x0)/w;xy[:,1]=y0+xy[:,1]*(y1-y0)/h
                polygons.append(xy.tolist())
            labels_text={'MA':'Microaneurysms','HE':'Hemorrhages','EX':'Hard exudates','SE':'Soft exudates','IRMA':'IRMA','NV':'Neovascularization'}
            assessed=key in case.get('model_available',CLASSES) or (label>=0).any()
            lesions.append(dict(key=key,label=labels_text[key],reliability='unmeasured',state=('found' if polygons else 'none') if assessed else 'not_assessed',count=len(polygons),
                                polygons=polygons,polygon_quadrants=[0]*len(polygons),
                                region_ids=[f'{key}-{j}' for j in range(len(polygons))]))
        for decision in body.get('decisions',[]):
            action=decision.get('action')
            if action not in ('confirm','reject','retype','add'):
                raise APIError(400,'invalid decision action')
            found=None
            for entry in lesions:
                if decision.get('lesion_id') in entry['region_ids']:
                    found=(entry,entry['region_ids'].index(decision['lesion_id']))
            if action!='add' and found is None:
                raise APIError(400,'unknown lesion_id')
            polygon=decision.get('polygon') or (found[0]['polygons'][found[1]] if found else None)
            if action in ('add','retype'):
                new_type=decision.get('new_type')
                if new_type not in CLASSES or not polygon or len(polygon)<3:
                    raise APIError(400,'new_type and valid polygon required')
                if any(len(pt)!=2 or not np.isfinite(pt).all() or not(0<=pt[0]<case['image_size'][0] and 0<=pt[1]<case['image_size'][1]) for pt in polygon):
                    raise APIError(400,'invalid decision polygon')
                entry=next(e for e in lesions if e['key']==new_type)
                entry['polygons'].append(polygon);entry['polygon_quadrants'].append(0);entry['region_ids'].append(str(uuid.uuid4()))
            if action in ('reject','retype'):
                entry,j=found
                for field in ('polygons','polygon_quadrants','region_ids'):
                    entry[field].pop(j)
        for entry in lesions:
            entry['count']=len(entry['polygons'])
            if entry['count']:entry['state']='found'
            elif entry['state']!='not_assessed':entry['state']='none'
        return dict(lesions=dict(assessed=True,reason=None,classes=lesions),refined=True,global_model_changed=False,fake_model=bool(self.backend.fake))
    def run_job(self,jid,parent,version,feedback):
        self.put('jobs',jid,dict(state='running',progress=.1))
        try:
            result=self.backend.train(feedback,parent,version)
            passed=canary_pass(result['previous_metrics'],result['anchor_metrics'],result.get('tolerance'))
            canary=dict(anchor_metrics=result['anchor_metrics'],previous_metrics=result['previous_metrics'],
                        passed=passed,tolerance=result.get('tolerance',TOLERANCE))
            item=dict(version=version,created_at=now(),parent=parent,
                      trained_on_feedback_ids=[f['feedback_id'] for f in feedback],
                      canary=canary,status='candidate' if passed else 'rejected',
                      artifact=result.get('artifact'),fake_model=bool(self.backend.fake))
            self.put('versions',version,item)
            self.put('jobs',jid,dict(state='completed',progress=1,candidate_version=version))
            if not passed:
                for f in feedback:
                    f.update(status='quarantined',reasons=['harms_anchor_set','needs_second_review'])
                    self.put('feedback',f['feedback_id'],f)
            self.audit('candidate_completed',dict(job_id=jid,version=version,passed=passed))
        except Exception as exc:
            self.put('jobs',jid,dict(state='failed',progress=1,error=type(exc).__name__+': '+str(exc)))
    def dispatch(self,method,path,body=None,authorization=None):
        body=body or {}
        with self.lock:
            if path=='/ai/uncertainty' and method=='POST':
                return self.maps(body['case_id'],body.get('model_version',self.active()))
            if path=='/ai/refine' and method=='POST':
                return self.refine(body)
            if path=='/ai/feedback/validate' and method=='POST':
                return self.validate(body['feedback'])
            match=re.fullmatch(r'/api/cases/([A-Za-z0-9_-]{1,120})/feedback',path)
            if match:
                case_id=match[1]
                if method=='GET':
                    return [f for f in self.all('feedback') if f['case_id']==case_id]
                if method=='POST':
                    f=dict(body,case_id=case_id)
                    self.validate(f) # shape/case validation before accepting queued item
                    fid=str(uuid.uuid4())
                    f.update(feedback_id=fid,status='queued',reasons=[],created_at=now())
                    self.put('feedback',fid,f)
                    return dict(feedback_id=fid,status='queued')
            if path=='/api/model/versions' and method=='GET':
                return self.all('versions')
            match=re.fullmatch(r'/api/model/jobs/([A-Za-z0-9-]+)',path)
            if match and method=='GET':
                self.admin(authorization)
                return self.get('jobs',match[1])
            if path=='/api/model/retrain' and method=='POST':
                self.admin(authorization)
                if not self.retrain_enabled:
                    raise APIError(409,'retraining feature flag is disabled')
                if self.backend is None:
                    raise APIError(503,'training backend unavailable')
                if any(j['state'] in ('queued','running') for j in self.all('jobs')):
                    raise APIError(409,'one retrain job at a time')
                if isinstance(self.backend,CacheBackend) and self.backend.trainer is None:
                    raise APIError(503,'production trainer not configured')
                feedback=[]
                for f in self.all('feedback'):
                    if f['status'] not in ('queued','validated') or f.get('used_in_model'):
                        continue
                    validation=self.validate(f);f.update(validation)
                    self.put('feedback',f['feedback_id'],f)
                    if f['status']=='validated':
                        feedback.append(f)
                if not feedback:
                    raise APIError(409,'no validated feedback')
                jid=str(uuid.uuid4()); version='lesion-v'+str(max(int(v['version'].split('v')[-1]) for v in self.all('versions'))+1)
                parent=self.active()
                self.put('jobs',jid,dict(state='queued',progress=0))
                self.pool.submit(self.run_job,jid,parent,version,feedback)
                return dict(job_id=jid)
            if path in ('/api/model/promote','/api/model/rollback') and method=='POST':
                self.admin(authorization)
                rollback=path.endswith('rollback'); version=body['to_version' if rollback else 'version']
                item=self.get('versions',version)
                active=self.active()
                if rollback:
                    if item['status'] not in ('active','rolled_back'):
                        raise APIError(409,'rollback target must have been active')
                elif item['status']!='candidate' or not item['canary']['passed'] or item['parent']!=active:
                    raise APIError(409,'promotion requires a passing canary and current parent')
                with self.db:
                    for v in self.all('versions'):
                        if v['status']=='active':
                            v['status']='rolled_back';self.db.execute('UPDATE versions SET data=? WHERE id=?',(json.dumps(v),v['version']))
                    item['status']='active';self.db.execute('UPDATE versions SET data=? WHERE id=?',(json.dumps(item),version))
                    if not rollback:
                        for fid in item['trained_on_feedback_ids']:
                            f=self.get('feedback',fid);f['used_in_model']=version
                            self.db.execute('UPDATE feedback SET data=? WHERE id=?',(json.dumps(f),fid))
                self.audit('rollback' if rollback else 'explicit_admin_promote',dict(version=version,previous=active))
                return dict(version=version,status='active')
        raise APIError(404,'unknown endpoint')
    def __call__(self,environ,start_response):
        try:
            n=int(environ.get('CONTENT_LENGTH') or 0)
            if n<0 or n>2*1024*1024:
                raise APIError(413,'payload too large')
            raw=environ['wsgi.input'].read(n) if n else b'{}'
            body=json.loads(raw)
            if not isinstance(body,dict):
                raise APIError(400,'object body required')
            data=self.dispatch(environ['REQUEST_METHOD'],environ['PATH_INFO'],body,environ.get('HTTP_AUTHORIZATION'))
            status=200
        except APIError as exc:
            status=exc.status;data={'error':exc.message}
        except (KeyError,TypeError,ValueError,OverflowError):
            status=400;data={'error':'invalid request'}
        except Exception:
            status=500;data={'error':'internal service failure'}
        payload=json.dumps(data,allow_nan=False).encode()
        start_response(f'{status} '+{200:'OK',400:'Bad Request',403:'Forbidden',404:'Not Found',409:'Conflict',413:'Payload Too Large',422:'Unprocessable Entity',500:'Internal Server Error',503:'Service Unavailable'}.get(status,'Error'),[('Content-Type','application/json'),('Content-Length',str(len(payload)))])
        return [payload]

def create_app(*,root=None,backend=None,fake_model=False,admin_token=None,retrain_enabled=False):
    if fake_model and backend is not None:
        raise ValueError('choose fake_model or backend')
    return Service(root=root,backend=FakeBackend() if fake_model else backend,
                   admin_token=admin_token,retrain_enabled=retrain_enabled)
