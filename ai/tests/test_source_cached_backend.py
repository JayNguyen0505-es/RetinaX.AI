import numpy as np
import pytest
from vendor.scrib.contest_service.cached_backend import CachedResearchBackend


def rows():
    return [dict(id='feedback',source='fgadr',role='feedback',split='train'),dict(id='replay',source='fgadr',role='replay',split='train'),dict(id='anchor',source='fgadr',role='anchor',split='val'),dict(id='healthy',source='aptos',role='healthy_anchor',split='val')]


def loader(row):
    p=np.full((6,16,16),.2,dtype='float32')
    return dict(rgb=np.full((16,16,3),80,dtype='uint8'),p=p,var=np.zeros_like(p),available=np.ones(6,dtype=bool),fov=np.ones((16,16),dtype=bool),disc=np.zeros((16,16),dtype=bool),vessel=None,image_size=np.array([16,16]),truth=np.zeros_like(p,dtype='uint8'))


def backend(tmp_path,manifest=None):
    return CachedResearchBackend(rows=manifest or rows(),case_loader=loader,evaluator=lambda *args,**kw:{'MA_f1':.5,'aptos_specificity':.98},metric_fn=lambda x:x,state_root=tmp_path)


def test_source_cache_trainer_writes_real_residual_weights_with_fake_data(tmp_path):
    b=backend(tmp_path)
    feedback=[dict(feedback_id='f1',case_id='feedback',scribbles=[dict(id='s1',lesion_type='MA',polarity='negative',brush_px=3,points=[[2,2],[5,5]])])]
    result=b.fit(feedback,'lesion-v0','lesion-v1')
    assert result['anchor_metrics']=={'MA_f1':.5,'aptos_specificity':.98}
    assert np.any(b.weights('lesion-v1')[0]!=0)
    np.testing.assert_array_equal(b.weights('lesion-v1')[1:],0)
    assert b.load('feedback','lesion-v1')['calibrated'] is False


@pytest.mark.parametrize('source',['maples','MAPLES-DR','messidor','messidor2','unknown'])
def test_external_test_sources_are_rejected_before_cache_loading(tmp_path,source):
    manifest=rows();manifest[0]['source']=source
    with pytest.raises(ValueError,match='source-only cache policy'):backend(tmp_path,manifest)


def test_holdout_or_replay_leakage_cannot_be_fitted(tmp_path):
    manifest=rows();manifest[0]['split']='test'
    with pytest.raises(ValueError,match='declared train split'):backend(tmp_path,manifest)
    b=backend(tmp_path)
    with pytest.raises(Exception,match='declared TRAIN feedback'):b.fit([dict(case_id='anchor')],'lesion-v0','lesion-v1')


def test_unsupported_feedback_is_not_falsely_claimed_as_model_training(tmp_path):
    b=backend(tmp_path)
    f=dict(case_id='feedback',scribbles=[dict(id='s1',lesion_type='NV',polarity='positive',brush_px=3,points=[[2,2],[5,5]])])
    with pytest.raises(Exception,match='no supported MA/HE/EX'):b.fit([f],'lesion-v0','lesion-v1')
