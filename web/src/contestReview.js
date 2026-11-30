import {TYPE_KEYS} from './lesionReview.js';
export const FEEDBACK_REASONS = [
  ['missed_lesion','Missed lesion'],['false_positive','False positive'],['wrong_type','Wrong lesion type'],
  ['boundary','Boundary correction'],['image_quality','Image quality'],['other','Other'],
];
export function reviewDocument(marks) {return {marks,scribbles:[],uncertaintyReviewed:[]};}
export function strokePoint(point,frame) {
  return [Math.max(0,Math.min(frame.width-.001,point.x)),Math.max(0,Math.min(frame.height-.001,point.y))];
}
export function distanceToSegment(p,a,b) {
  const dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
  const t=den ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den)) : 0;
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
}
export function eraserHits(stroke,from,to,radius) {
  const points=stroke.points;
  const r=radius+stroke.brush_px/2;
  const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const intersects=(a,b,c,d)=>Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]))<=Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0]))
    && Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]))<=Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]))
    && orient(a,b,c)*orient(a,b,d)<=0 && orient(c,d,a)*orient(c,d,b)<=0;
  for(let i=0;i<points.length;i++) {
    const a=points[Math.max(0,i-1)],b=points[i];
    if(intersects(a,b,from,to) || Math.min(distanceToSegment(a,from,to),distanceToSegment(b,from,to),distanceToSegment(from,a,b),distanceToSegment(to,a,b))<=r) return true;
  }
  return false;
}
export function feedbackDecisions(marks) {
  return marks.filter(m=>m.source==='clinician' || m.state!=='unreviewed' || m.key!==m.originalKey).map(m=>({
    lesion_id:m.id,action:m.source==='clinician'?'add':m.state==='rejected'?'reject':m.key!==m.originalKey?'retype':'confirm',
    ...(m.source==='clinician' || m.key!==m.originalKey?{new_type:m.key}:{}),...(m.source==='clinician'?{polygon:m.polygon}:{}),...(m.note?{note:m.note}:{})}));
}
export function uncertaintyRegions(data) {
  const regions=TYPE_KEYS.flatMap(key=>(data?.per_class?.[key]?.regions || []).filter(r=>r.id && Array.isArray(r.polygon) && r.polygon.length>=3 && r.polygon.every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite))).map(r=>({...r,key})));
  const rank=new Map((data?.review_queue || []).map((id,i)=>[id,i]));
  return regions.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity) || b.score-a.score);
}
