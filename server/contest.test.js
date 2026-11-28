import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {contestRouter, aiProxy} from './contest.js';
import {createRateLimiter, userKey} from './rate-limit.js';
const row={CaseID:'case-1',ImageWidth:640,ImageHeight:480,ImagePath:'fixture',Grade:2,Lesions:'{"classes":[]}',Regions:'[]'};
const stroke={id:'s1',lesion_type:'MA',polarity:'positive',brush_px:8,points:[[10,20],[50,60]],created_at:'2026-11-29T00:00:00Z'};
const payload=()=>({model_version:'lesion-v0',reviewer_id:'spoofed',scribbles:[structuredClone(stroke)],decisions:[],reason_codes:['missed_lesion']});
async function setup(t,{enabled=true,explainEnabled=true,ai,rate=100,dbPath=':memory:'}={}) {
  const db=new DatabaseSync(dbPath), calls=[];
  const service=ai || (async(path,body,opts)=>{
    calls.push({path,body,opts});
    if(path==='/feedback/validate') return {status:'quarantined',reasons:['needs_second_review']};
    if(path==='/model/versions') return [{version:'lesion-v1',status:'candidate',canary:{passed:true}}];
    return {ok:true,answer_markdown:'Grounded answer',claims:[]};
  });
  const app=express(); app.use(express.json({limit:'2mb'}));
  const auth=(req,res,next)=>{if(!req.get('x-user'))return res.status(401).json({error:'Not signed in'}); req.doctorId=req.get('x-user');next();};
  app.use('/api',contestRouter({db,auth,ownCase:(id,user)=>id==='case-1' && ['owner','admin'].includes(user)?row:null,
    limits:[createRateLimiter({name:'contest-test',limit:rate,windowMs:60000,key:userKey})],ai:service,enabled,explainEnabled,isAdmin:id=>id==='admin',imageReader:async()=>Buffer.from('synthetic')}));
  const server=app.listen(0,'127.0.0.1'); await new Promise(ok=>server.once('listening',ok));
  t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));db.close();});
  const request=async(path,{user='owner',method='GET',body}={})=>{
    const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method,headers:{...(user?{'x-user':user}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    return {status:r.status,body:await r.json()};
  };
  return {db,request,calls};
}
test('authentication, ownership, disabled flags and admin are enforced',async t=>{
  const {request}=await setup(t);
  assert.equal((await request('/cases/case-1/feedback',{user:null})).status,401);
  assert.equal((await request('/cases/case-1/feedback',{user:'stranger'})).status,404);
  assert.equal((await request('/model/versions')).status,403);
  const disabled=await setup(t,{enabled:false,explainEnabled:false});
  assert.equal((await disabled.request('/cases/case-1/feedback')).status,503);
  assert.equal((await disabled.request('/chat/explain',{method:'POST',body:{case_id:'case-1',lang:'en'}})).status,503);
});
test('create is queued; identity and lifecycle cannot be supplied by browser',async t=>{
  const {request,db}=await setup(t);
  const r=await request('/cases/case-1/feedback',{method:'POST',body:{...payload(),status:'validated',used_in_model:'lesion-v99'}});
  assert.equal(r.status,201);assert.equal(r.body.status,'queued');
  const saved=db.prepare('SELECT * FROM contest_feedback').get(),data=JSON.parse(saved.Payload);
  assert.match(data.reviewer_id,/^[a-f0-9]{32}$/);assert.notEqual(data.reviewer_id,'spoofed');
  assert.equal(saved.UsedInModel,null);assert.equal(data.status,undefined);
  assert.equal((await request('/cases/case-1/feedback')).body.length,1);
});
test('coordinates, lesion classes, reason codes and malformed geometry are rejected',async t=>{
  const {request}=await setup(t);
  for(const transform of [p=>p.scribbles[0].points.push([640,10]),p=>p.scribbles[0].polarity='erase',p=>p.scribbles[0].brush_px=129,
    p=>p.reason_codes=['invented'],p=>p.scribbles[0].points=[],p=>p.decisions=[{lesion_id:'x',action:'add',new_type:'MA'}],p=>p.model_version='grader-custom']) {
    const p=payload();transform(p);assert.equal((await request('/cases/case-1/feedback',{method:'POST',body:p})).status,400);
  }
});
test('validation status is persisted and repeated validation is idempotent',async t=>{
  const {request,calls}=await setup(t);
  const {body}=await request('/cases/case-1/feedback',{method:'POST',body:payload()});
  const path=`/cases/case-1/feedback/${body.feedback_id}`;
  const result=await request(path+'/validate',{method:'POST',body:{}});
  assert.equal(result.body.status,'quarantined');assert.deepEqual(result.body.reasons,['needs_second_review']);
  await request(path+'/validate',{method:'POST',body:{}});
  assert.equal(calls.filter(c=>c.path==='/feedback/validate').length,1);
  assert.equal((await request(path)).body.status,'quarantined');
  assert.equal((await request(path,{user:'stranger'})).status,404);
});
test('validation outages leave durable retryable queued feedback',async t=>{
  const {request}=await setup(t,{ai:async()=>{throw Error('offline');}});
  const {body}=await request('/cases/case-1/feedback',{method:'POST',body:payload()});
  const r=await request(`/cases/case-1/feedback/${body.feedback_id}/validate`,{method:'POST',body:{}});
  assert.equal(r.body.status,'queued');assert.deepEqual(r.body.reasons,['validation_pending_retry']);
});
test('explain builds evidence from owned record and ignores client grade/image/model',async t=>{
  const {request,calls}=await setup(t);
  const r=await request('/chat/explain',{method:'POST',body:{case_id:'case-1',question:'Why?',lang:'vi',model_grade:4,image_b64:'evil',model:'huge'}});
  assert.equal(r.status,200);const c=calls[0];assert.equal(c.path,'/explain');assert.equal(c.body.model_grade,2);
  assert.equal(c.body.image_b64,Buffer.from('synthetic').toString('base64'));assert.equal(c.body.model,undefined);
  assert.equal(c.body.reviewer.id.length,32);
  assert.equal((await request('/chat/explain',{method:'POST',body:{case_id:'case-1',lang:'en'},user:'stranger'})).status,404);
});
test('existing limiter caps expensive contest and explain calls',async t=>{
  const {request}=await setup(t,{rate:1});
  const data={method:'POST',body:{case_id:'case-1',lang:'en'}};
  assert.equal((await request('/chat/explain',data)).status,200);
  assert.equal((await request('/chat/explain',data)).status,429);
});
test('promotion requires a passed candidate before upstream mutation',async t=>{
  const calls=[];const {request}=await setup(t,{ai:async(path)=>{calls.push(path);return path==='/model/versions'?[{version:'lesion-v1',status:'candidate',canary:{passed:false}}]:{ok:true};}});
  const r=await request('/model/promote',{user:'admin',method:'POST',body:{version:'lesion-v1'}});
  assert.equal(r.status,409);assert.deepEqual(calls,['/model/versions']);
  assert.equal((await request('/model/retrain',{user:'owner',method:'POST',body:{}})).status,403);
});
test('jobs, rollback and retrain send admin context without arbitrary client parameters',async t=>{
  const {request,calls}=await setup(t);
  assert.equal((await request('/model/jobs/job-1',{user:'admin'})).status,200);
  await request('/model/retrain',{user:'admin',method:'POST',body:{auto_promote:true,command:'bad'}});
  await request('/model/rollback',{user:'admin',method:'POST',body:{to_version:'lesion-v0'}});
  assert.ok(calls.every(c=>c.opts.admin===true));
  assert.deepEqual(Object.keys(calls.find(c=>c.path==='/model/retrain').body),['requested_by']);
  assert.deepEqual(calls.at(-1).body,{to_version:'lesion-v0'});
});
test('AI proxy uses pinned origin/token and bounded errors',async()=>{
  const calls=[];const proxy=aiProxy({baseUrl:'http://127.0.0.1:5290/',token:'test-service-token',fetchImpl:async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({ok:true}));}});
  await proxy('/explain',{case_id:'x'},{admin:true});
  assert.equal(calls[0].url,'http://127.0.0.1:5290/explain');assert.equal(calls[0].options.headers['X-Contest-Admin'],'1');
  assert.equal(calls[0].options.headers['X-Contest-Token'],'test-service-token');
  await assert.rejects(aiProxy({})('/explain',{}),/not configured/);
});

