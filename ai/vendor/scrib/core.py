"""Sparse lesion feedback primitives shared by the service and simulation."""
from __future__ import annotations
import base64
import math
import cv2
import numpy as np
from scipy.special import expit, logit
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import maximum_bipartite_matching

CLASSES = ('MA', 'HE', 'EX', 'SE', 'IRMA', 'NV')
TOLERANCE = {'lesion_f1_drop': .02, 'healthy_specificity_drop': .02}

def binary(prob, cut=.7, min_area=4):
    n, lab, stats, _ = cv2.connectedComponentsWithStats((prob >= cut).astype('uint8'), connectivity=8)
    keep = stats[:, cv2.CC_STAT_AREA] >= min_area
    keep[0] = False
    return keep[lab]

def lesion_counts(pred, truth):
    """Maximum one-to-one matching; any shared pixel defines a possible edge."""
    npred, pl = cv2.connectedComponents(pred.astype('uint8'), connectivity=8)
    ngt, gl = cv2.connectedComponents(truth.astype('uint8'), connectivity=8)
    hit = (pl > 0) & (gl > 0)
    if hit.any():
        edges = np.unique(np.stack((pl[hit]-1, gl[hit]-1), 1), axis=0)
        graph = csr_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), shape=(npred-1, ngt-1))
        tp = int((maximum_bipartite_matching(graph, perm_type='column') >= 0).sum())
    else:
        tp = 0
    return np.array([tp, npred-1-tp, ngt-1-tp], dtype='int64')

def prf(counts):
    tp, fp, fn = map(int, counts)
    return dict(tp=tp, fp=fp, fn=fn, precision=tp/max(tp+fp, 1), recall=tp/max(tp+fn, 1), f1=2*tp/max(2*tp+fp+fn, 1))

def entropy(p):
    p = np.clip(p, 1e-6, 1-1e-6)
    return -(p*np.log(p)+(1-p)*np.log1p(-p))/np.log(2)

def uncertainty(mean, variance, disagreement=None):
    parts = [entropy(mean), np.minimum(4*variance, 1)]
    if disagreement is not None:
        parts.append(np.clip(disagreement, 0, 1))
    return np.mean(parts, axis=0).astype('float32')

def grid_regions(p, u, cut=.7, tile=48, fov=None):
    """Fixed cells cover potential misses even when every prediction is confident."""
    h,w = p.shape
    out = []
    for y in range(0,h,tile):
        for x in range(0,w,tile):
            ys, xs = slice(y,min(y+tile,h)), slice(x,min(x+tile,w))
            if fov is not None and fov[ys,xs].mean() < .1:
                continue
            pp, uu = p[ys,xs], u[ys,xs]
            q = float(np.quantile(uu, .95))
            kind = 'possible_miss' if pp.max() < cut else 'possible_false_positive'
            if np.any((pp > cut-.1) & (pp < cut+.1)):
                kind = 'boundary'
            out.append(dict(box=[x,y,xs.stop,ys.stop], score=q, kind=kind))
    return out

def png64(a):
    ok, buf = cv2.imencode('.png', np.clip(a*255,0,255).astype('uint8'))
    if not ok:
        raise ValueError('PNG encoding failed')
    return base64.b64encode(buf).decode()

