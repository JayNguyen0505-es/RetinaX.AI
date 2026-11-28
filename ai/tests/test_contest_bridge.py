import base64
import io
import time
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from contest_bridge import create_router,memory_gate
from vendor.explain_service.backends import FakeBackend
TOKEN='fixture-private-key'
AUTH={'x-contest-token':TOKEN}
ADMIN={**AUTH,'x-contest-admin':'1'}


def body():
    stream=io.BytesIO();Image.new('RGB',(640,480),'#802010').save(stream,format='PNG')
    return dict(case_id='synthetic',image_b64=base64.b64encode(stream.getvalue()).decode(),image_size=[640,480],model_grade=2,model_version='lesion-v0',lang='en',
        lesions={'classes':[dict(key='MA',state='found',count=1,polygons=[[[10,10],[25,10],[25,25],[10,25]]])]},
        feedback=dict(feedback_id='feedback-1',case_id='synthetic',reviewer_id='reviewer_1',model_version='lesion-v0',decisions=[],reason_codes=['false_positive'],
            scribbles=[dict(id='s1',lesion_type='MA',polarity='negative',brush_px=4,points=[[30,30],[40,40]],created_at='2026-11-29')]))


@pytest.fixture
def app_factory(tmp_path,monkeypatch):
    routers=[]
    def make(**kw):
        router=create_router(state_dir=tmp_path,token=TOKEN,**kw);routers.append(router)
        app=FastAPI();app.include_router(router);return TestClient(app),router
    yield make
    for r in routers:
        s=r.contest_service()
        if s:s.close()


def test_defaults_off_and_private_auth(app_factory,monkeypatch):
    monkeypatch.delenv('CONTEST_V2_ENABLED',raising=False);monkeypatch.delenv('EXPLAIN_CASE_ENABLED',raising=False)
    client,router=app_factory()
    assert client.post('/uncertainty',json=body()).status_code==403
    assert client.post('/uncertainty',json=body(),headers=AUTH).status_code==503
    assert client.post('/explain',json=body(),headers=AUTH).status_code==503
    assert client.get('/model/versions',headers=AUTH).status_code==403
    assert router.contest_service() is None


def test_uncertainty_native_coordinates_and_version(app_factory):
    c,_=app_factory(contest_enabled=True,fake=True)
    result=c.post('/uncertainty',json=body(),headers=AUTH)
    assert result.status_code==200,result.text
    data=result.json();assert data['fake_model'] and not data['calibrated']
    assert data['per_class']['MA']['map_box']==[0,0,640,480]
    assert data['review_queue'] and data['model_version']=='lesion-v0'
    assert c.post('/ai/uncertainty',json=body(),headers=AUTH).status_code==200


def test_refine_never_changes_global_model(app_factory):
    c,r=app_factory(contest_enabled=True,fake=True)
    data=body();data.update(scribbles=data['feedback']['scribbles'],decisions=[])
    result=c.post('/refine',json=data,headers=AUTH)
    assert result.status_code==200,result.text
    assert result.json()['global_model_changed'] is False
    assert r.contest_service().active()=='lesion-v0'


def test_validation_persists_for_registry_and_status(app_factory):
    c,r=app_factory(contest_enabled=True,fake=True)
    data=c.post('/feedback/validate',json=body(),headers=AUTH).json()
    assert data['status'] in ('validated','quarantined')
    records=c.post('/feedback/status',json={'case_id':'synthetic','feedback_ids':['feedback-1']},headers=AUTH).json()
    assert records[0]['feedback_id']=='feedback-1'
    assert r.contest_service().get('feedback','feedback-1')['reviewer_id']=='reviewer_1'
    assert c.post('/feedback/status',json={'case_id':'other','feedback_ids':['feedback-1']},headers=AUTH).json()==[]


def test_fake_candidate_never_auto_promotes(app_factory,monkeypatch):
    monkeypatch.setenv('CONTEST_RETRAIN_ENABLED','1')
    c,r=app_factory(contest_enabled=True,fake=True)
    c.post('/feedback/validate',json=body(),headers=AUTH)
    job=c.post('/model/retrain',json={},headers=ADMIN)
    assert job.status_code==200,job.text
    jid=job.json()['job_id']
    for _ in range(100):
        data=c.get('/model/jobs/'+jid,headers=ADMIN).json()
        if data['state'] in ('completed','failed'):break
        time.sleep(.005)
    assert data['state']=='completed'
    assert r.contest_service().active()=='lesion-v0'
    version=data['candidate_version']
    assert c.post('/model/promote',json={'version':version},headers=AUTH).status_code==403
    assert c.post('/model/promote',json={'version':version},headers=ADMIN).status_code==200
    assert r.contest_service().active()==version
    assert c.post('/model/rollback',json={'to_version':'lesion-v0'},headers=ADMIN).status_code==200


