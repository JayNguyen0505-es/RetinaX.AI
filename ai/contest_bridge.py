"""Private, feature-gated adapter from owned RetinaX cases to contest services.

No model, network request or worker is started on import. Tests inject CPU
fixtures; production uses the existing lesion models and a pinned local VLM.
"""
from __future__ import annotations
import base64
import hashlib
import hmac
import io
import os
import re
import subprocess
import threading
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Request
from PIL import Image


def memory_gate(minimum=12):
    fields = subprocess.check_output(['free', '-g'], text=True).splitlines()[1].split()
    if int(fields[-1]) < minimum:
        raise HTTPException(503, 'Shared memory gate is closed; retry later')
    if os.getpriority(os.PRIO_PROCESS, 0) < 10:
        raise HTTPException(503, 'Contest GPU work requires a service started under nice -n 10')


def decode_case(body):
    if not isinstance(body, dict) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', body.get('case_id', '')):
        raise HTTPException(422, 'Invalid case id')
    raw = body.get('image_b64', '')
    if not isinstance(raw, str) or not 0 < len(raw) <= 20 * 1024 * 1024:
        raise HTTPException(422, 'Invalid image payload')
    try:
        data = base64.b64decode(raw, validate=True)
        with Image.open(io.BytesIO(data)) as source:
            if source.width * source.height > 30_000_000:
                raise ValueError('image too large')
            image = source.convert('RGB')
        if list(image.size) != body.get('image_size'):
            raise ValueError('dimension mismatch')
    except Exception:
        raise HTTPException(422, 'Invalid image binding')
    return image, hashlib.sha256(data).hexdigest()


def explanation_bundle(body, image, image_hash):
    from vendor.explain_service.schema import Bundle
    classes = (body.get('lesions') or {}).get('classes', [])
    lesions = {}
    for c in classes:
        if c.get('key') not in ('MA','HE','EX','SE','IRMA','NV'):
            continue
        state = c.get('state', 'not_assessed')
        lesions[c['key']] = dict(state=state, count=None if state=='not_assessed' else c.get('count',0),
            polygons=c.get('polygons',[]) if state=='found' else [], model=body.get('model_version') or 'unavailable')
    # Polygon decisions are server-owned feedback, separate from the grade review.
    reviews = []
    for f in body.get('validated_feedback', []):
        for d in f.get('decisions', []):
            lesion_id = d.get('lesion_id', '')
            old_type = lesion_id.split('-')[0]
            action = d.get('action')
            key = d.get('new_type') if action=='add' else old_type
            if key not in ('MA','HE','EX','SE','IRMA','NV') or action not in ('confirm','reject','retype','add'):
                continue
            polygon = d.get('polygon', [])
            if not polygon and action!='add':
                try:
                    polygon = lesions[key]['polygons'][int(lesion_id.split('-')[-1])]
                except (ValueError,IndexError,KeyError):
                    continue
            if action=='retype':
                new_type=d.get('new_type')
                if new_type not in ('MA','HE','EX','SE','IRMA','NV'):continue
                reviews.append(dict(id=f['feedback_id']+':'+lesion_id+':old',lesion_type=old_type,action='reject',polygon=polygon,lesion_id=lesion_id))
                reviews.append(dict(id=f['feedback_id']+':'+lesion_id+':new',lesion_type=new_type,action='add',polygon=polygon,lesion_id=lesion_id))
            else:
                reviews.append(dict(id=f['feedback_id']+':'+lesion_id, lesion_type=key, action=action, polygon=polygon,lesion_id=lesion_id))
    return Bundle.model_validate(dict(case_id=body['case_id'],image_size=image.size,image_sha256=image_hash,
        grader=dict(grade=body.get('model_grade'),model='grader-recorded'),lesions=lesions,reviewer=reviews))


class BoundCases:
    """Request-bound images; no image bytes, paths or case notes are persisted."""
    def __init__(self, *, fake=False, predictor=None, case_loader=None, gate=memory_gate):
        self.fake, self.predictor, self.gate = fake, predictor, gate
        self.case_loader=case_loader
        self.current = None
        self.cache = None
        self.fake_cases = {}

    def load(self, case_id, version):
        import numpy as np
        body, image = self.current or (None,None)
        if body is None and self.fake and case_id in self.fake_cases:
            return self.fake_cases[case_id]
        if body is None and self.case_loader is not None:
            return self.case_loader(case_id,version)
        if body is None or body['case_id'] != case_id:
            raise HTTPException(404, 'Case context unavailable')
        if self.cache is not None:
            return self.cache
        w,h = image.size
        if self.fake:
            rgb=np.asarray(image.resize((96,64)))
            p=np.full((6,64,96),.03,dtype='float32');p[:,20:28,30:38]=.75
            result=dict(rgb=rgb,p=p,var=p*(1-p)*.05,disagreement=np.zeros_like(p),image_size=[w,h],map_box=[0,0,w,h],anatomy={},calibrated=False,available_keys=['MA','HE','EX','SE','IRMA','NV'])
        else:
            if self.predictor is None:
                raise HTTPException(503, 'Lesion predictor is not configured')
            self.gate()
            result=self.predictor(image,version)
        if self.fake:
            if len(self.fake_cases)>=256:self.fake_cases.pop(next(iter(self.fake_cases)))
            self.fake_cases[case_id]=result
        self.cache=result
        return result