test('queued feedback survives reopening the SQLite file',async t=>{
  const dir=await mkdtemp(resolve(import.meta.dirname,'../../verification/t/feedback-'));
  const file=resolve(dir,'feedback.sqlite');
  const {request}=await setup(t,{dbPath:file});
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {body}=await request('/cases/case-1/feedback',{method:'POST',body:payload()});
  const reopened=new DatabaseSync(file);
  try {assert.equal(reopened.prepare('SELECT Status FROM contest_feedback WHERE FeedbackID=?').get(body.feedback_id).Status,'queued');}
  finally{reopened.close();}
});

test('free-text feedback notes remain in local storage and are excluded from AI payloads',async t=>{
  const {request,calls,db}=await setup(t);
  const data={...payload(),note:'Local review note',decisions:[{lesion_id:'MA-0',action:'confirm',note:'Local mark note'}]};
  const created=await request('/cases/case-1/feedback',{method:'POST',body:data});
  await request(`/cases/case-1/feedback/${created.body.feedback_id}/validate`,{method:'POST',body:{}});
  const validation=calls.find(c=>c.path==='/feedback/validate').body.feedback;
  assert.equal(validation.note,undefined);assert.equal(validation.decisions[0].note,undefined);
  const saved=JSON.parse(db.prepare('SELECT Payload FROM contest_feedback WHERE FeedbackID=?').get(created.body.feedback_id).Payload);
  assert.equal(saved.note,'Local review note');
  db.prepare("UPDATE contest_feedback SET Status='validated' WHERE FeedbackID=?").run(created.body.feedback_id);
  await request('/chat/explain',{method:'POST',body:{case_id:'case-1',lang:'en'}});
  const evidence=calls.find(c=>c.path==='/explain').body.validated_feedback[0];
  assert.equal(evidence.note,undefined);assert.equal(evidence.decisions[0].note,undefined);
});

test('successful promotion is still acknowledged if the follow-up status synchronization fails',async t=>{
  let reads=0;
  const {request}=await setup(t,{ai:async path=>{
    if(path==='/model/versions') {if(++reads>1)throw Error('temporarily unavailable');return [{version:'lesion-v1',status:'candidate',canary:{passed:true}}];}
    return {version:'lesion-v1',status:'active'};
  }});
  const result=await request('/model/promote',{user:'admin',method:'POST',body:{version:'lesion-v1'}});
  assert.equal(result.status,200);assert.equal(result.body.status,'active');assert.equal(result.body.feedback_sync_pending,true);
});