def test_training_disabled_and_missing_real_trainer(app_factory):
    c,_=app_factory(contest_enabled=True,fake=True)
    assert c.post('/model/retrain',json={},headers=ADMIN).status_code==409
    real,_=app_factory(contest_enabled=True,fake=False)
    assert real.post('/model/retrain',json={},headers=ADMIN).status_code==503
    assert real.post('/model/promote',json={'version':'lesion-v1'},headers=ADMIN).status_code==503


def test_real_prediction_memory_gate_and_unassessed_preserved(app_factory):
    import numpy as np
    calls=[]
    def prediction(image,version):
        calls.append(image.size)
        return dict(rgb=np.zeros((16,16,3),'uint8'),p=np.zeros((6,16,16),'float32'),var=np.zeros((6,16,16),'float32'),image_size=list(image.size),map_box=[0,0,*image.size],available_keys=['MA'])
    c,_=app_factory(contest_enabled=True,fake=False,predictor=prediction,gate=lambda:calls.append('gate'))
    data=c.post('/uncertainty',json=body(),headers=AUTH).json()
    assert calls==['gate',(640,480)]
    assert list(data['per_class'])==['MA']
    assert data['method']=='tta+entropy'


def test_grounded_explain_fake_vlm_keeps_grade_and_unverified_observations(app_factory):
    vlm=FakeBackend(dict(claims=[dict(lesion_type='HE',present=True,point=[200,100],confidence=.9)]))
    c,_=app_factory(explain_enabled=True,fake=True,vlm_backend=vlm)
    r=c.post('/explain',json=body(),headers=AUTH)
    assert r.status_code==200,r.text
    out=r.json();assert out['grade']==2 and out['abstained'] and out['bundle_digest']
    claim=next(x for x in out['claims'] if x['source']=='vlm_observation')
    assert claim['status']!='supported' and 'unverified' in out['answer_markdown']
    assert all(x['source'] in ('grader','detector','reviewer','vlm_observation') for x in out['claims'])


def test_malformed_images_and_spoofed_grade_fields_are_rejected(app_factory):
    c,_=app_factory(explain_enabled=True,fake=True)
    data=body();data['image_size']=[1,1]
    assert c.post('/explain',json=data,headers=AUTH).status_code==422
    data=body();data['image_b64']='https://example.com/not-an-image'
    assert c.post('/explain',json=data,headers=AUTH).status_code==422


def test_low_memory_gate_raises_without_gpu_or_network(monkeypatch):
    monkeypatch.setattr('subprocess.check_output',lambda *a,**k:'              total used free shared cache available\nMem: 121 115 1 0 5 6\n')
    with pytest.raises(Exception,match='Shared memory gate'):memory_gate()


def test_loaded_predictor_aligns_tta_and_reuses_only_present_specialists():
    import numpy as np
    from contest_predictor import loaded_predictor
    class Models:
        loaded=['MA']
        def predict(self,rgb):return {'MA':rgb[:,:,0].astype('float32')/255}
    image=np.zeros((64,96,3),dtype='uint8');image[10:50,20:80]=[130,20,10]
    calls=[]
    predict=loaded_predictor(lambda:Models(),gate=lambda:calls.append('gate'))
    result=predict(Image.fromarray(image),'lesion-v0')
    assert result['map_box']==[20,10,80,50]
    assert result['available_keys']==['MA'] and len(calls)==3
    np.testing.assert_allclose(result['p'][0],130/255,atol=1e-6)
    np.testing.assert_allclose(result['var'][0],0,atol=1e-8)
    with pytest.raises(Exception,match='checkpoint is not loaded'):predict(Image.fromarray(image),'lesion-v99')


def test_validated_retype_retains_reviewer_provenance(app_factory):
    c,_=app_factory(explain_enabled=True,fake=True)
    data=body();data['validated_feedback']=[dict(feedback_id='review-1',decisions=[dict(lesion_id='MA-0',action='retype',new_type='HE')])]
    result=c.post('/explain',json=data,headers=AUTH)
    assert result.status_code==200,result.text
    claims=[x for x in result.json()['claims'] if x['source']=='reviewer']
    assert [(x['lesion_type'],x['action']) for x in claims]==[('MA','reject'),('HE','add')]


def test_refinement_keeps_withheld_classes_unassessed(app_factory):
    c,_=app_factory(contest_enabled=True,fake=True)
    data=body();data['lesions']['classes'].append(dict(key='NV',state='not_assessed',count=0,polygons=[]))
    data.update(scribbles=data['feedback']['scribbles'],decisions=[])
    out=c.post('/refine',json=data,headers=AUTH)
    assert out.status_code==200,out.text
    nv=next(x for x in out.json()['lesions']['classes'] if x['key']=='NV')
    assert nv['state']=='not_assessed' and nv['polygons']==[]
