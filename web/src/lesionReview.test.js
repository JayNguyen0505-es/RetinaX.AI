import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMarks, sourceClasses, previewGrade, reviewHistory, addedMark, traceDiff, exportReview} from './lesionReview.js';
const size={width:640,height:640};
const poly=[[20,20],[40,20],[30,40]];
const lesions={assessed:true,classes:[
  {key:'MA',state:'found',count:1,polygons:[poly]},
  {key:'HE',state:'none',count:0,polygons:[]},
  {key:'NV',state:'not_assessed',count:1,polygons:[poly]},
]};
test('withheld and absent evidence retain their distinct contract states',()=>{
  assert.deepEqual(initialMarks(lesions).map(m=>m.key),['MA']);
  assert.equal(sourceClasses(lesions).find(c=>c.key==='HE').state,'none');
  assert.equal(sourceClasses(null).every(c=>c.state==='not_assessed'),true);
  assert.equal(initialMarks(null).length,0);
});
test('a missing assessment cannot imply a grade-zero negative finding',()=>{
  const p=previewGrade([],null,size);
  assert.equal(p.incomplete,true);
  assert.equal(p.unknown.length,6);
  assert.equal(previewGrade(initialMarks(lesions),lesions,size).grade,1);
  assert.equal(previewGrade(initialMarks(lesions),lesions,null).grade,null);
});
test('unlocalized/malformed detections suppress numeric preview instead of discarding them',()=>{
  const partial={classes:[{key:'MA',state:'found',count:3,polygons:[poly,[[NaN,3],[2,3],[4,5]]]}]};
  assert.equal(initialMarks(partial).length,1);
  assert.equal(previewGrade(initialMarks(partial),partial,size).grade,null);
});
test('reject, retype, addition and undo/redo recompute from the same original evidence',()=>{
  const marks=initialMarks(lesions), original=JSON.stringify(lesions);
  let h={past:[],present:marks,future:[]};
  h=reviewHistory(h,{type:'edit',update:xs=>xs.map(m=>({...m,state:'rejected'}))});
  assert.equal(previewGrade(h.present,lesions,size).counts.MA,0);
  h=reviewHistory(h,{type:'undo'});
  assert.equal(previewGrade(h.present,lesions,size).counts.MA,1);
  h=reviewHistory(h,{type:'redo'});
  assert.equal(h.present[0].state,'rejected');
  h=reviewHistory(h,{type:'undo'});
  h=reviewHistory(h,{type:'edit',update:xs=>xs.map(m=>({...m,key:'HE',state:'confirmed'}))});
  assert.equal(previewGrade(h.present,lesions,size).grade,2);
  assert.equal(h.future.length,0);
  const nv=addedMark({x:600,y:620},{x:650,y:660},'NV',size,'added-1');
  assert.equal(previewGrade([nv],lesions,size).grade,4);
  assert.ok(nv.polygon.every(([x,y])=>x>=0 && x<=640 && y>=0 && y<=640));
  assert.equal(JSON.stringify(lesions),original);
  assert.equal(exportReview('case',2,lesions,size,h.present).modelGrade,2);
});
test('diff exposes both removed and added rationale with readable labels',()=>{
  assert.deepEqual(traceDiff(['MA 1','NV unknown'],['HE 1','NV unknown']),[
    {kind:'removed',text:'MA 1'},{kind:'added',text:'HE 1'},{kind:'unchanged',text:'NV unknown'}]);
});
test('a note is one undoable transaction and a new decision breaks that transaction',()=>{
  const marks=initialMarks(lesions);
  let h={past:[],present:marks,future:[]};
  for(const note of ['s','sy','synthetic note']) h=reviewHistory(h,{type:'edit',group:'note:MA-0',update:xs=>xs.map(m=>({...m,note}))});
  assert.equal(h.past.length,1);
  h=reviewHistory(h,{type:'undo'});
  assert.equal(h.present[0].note,'');
  h=reviewHistory(h,{type:'redo'});
  assert.equal(h.present[0].note,'synthetic note');
  h=reviewHistory(h,{type:'edit',update:xs=>xs.map(m=>({...m,state:'confirmed'}))});
  h=reviewHistory(h,{type:'edit',group:'note:MA-0',update:xs=>xs.map(m=>({...m,note:'new note'}))});
  assert.equal(h.past.length,3);
});
test('severe proxy requires evidence in every quadrant; a few haemorrhages are moderate',()=>{
  const assessed={classes:['MA','HE','EX','SE','IRMA','NV'].map(key=>({key,state:'none',count:0,polygons:[]}))};
  const he=[];
  for(const [q,[x,y]] of [[100,100],[500,100],[100,500],[500,500]].entries()) {
    for(let i=0;i<21;i++) he.push(addedMark({x,y},{x,y},'HE',size,`${q}-${i}`));
  }
  assert.equal(previewGrade(he,assessed,size).grade,3);
  assert.equal(previewGrade(he.slice(0,-1),assessed,size).grade,2);
  assert.equal(previewGrade([addedMark({x:100,y:100},{x:100,y:100},'IRMA',size,'irma-1')],assessed,size).grade,2);
});
