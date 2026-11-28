import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewHistory} from './lesionReview.js';
import {reviewDocument,strokePoint,eraserHits,feedbackDecisions,uncertaintyRegions} from './contestReview.js';
test('lesion edits, strokes, erasure and uncertainty reviews share one undo timeline',()=>{
  let h={past:[],present:reviewDocument([]),future:[]};
  const edit=update=>{h=reviewHistory(h,{type:'edit',update});};
  edit(d=>({...d,marks:[{id:'MA-0'}]}));
  edit(d=>({...d,scribbles:[{id:'s1',points:[[1,2]]}]}));
  edit(d=>({...d,uncertaintyReviewed:['uncertain-1']}));
  edit(d=>({...d,scribbles:[]}));
  h=reviewHistory(h,{type:'undo'});assert.equal(h.present.scribbles.length,1);
  h=reviewHistory(h,{type:'undo'});assert.equal(h.present.uncertaintyReviewed.length,0);
  h=reviewHistory(h,{type:'undo'});assert.equal(h.present.scribbles.length,0);assert.equal(h.present.marks.length,1);
  h=reviewHistory(h,{type:'redo'});assert.equal(h.present.scribbles.length,1);
});
test('eraser detects crossings through long vector segments and stationary dots',()=>{
  assert.equal(eraserHits({points:[[0,0],[100,0]],brush_px:4},[50,-20],[50,20],2),true);
  assert.equal(eraserHits({points:[[0,0],[100,0]],brush_px:4},[50,10],[50,20],2),false);
  assert.equal(eraserHits({points:[[10,10]],brush_px:4},[12,10],[12,10],1),true);
});
test('coordinates are bounded in original image frame and respect exclusive service edge',()=>{
  assert.deepEqual(strokePoint({x:999,y:-1},{width:640,height:480}),[639.999,0]);
});
test('feedback uses explicit decisions while unreviewed proposals stay out',()=>{
  const m=[{id:'MA-0',source:'model',key:'MA',originalKey:'MA',state:'unreviewed'},
    {id:'HE-0',source:'model',key:'HE',originalKey:'HE',state:'rejected',note:'artifact'},
    {id:'EX-0',source:'model',key:'SE',originalKey:'EX',state:'confirmed'},
    {id:'added-1',source:'clinician',key:'MA',state:'confirmed',polygon:[[1,1],[2,1],[1,2]]}];
  assert.deepEqual(feedbackDecisions(m).map(x=>x.action),['reject','retype','add']);
});
test('uncertainty queue follows server priority and drops unusable geometry',()=>{
  const region=(id,score)=>({id,score,polygon:[[1,1],[2,1],[1,2]]});
  const result=uncertaintyRegions({review_queue:['b','a'],per_class:{MA:{regions:[region('a',.9),region('b',.3),{id:'bad',polygon:[]}]}}});
  assert.deepEqual(result.map(x=>x.id),['b','a']);
});