def create_router(*, contest_enabled=None, explain_enabled=None, fake=None, token=None,
                  state_dir=None, predictor=None, trainer=None, activator=None, training_case_loader=None,
                  vlm_backend=None, gate=memory_gate):
    contest_enabled = os.getenv('CONTEST_V2_ENABLED')=='1' if contest_enabled is None else contest_enabled
    explain_enabled = os.getenv('EXPLAIN_CASE_ENABLED')=='1' if explain_enabled is None else explain_enabled
    fake = os.getenv('CONTEST_FAKE_BACKEND')=='1' if fake is None else fake
    token = os.getenv('CONTEST_SERVICE_TOKEN','') if token is None else token
    retrain_enabled = os.getenv('CONTEST_RETRAIN_ENABLED')=='1'
    router=APIRouter()
    lock=threading.Lock()
    service=None
    bound=BoundCases(fake=fake,predictor=predictor,case_loader=training_case_loader,gate=gate)
    backend=vlm_backend
    state_root=Path(state_dir or os.getenv('CONTEST_STATE_DIR',str(Path(__file__).parent/'contest-state'))).resolve()

    def authenticate(request: Request):
        supplied=request.headers.get('x-contest-token','')
        if not token or not hmac.compare_digest(token,supplied):
            raise HTTPException(403,'Private service authorization required')

    def administrator(request: Request):
        authenticate(request)
        if request.headers.get('x-contest-admin')!='1':
            raise HTTPException(403,'Administrator authorization required')

    def get_service():
        nonlocal service
        if service is None:
            from vendor.scrib.contest_service import CacheBackend,create_app
            def guarded_train(feedback,parent,version):
                if trainer is None:
                    raise HTTPException(503,'TODO: configure a source-only trainer and fixed anchor evaluator')
                gate()
                return trainer(feedback,parent,version)
            adapter=CacheBackend(bound.load,guarded_train if trainer or fake else None)
            adapter.fake=fake
            if fake:
                from vendor.scrib.contest_service import FakeBackend
                adapter.trainer=FakeBackend().train
            service=create_app(root=state_root/'scrib',backend=adapter,admin_token=token,retrain_enabled=retrain_enabled)
        return service

    def contest_call(path,body,request,admin=False):
        if not contest_enabled:
            raise HTTPException(503,'Contest review is disabled')
        if not lock.acquire(blocking=False):
            raise HTTPException(429,'Contest operation busy')
        try:
            from vendor.scrib.contest_service import APIError
            svc=get_service()
            if 'image_b64' in body:
                image,_=decode_case(body)
                bound.current=(body,image)
            version=body.get('model_version') or svc.active()
            body={**body,'model_version':version}
            # Metadata-only promotion is never represented as a live model switch.
            if path in ('/api/model/promote','/api/model/rollback') and not fake:
                if activator is None:
                    raise HTTPException(503,'TODO: configure atomic lesion model activation before promotion')
                target=body.get('version') or body.get('to_version')
                item=svc.get('versions',target)
                if path.endswith('promote') and (item['status']!='candidate' or not item['canary']['passed'] or item['parent']!=svc.active()):
                    raise HTTPException(409,'Candidate is not eligible for promotion')
                if path.endswith('rollback') and item['status']!='rolled_back':
                    raise HTTPException(409,'Rollback target was never active')
                gate()
                activator(item)
            if path=='/ai/feedback/validate':
                f=body['feedback']
                if f.get('case_id')!=body.get('case_id') or not re.fullmatch(r'[\w-]{1,100}',f.get('feedback_id','')):
                    raise HTTPException(422,'Feedback case binding mismatch')
                try:
                    old=svc.get('feedback',f['feedback_id'])
                    if old['case_id']!=f['case_id'] or old['reviewer_id']!=f['reviewer_id']:
                        raise HTTPException(409,'Feedback ownership mismatch')
                    if old['status']!='queued':
                        return old
                except APIError as exc:
                    if exc.status!=404:raise
                result=svc.dispatch('POST',path,body)
                svc.put('feedback',f['feedback_id'],{**f,**result})
                return result
            if path=='/feedback/status':
                ids=body.get('feedback_ids',[])
                if not isinstance(ids,list) or len(ids)>512:
                    raise HTTPException(422,'Invalid feedback status request')
                records=[]
                for fid in ids:
                    try:
                        f=svc.get('feedback',fid)
                        if f['case_id']==body.get('case_id'):
                            records.append({k:f[k] for k in ('feedback_id','status','reasons','used_in_model') if k in f})
                    except APIError as exc:
                        if exc.status!=404:raise
                return records
            method='GET' if path=='/api/model/versions' or path.startswith('/api/model/jobs/') else 'POST'
            result=svc.dispatch(method,path,body,'Bearer '+token if admin else None)
            if path in ('/ai/uncertainty','/ai/refine') and bound.cache is not None:
                available=set(bound.cache.get('available_keys',['MA','HE','EX','SE','IRMA','NV']))
                if path.endswith('uncertainty'):
                    result['per_class']={k:v for k,v in result['per_class'].items() if k in available}
                    ids={r['id'] for c in result['per_class'].values() for r in c['regions']}
                    result['review_queue']=[rid for rid in result['review_queue'] if rid in ids]
                else:
                    withheld={c['key'] for c in (body.get('lesions') or {}).get('classes',[]) if c.get('state')=='not_assessed'}
                    for c in result['lesions']['classes']:
                        if c['key'] not in available or c['key'] in withheld:
                            c.update(state='not_assessed',count=0,polygons=[],why='checkpoint_unavailable')
                if not fake:
                    result['method']='tta+entropy' # no independent ensemble supplied by this adapter
            return result
        except HTTPException:
            raise
        except Exception as exc:
            from vendor.scrib.contest_service import APIError
            if isinstance(exc,APIError):raise HTTPException(exc.status,exc.message)
            raise HTTPException(422,'Invalid contest request')
        finally:
            bound.current=None;bound.cache=None;lock.release()

    def make_endpoint(private):
        def endpoint(body:dict,request:Request):
            return contest_call(private,body,request)
        return endpoint

    for public,private in [('/uncertainty','/ai/uncertainty'),('/refine','/ai/refine'),('/feedback/validate','/ai/feedback/validate'),('/feedback/status','/feedback/status')]:
        endpoint=make_endpoint(private)
        router.add_api_route(public,endpoint,methods=['POST'],dependencies=[Depends(authenticate)])
        router.add_api_route('/ai'+public,endpoint,methods=['POST'],dependencies=[Depends(authenticate)])

    @router.get('/model/versions',dependencies=[Depends(administrator)])
    def versions(request:Request):
        return contest_call('/api/model/versions',{},request,True)

    @router.get('/model/jobs/{job_id}',dependencies=[Depends(administrator)])
    def job(job_id:str,request:Request):
        if not re.fullmatch(r'[\w-]{1,100}',job_id):raise HTTPException(422,'Invalid job id')
        return contest_call('/api/model/jobs/'+job_id,{},request,True)

    def make_mutation(action):
        def mutate(body:dict,request:Request):
            if action=='retrain' and not fake and trainer is None:
                raise HTTPException(503,'TODO: configure source-only training, replay and fixed anchors')
            return contest_call('/api/model/'+action,body,request,True)
        return mutate

    for action in ('retrain','promote','rollback'):
        router.add_api_route('/model/'+action,make_mutation(action),methods=['POST'],dependencies=[Depends(administrator)])

    @router.post('/explain',dependencies=[Depends(authenticate)])
    @router.post('/ai/explain',dependencies=[Depends(authenticate)])
    def explain_endpoint(body:dict):
        nonlocal backend
        if not explain_enabled:raise HTTPException(503,'Image-grounded explanation is disabled')
        if not lock.acquire(blocking=False):raise HTTPException(429,'Explanation busy')
        try:
            from vendor.explain_service.core import explain,template
            image,sha=decode_case(body)
            bundle=explanation_bundle(body,image,sha)
            lang=body.get('lang','en');question=body.get('question') or ''
            if lang not in ('vi','en') or not isinstance(question,str) or len(question)>2000:
                raise HTTPException(422,'Invalid explanation question')
            if backend is None:
                from vendor.explain_service.backends import FakeBackend,OllamaBackend,TransformersBackend
                kind=os.getenv('CHAT_EXPLAIN_BACKEND','template')
                if fake or kind=='fake':backend=FakeBackend()
                elif kind=='ollama':backend=OllamaBackend(os.getenv('CHAT_EXPLAIN_MODEL','qwen3.5:4b'))
                elif kind=='transformers':backend=TransformersBackend(os.environ['CHAT_EXPLAIN_MODEL_PATH'])
                elif kind!='template':raise HTTPException(503,'Unknown local explanation backend')
            if backend is not None and not fake and getattr(backend,'name','')!='fake-vlm':gate(24)
            result=explain(bundle,image,backend,lang,question) if backend else template(bundle,lang)
            result['fake_model']=fake or getattr(backend,'name','')=='fake-vlm'
            return result
        except HTTPException:raise
        except Exception:raise HTTPException(422,'Invalid explanation evidence')
        finally:lock.release()

    router.contest_service=lambda:service
    return router
