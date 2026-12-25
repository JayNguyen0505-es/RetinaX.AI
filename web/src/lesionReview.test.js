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

import {keyFindings} from './lesionReview.js';

function proposal(key,id=key,confidence=null,r=5,x=100,y=100) {
  return {key,id,confidence,source:'model',state:'unreviewed',polygon:[[x-r,y],[x,y+r],[x+r,y],[x,y-r]]};
}
const findings=(grade,marks,extra={})=>keyFindings({grade,marks,size,lesions,...extra});
const mixed=['HE','EX','SE','MA','IRMA','NV'].map(key=>proposal(key));

test('grade 4 isolates NV, retaining clinician additions and excluding rejected marks',()=>{
  const added={...proposal('HE','added'),source:'clinician'};
  const rejected={...proposal('NV','rejected'),state:'rejected'};
  const f=findings(4,[...mixed,added,rejected]);
  assert.deepEqual(f.ids,new Set(['NV','added']));
  assert.equal(f.headline,'Neovascularisation');
  assert.equal(f.basis,'defining');
  assert.equal(f.shown,2);
  assert.equal(f.total,8);
  assert.deepEqual(f.hiddenByType,{HE:1,EX:1,SE:1,MA:1,IRMA:1,NV:1});
  assert.equal(findings(4,[rejected]).basis,'supporting');
});
test('grade 4 without NV selects one per supporting type by confidence then polygon area',()=>{
  const marks=[...mixed.slice(0,-1),proposal('HE','large',.2,30),proposal('HE','small',.8,3),
    proposal('HE','best',.8,5),proposal('SE','larger',null,8)];
  const f=findings(4,marks);
  assert.equal(f.basis,'supporting');
  assert.deepEqual(f.ids,new Set(['best','larger','IRMA','EX','MA']));
  assert.ok(f.notAssessed.includes('NV'));
  assert.match(f.detail,/Check the disc/);
  const absent=findings(4,[],{lesions:{classes:[{key:'NV',state:'none'}]}});
  assert.equal(absent.shown,0);
  assert.equal(absent.notAssessed.includes('NV'),false);
  assert.equal(absent.detail,f.detail);
});
test('grade 3 counts HE only, requiring 21 in every quadrant, and handles IRMA independently',()=>{
  const he=Array.from({length:84},(_,i)=>proposal('HE',i,null,3,i%2?320:100,i%4>=2?320:100));
  const irma=proposal('IRMA');
  const low=findings(3,[...he.slice(0,83),proposal('MA')]);
  assert.deepEqual(low.quadrants,[21,21,21,20]);
  assert.equal(low.basis,'supporting');
  assert.match(low.headline,/do not meet 4-2-1/);
  assert.equal(low.shown,83);
  assert.equal(findings(3,he.slice(0,80)).basis,'supporting');
  const high=findings(3,he);
  assert.deepEqual(high.quadrants,[21,21,21,21]);
  assert.equal(high.shown,84);
  assert.equal(high.basis,'defining');
  assert.equal(findings(3,[...he,irma]).shown,85);
  const only=findings(3,[he[0],irma]);
  assert.deepEqual([...only.ids],['IRMA']);
  for(const f of [low,high,only]) assert.match(f.detail,/Venous beading is not assessed by this software\./);
  assert.equal(findings(3,he,{size:null}).basis,'supporting');
});
test('grade 2 counts HE, shows best EX and SE, and reports MA separately',()=>{
  const f=findings(2,[...mixed.slice(0,4),proposal('HE',2),proposal('EX',3,.8),proposal('SE',4,.5)]);
  assert.deepEqual(f.ids,new Set(['HE',2,3,4]));
  assert.deepEqual(f.quadrants,[2,0,0,0]);
  assert.match(f.detail,/1 microaneurysm/);
  assert.equal(findings(2,[proposal('EX')]).headline,'Exudates');
  assert.equal(findings(2,[]).basis,'none');
  assert.match(findings(2,[proposal('MA')]).detail,/differs/);
});
test('grade 1 shows all MA and flags mixed evidence or missing MA',()=>{
  const f=findings(1,[...mixed,proposal('MA',2)]);
  assert.deepEqual(f.ids,new Set(['MA',2]));
  assert.match(f.detail,/Other lesion types/);
  assert.equal(findings(1,[proposal('MA')]).detail,'');
  assert.equal(findings(1,[]).basis,'none');
});
test('grade 0 offers All lesions when needed, with clinician marks always retained',()=>{
  const f=findings(0,mixed);
  assert.equal(f.shown,0);
  assert.equal(f.headline,'No diabetic retinopathy found by the model.');
  assert.match(f.detail,/6 marks.*All lesions/);
  assert.equal(findings(0,[]).detail,'');
  const added={...proposal('NV'),source:'clinician'};
  assert.equal(findings(0,[added]).shown,1);
  assert.equal(findings(0,[{...added,state:'rejected'}]).shown,0);
});
test('ungraded cases fall back to all non-rejected marks',()=>{
  const f=findings(null,[...mixed,{...proposal('HE','r'),state:'rejected'}]);
  assert.equal(f.basis,'none');
  assert.equal(f.shown,6);
  assert.equal(f.ids.has('r'),false);
});
