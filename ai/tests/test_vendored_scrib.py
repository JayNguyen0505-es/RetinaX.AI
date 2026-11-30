import copy
import io
import json
import tempfile
import time
import unittest
from pathlib import Path
import numpy as np
from vendor.scrib.core import binary,canary_pass,lesion_counts,local_refine,scribble_mask
from vendor.scrib.contest_service import create_app,APIError,FakeBackend
ROOT=Path(__file__).resolve().parents[2]

class ContractTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(dir=__import__('os').environ['TMPDIR'])
        self.app=create_app(root=self.tmp.name,fake_model=True,admin_token='test-secret',retrain_enabled=True)
        self.body=dict(case_id='case1',model_version='lesion-v0',reviewer_id='reviewer_01',
                       scribbles=[dict(id='s1',lesion_type='MA',polarity='positive',brush_px=4,points=[[340,240],[350,250]],created_at='2026-11-29')],decisions=[],reason_codes=[])
    def tearDown(self):
        self.app.close();self.tmp.cleanup()
    def admin(self,path,body=None):
        return self.app.dispatch('POST',path,body,'Bearer test-secret')
    def train(self):
        self.app.dispatch('POST','/api/cases/case1/feedback',self.body)
        jid=self.admin('/api/model/retrain')['job_id']
        # Short in-process CPU job, not a long experiment poll.
        for _ in range(100):
            job=self.app.get('jobs',jid)
            if job['state'] in ('completed','failed'):
                break
            time.sleep(.005)
        self.assertEqual(job['state'],'completed',job)
        return job['candidate_version']
    def test_uncertainty_original_coordinates_and_png(self):
        r=self.app.dispatch('POST','/ai/uncertainty',dict(case_id='case1'))
        self.assertEqual(tuple(r['per_class']),('MA','HE','EX','SE','IRMA','NV'))
        self.assertTrue(r['review_queue']);self.assertFalse(r['calibrated'])
        self.assertEqual(r['per_class']['MA']['map_box'],[0,0,960,640])
        self.assertTrue(r['per_class']['MA']['map_png_b64'].startswith('iVBOR'))
        for entry in r['per_class'].values():
            for reg in entry['regions']:
                self.assertLessEqual(reg['score'],1)
                self.assertTrue(all(0<=x<=960 and 0<=y<=640 for x,y in reg['polygon']))
    def test_refinement_never_changes_global_or_registry(self):
        case=self.app.backend.case('case1','lesion-v0');before=case['p'].copy()
        out=self.app.dispatch('POST','/ai/refine',self.body)
        self.assertFalse(out['global_model_changed']);self.assertTrue(out['refined'])
        self.assertTrue(out['lesions']['assessed']);self.assertEqual(len(out['lesions']['classes']),6)
        np.testing.assert_array_equal(self.app.backend.case('case1','lesion-v0')['p'],before)
        self.assertEqual(self.app.active(),'lesion-v0')
    def test_bad_coordinates_and_spoofed_scores(self):
        bad=copy.deepcopy(self.body);bad['scribbles'][0]['points']=[[-1,0]]
        with self.assertRaises(APIError):
            self.app.dispatch('POST','/ai/refine',bad)
        self.body['scores']={'reliability':1,'gradient_cosine':1}
        val=self.app.dispatch('POST','/ai/feedback/validate',{'feedback':self.body})
        self.assertEqual(val['scores']['reliability_source'],'prior_only')
    def test_explicit_admin_promotion_and_rollback(self):
        version=self.train()
        self.assertEqual(self.app.active(),'lesion-v0')
        with self.assertRaises(APIError):
            self.app.dispatch('POST','/api/model/promote',{'version':version})
        self.admin('/api/model/promote',{'version':version})
        self.assertEqual(self.app.active(),version)
        self.assertEqual(self.app.all('feedback')[0]['used_in_model'],version)
        self.admin('/api/model/rollback',{'to_version':'lesion-v0'})
        self.assertEqual(self.app.active(),'lesion-v0')
    def test_failed_canary_cannot_promote(self):
        def bad_train(*args):
            return dict(previous_metrics={'MA_f1':.5,'aptos_specificity':.99},anchor_metrics={'MA_f1':.1,'aptos_specificity':.5})
        self.app.backend.train=bad_train
        version=self.train()
        self.assertEqual(self.app.get('versions',version)['status'],'rejected')
        self.assertEqual(self.app.all('feedback')[0]['status'],'quarantined')
        with self.assertRaises(APIError):
            self.admin('/api/model/promote',{'version':version})
    def test_retrain_disabled_and_unconfigured_fail_closed(self):
        self.app.retrain_enabled=False
        with self.assertRaises(APIError): self.admin('/api/model/retrain')
        self.app.backend=None
        with self.assertRaises(APIError): self.app.dispatch('POST','/ai/uncertainty',{'case_id':'case1'})
    def test_decisions_preserve_contract(self):
        out=self.app.dispatch('POST','/ai/refine',self.body)
        rid=out['lesions']['classes'][0]['region_ids'][0]
        b=copy.deepcopy(self.body);b['decisions']=[{'lesion_id':rid,'action':'reject'}]
        r=self.app.dispatch('POST','/ai/refine',b)
        self.assertEqual(r['lesions']['classes'][0]['state'],'none')
    def test_wsgi_error_and_json(self):
        statuses=[]
        env={'REQUEST_METHOD':'POST','PATH_INFO':'/ai/uncertainty','CONTENT_LENGTH':'19','wsgi.input':io.BytesIO(b'{"case_id":"case1"}')}
        data=b''.join(self.app(env,lambda s,h: statuses.append(s)))
        self.assertTrue(statuses[0].startswith('200'));self.assertIn('per_class',json.loads(data))
    def test_persistence(self):
        self.app.dispatch('POST','/api/cases/case1/feedback',self.body)
        other=create_app(root=self.tmp.name,fake_model=True)
        try: self.assertEqual(len(other.all('feedback')),1)
        finally: other.close()

class MathTest(unittest.TestCase):
    def test_one_to_one_rejects_merged_blob_recall_inflation(self):
        gt=np.zeros((20,20),bool);gt[2:4,2:4]=1;gt[2:4,8:10]=1
        pred=np.zeros_like(gt);pred[2:4,2:10]=1
        np.testing.assert_equal(lesion_counts(pred,gt),[1,0,1])
    def test_sparse_labels_leave_unannotated_unknown(self):
        a=scribble_mask([dict(lesion_type='MA',polarity='positive',brush_px=1,points=[[4,4]])],'MA',(10,10))
        self.assertEqual(a[4,4],1);self.assertEqual(a[0,0],-1)
    def test_canary_missing_nonfinite_and_degradation(self):
        self.assertFalse(canary_pass({},{}));self.assertFalse(canary_pass({'f1':.5},{'f1':float('nan')}))
        self.assertFalse(canary_pass({'aptos_specificity':.99},{'aptos_specificity':.9}))
        self.assertTrue(canary_pass({'f1':.5},{'f1':.49}))
    def test_local_refine_honours_sparse_labels(self):
        rgb=np.zeros((32,32,3),'uint8');p=np.ones((32,32),'float32')*.1
        labels=np.full((32,32),-1,'int8');labels[10,10]=1;labels[20,20]=0
        r=local_refine(rgb,p,labels)
        self.assertEqual(r[10,10],1);self.assertEqual(r[20,20],0)
        self.assertEqual(p[10,10],np.float32(.1))

if __name__=='__main__': unittest.main()