def scribble_mask(strokes, lesion_type, shape, image_size=None):
    """Rasterize original-coordinate strokes; unlabeled pixels remain -1."""
    h,w = shape
    ow,oh = image_size if image_size is not None else (w,h)
    target = np.full((h,w), -1, dtype='int8')
    if len(strokes) > 256:
        raise ValueError('too many strokes')
    for s in strokes:
        if s.get('lesion_type') not in CLASSES or s.get('polarity') not in ('positive','negative'):
            raise ValueError('invalid scribble class or polarity')
        points = s.get('points', [])
        brush = float(s.get('brush_px',0))
        if not points or len(points)>4096 or not math.isfinite(brush) or not 0<brush<=128:
            raise ValueError('invalid points or brush')
        if any(len(pt)!=2 or not all(math.isfinite(float(v)) for v in pt) or not (0<=pt[0]<ow and 0<=pt[1]<oh) for pt in points):
            raise ValueError('scribble point outside image')
        if s['lesion_type'] != lesion_type:
            continue
        pts = np.rint(np.asarray(points)*[w/ow,h/oh]).astype('int32')
        pts[:,0] = np.clip(pts[:,0],0,w-1); pts[:,1] = np.clip(pts[:,1],0,h-1)
        layer = np.zeros((h,w),'uint8')
        width = max(1, round(brush*np.sqrt(w*h/(ow*oh))))
        cv2.polylines(layer,[pts],False,1,width)
        for pt in (pts[0],pts[-1]):
            cv2.circle(layer, tuple(pt), max(0,width//2),1,-1)
        target[layer>0] = int(s['polarity']=='positive')
    return target

def image_features(rgb, p):
    """Eight fixed image/probability features; no reference masks are inputs."""
    rgb = rgb.astype('float32')/255
    green = rgb[:,:,1]
    contrast = green-cv2.GaussianBlur(green,(0,0),3)
    return np.stack((np.ones_like(p), logit(np.clip(p,1e-4,1-1e-4))/8,
                     rgb[:,:,0],green,rgb[:,:,2],contrast*4,
                     cv2.GaussianBlur(p,(0,0),2), entropy(p)), -1).astype('float32')

def adapter_predict(p, features, weights):
    return expit(logit(np.clip(p,1e-5,1-1e-5))+np.einsum('hwf,f->hw',features,weights)).astype('float32')

def local_refine(rgb,p,labels):
    """Image-only colour/probability prototype propagation within 16 pixels."""
    out = p.copy()
    feat = image_features(rgb,p)
    for value in (0,1):
        mask = labels==value
        if not mask.any():
            continue
        prototype = feat[mask].mean(0)
        distance = ((feat-prototype)**2).sum(-1)
        spatial = cv2.distanceTransform((~mask).astype('uint8'),cv2.DIST_L2,3)
        influence = np.exp(-distance*8-spatial/4)*(spatial<=16)
        out = out*(1-influence)+value*influence
    out[labels>=0] = labels[labels>=0]
    return out.astype('float32')

def feedback_signals(p, labels, anatomy, reliability=.8, gradient_cosine=None):
    known = labels>=0
    if not known.any():
        return dict(status='quarantined',reasons=['needs_second_review'],scores={'empty_feedback':1.})
    prob, truth = p[known], labels[known]
    conflict = float(np.mean(((prob>.98)&(truth==0))|((prob<.02)&(truth==1))))
    loss = float(np.mean(-(truth*np.log(np.clip(prob,1e-6,1))+(1-truth)*np.log(np.clip(1-prob,1e-6,1)))))
    scores = dict(conflict=conflict, loss=loss, reliability=float(reliability))
    reasons=[]
    # Model conflict alone cannot reject a valid correction of a confident miss.
    for key,reason in [('vessel','on_vessel'),('disc','on_optic_disc'),('outside','outside_fov')]:
        a=anatomy.get(key)
        score=float(np.mean(a[known] & (truth==1))) if a is not None else None
        scores[key]=score
        if score is not None and score>.6:
            reasons.append(reason)
    if reliability<.55:
        reasons.append('annotator_low_reliability')
    if gradient_cosine is not None:
        scores['gradient_cosine']=float(gradient_cosine)
        if gradient_cosine<-.25:
            reasons.append('gradient_conflict')
    scores['confidence_review_flag']=float(conflict>.8 and loss>3)
    if conflict>.8 and reasons:
        reasons.append('contradicts_high_confidence')
    if reasons:
        reasons.append('needs_second_review')
    return dict(status='quarantined' if reasons else 'validated', reasons=reasons, scores=scores)

def canary_pass(previous, candidate, tolerance=None):
    tol = tolerance or TOLERANCE
    if not previous or set(previous)!=set(candidate):
        return False
    for key,old in previous.items():
        new = candidate[key]
        if not np.isfinite(old) or not np.isfinite(new):
            return False
        limit = tol['healthy_specificity_drop'] if 'specificity' in key else tol['lesion_f1_drop']
        if new < old-limit:
            return False
    return True
