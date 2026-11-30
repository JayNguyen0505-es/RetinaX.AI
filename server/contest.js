import express from 'express';
import {randomUUID, createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

export const LESION_TYPES = ['MA','HE','EX','SE','IRMA','NV'];
export const REASON_CODES = ['missed_lesion','false_positive','wrong_type','boundary','image_quality','other'];
const fail = (status, message) => {throw Object.assign(new Error(message), {status});};
const text = (value, max) => typeof value === 'string' && value.length <= max;
const versionOK = value => typeof value === 'string' && /^lesion-v[0-9]+$/.test(value);
export const adminFor = id => new Set((process.env.CONTEST_ADMIN_IDS || '').split(',').map(x=>x.trim()).filter(Boolean)).has(id);
export function validateFeedback(body, row) {
  if (!versionOK(body?.model_version)) fail(400,'A lesion model version is required');
  if (!Number.isFinite(row.ImageWidth) || !Number.isFinite(row.ImageHeight) || row.ImageWidth<=0 || row.ImageHeight<=0) fail(409,'Original image dimensions are required');
  const point = p => Array.isArray(p) && p.length===2 && p.every(Number.isFinite) && p[0]>=0 && p[0]<row.ImageWidth && p[1]>=0 && p[1]<row.ImageHeight;
  if (!Array.isArray(body.scribbles) || body.scribbles.length>256 || !Array.isArray(body.decisions) || body.decisions.length>512) fail(400,'Invalid feedback size');
  const ids = new Set();
  for (const s of body.scribbles) {
    if (!s || !text(s.id,100) || !s.id || ids.has(s.id) || !LESION_TYPES.includes(s.lesion_type) || !['positive','negative'].includes(s.polarity)
      || !Number.isFinite(s.brush_px) || s.brush_px<=0 || s.brush_px>128 || !Array.isArray(s.points) || !s.points.length || s.points.length>4096
      || !s.points.every(point) || !text(s.created_at,40) || !Number.isFinite(Date.parse(s.created_at))) fail(400,'Invalid scribble geometry');
    ids.add(s.id);
  }
  for (const d of body.decisions) {
    if (!d || !text(d.lesion_id,100) || !d.lesion_id || !['confirm','reject','retype','add'].includes(d.action)
      || (['retype','add'].includes(d.action) && !LESION_TYPES.includes(d.new_type))
      || (d.note!=null && !text(d.note,1000))
      || (d.polygon!=null && (!Array.isArray(d.polygon) || d.polygon.length<3 || d.polygon.length>4096 || !d.polygon.every(point)))
      || (d.action==='add' && !d.polygon)) fail(400,'Invalid lesion decision');
  }
  if (!body.scribbles.length && !body.decisions.length) fail(400,'Feedback needs a stroke or decision');
  if (!Array.isArray(body.reason_codes) || !body.reason_codes.length || !body.reason_codes.every(x=>REASON_CODES.includes(x))) fail(400,'Choose a supported reason code');
  if (body.note!=null && !text(body.note,2000)) fail(400,'Note is too long');
  // Identity, lifecycle and evidence fields always come from the server.
  return {model_version:body.model_version, scribbles:body.scribbles.map(({id,lesion_type,polarity,brush_px,points,created_at})=>({id,lesion_type,polarity,brush_px,points,created_at})),
    decisions:body.decisions.map(({lesion_id,action,new_type,polygon,note})=>({lesion_id,action,new_type,polygon,note})), reason_codes:body.reason_codes, note:body.note || ''};
}
export function geometryFeedback({note:_note,decisions=[],...rest}) {
  return {...rest,decisions:decisions.map(({note:_decisionNote,...decision})=>decision)};
}
export function initFeedbackSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS contest_feedback (
    FeedbackID TEXT PRIMARY KEY, CaseID TEXT NOT NULL, DoctorID TEXT NOT NULL,
    Payload TEXT NOT NULL, Status TEXT NOT NULL DEFAULT 'queued', Reasons TEXT NOT NULL DEFAULT '[]',
    UsedInModel TEXT, CreatedAt TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_contest_feedback_case ON contest_feedback(CaseID, DoctorID, CreatedAt);`);
}
export function aiProxy({baseUrl, token='', fetchImpl=fetch}) {
  return async (route, payload, {admin=false}={}) => {
    if (!baseUrl) fail(503,'Contest AI service is not configured');
    const response=await fetchImpl(`${baseUrl.replace(/\/$/,'')}${route}`, {method:payload===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',...(token?{'X-Contest-Token':token}:{}),...(admin?{'X-Contest-Admin':'1'}:{})},
      ...(payload===undefined?{}:{body:JSON.stringify(payload)}), signal:AbortSignal.timeout(90000)}).catch(()=>fail(503,'Contest AI service is unavailable'));
    const result=await response.json().catch(()=>({}));
    if(!response.ok) fail([400,404,409,422,429,503].includes(response.status)?response.status:502, typeof result.detail==='string'?result.detail:'Contest AI request failed');
    return result;
  };
}
export function contestRouter({db, auth, ownCase, limits=[], explainLimits=limits, ai, enabled=false, explainEnabled=false, isAdmin=adminFor, imageReader=readFile}) {
  initFeedbackSchema(db);
  const router=express.Router();
  const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
  router.use(auth, (_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const gate=(_req,_res,next)=>enabled?next():next(Object.assign(new Error('Contest review is disabled'),{status:503}));
  const admin=(req,_res,next)=>isAdmin(req.doctorId)?next():next(Object.assign(new Error('Administrator access required'),{status:403}));
  const owned=req=>{const row=ownCase(req.params.id || req.body?.case_id,req.doctorId);if(!row)fail(404,'Case not found');return row;};
  const pseudonym=id=>createHash('sha256').update(`retinax-reviewer:${id}`).digest('hex').slice(0,32);
  const evidence=async(row,req)=>({case_id:row.CaseID, image_b64:(await imageReader(row.ImagePath)).toString('base64'), image_size:[row.ImageWidth,row.ImageHeight],
    model_grade:row.Grade, validated_feedback:db.prepare("SELECT FeedbackID, Payload FROM contest_feedback WHERE CaseID=? AND DoctorID=? AND Status='validated' ORDER BY CreatedAt DESC LIMIT 20").all(row.CaseID,req.doctorId).map(f=>({...geometryFeedback(JSON.parse(f.Payload)),feedback_id:f.FeedbackID})), lesions:JSON.parse(row.Lesions || 'null'), regions:JSON.parse(row.Regions || '[]'),
    reviewer:{id:pseudonym(req.doctorId),agreement:row.Agreement,corrected_grade:row.CorrectedGrade}, model_version:row.LesionModelVersion || req.body?.model_version});
  const dto=row=>({feedback_id:row.FeedbackID,status:row.Status,reasons:JSON.parse(row.Reasons),...(row.UsedInModel?{used_in_model:row.UsedInModel}:{}),created_at:row.CreatedAt});
  const feedbackRow=req=>{owned(req);const row=db.prepare('SELECT * FROM contest_feedback WHERE FeedbackID=? AND CaseID=? AND DoctorID=?').get(req.params.feedbackId,req.params.id,req.doctorId);if(!row)fail(404,'Feedback not found');return row;};
  async function validate(row,req) {
    if(row.Status!=='queued') return row;
    try {
      const record=owned(req);
      const feedback={...geometryFeedback(JSON.parse(row.Payload)),feedback_id:row.FeedbackID,case_id:row.CaseID};
      const result=await ai('/feedback/validate',{feedback,...await evidence(record,req)});
      if(!['validated','quarantined','rejected'].includes(result.status) || !Array.isArray(result.reasons) || !result.reasons.every(x=>text(x,200))) fail(502,'Invalid validation response');
      db.prepare("UPDATE contest_feedback SET Status=?, Reasons=? WHERE FeedbackID=? AND Status='queued'").run(result.status,JSON.stringify(result.reasons),row.FeedbackID);
    } catch {
      db.prepare("UPDATE contest_feedback SET Reasons=? WHERE FeedbackID=? AND Status='queued'").run('["validation_pending_retry"]',row.FeedbackID);
    }
    return db.prepare('SELECT * FROM contest_feedback WHERE FeedbackID=?').get(row.FeedbackID);
  }
  router.get('/contest/config',(req,res)=>res.json({enabled,explain_enabled:explainEnabled,admin:isAdmin(req.doctorId),reason_codes:REASON_CODES}));
  router.post('/cases/:id/feedback',gate,...limits,wrap(async(req,res)=>{
    const row=owned(req), payload=validateFeedback(req.body,row);
    if(row.LesionModelVersion && payload.model_version!==row.LesionModelVersion) fail(409,'Feedback version differs from the saved evidence');
    payload.reviewer_id=pseudonym(req.doctorId);
    const id=randomUUID();
    db.prepare('INSERT INTO contest_feedback(FeedbackID,CaseID,DoctorID,Payload,CreatedAt) VALUES(?,?,?,?,?)').run(id,row.CaseID,req.doctorId,JSON.stringify(payload),new Date().toISOString());
    res.status(201).json({feedback_id:id,status:'queued'});
  }));
  router.get('/cases/:id/feedback',gate,...limits,wrap(async(req,res)=>{
    owned(req);
    const rows=db.prepare('SELECT * FROM contest_feedback WHERE CaseID=? AND DoctorID=? ORDER BY CreatedAt DESC LIMIT 512').all(req.params.id,req.doctorId);
    if(rows.length) try {
      const updates=await ai('/feedback/status',{case_id:req.params.id,feedback_ids:rows.map(r=>r.FeedbackID)});
      if(Array.isArray(updates)) for(const update of updates) {
        if(!rows.some(r=>r.FeedbackID===update.feedback_id) || !['validated','quarantined','rejected'].includes(update.status)
          || !Array.isArray(update.reasons) || !update.reasons.every(r=>text(r,200))) continue;
        const used=versionOK(update.used_in_model)?update.used_in_model:null;
        db.prepare('UPDATE contest_feedback SET Status=?,Reasons=?,UsedInModel=COALESCE(?,UsedInModel) WHERE FeedbackID=? AND CaseID=? AND DoctorID=?')
          .run(update.status,JSON.stringify(update.reasons),used,update.feedback_id,req.params.id,req.doctorId);
      }
    } catch {} // Local queue remains readable during service outages.
    res.json(db.prepare('SELECT * FROM contest_feedback WHERE CaseID=? AND DoctorID=? ORDER BY CreatedAt DESC LIMIT 512').all(req.params.id,req.doctorId).map(dto));
  }));
  router.get('/cases/:id/feedback/:feedbackId',gate,...limits,wrap(async(req,res)=>res.json(dto(feedbackRow(req)))));
  router.post('/cases/:id/feedback/:feedbackId/validate',gate,...limits,wrap(async(req,res)=>res.json(dto(await validate(feedbackRow(req),req)))));
  router.post('/cases/:id/uncertainty',gate,...limits,wrap(async(req,res)=>res.json(await ai('/uncertainty',await evidence(owned(req),req)))));
  router.post('/cases/:id/refine',gate,...limits,wrap(async(req,res)=>{
    const row=owned(req), payload=validateFeedback({...req.body,reason_codes:req.body.reason_codes || ['other']},row);
    res.json(await ai('/refine',{...await evidence(row,req),...payload}));
  }));
  router.get('/model/versions',gate,admin,...limits,wrap(async(_req,res)=>res.json(await ai('/model/versions',undefined,{admin:true}))));
  router.get('/model/jobs/:jobId',gate,admin,...limits,wrap(async(req,res)=>{
    if(!/^[\w-]{1,100}$/.test(req.params.jobId)) fail(400,'Invalid job id');
    res.json(await ai(`/model/jobs/${req.params.jobId}`,undefined,{admin:true}));
  }));
  for(const action of ['retrain','promote','rollback']) router.post(`/model/${action}`,gate,admin,...limits,wrap(async(req,res)=>{
    const key=action==='rollback'?'to_version':'version';
    if(action!=='retrain' && !versionOK(req.body?.[key])) fail(400,'Invalid model version');
    if(action==='promote') {
      const versions=await ai('/model/versions',undefined,{admin:true});
      const candidate=versions.find(v=>v.version===req.body.version);
      if(candidate?.status!=='candidate' || candidate?.canary?.passed!==true) fail(409,'Candidate has not passed anchor checks');
    }
    const result=await ai(`/model/${action}`,action==='retrain'?{requested_by:pseudonym(req.doctorId)}:{[key]:req.body[key]},{admin:true});
    if(action==='promote') try {
      const versions=await ai('/model/versions',undefined,{admin:true});
      const active=versions.find(v=>v.version===req.body.version && v.status==='active');
      for(const id of active?.trained_on_feedback_ids || []) db.prepare("UPDATE contest_feedback SET UsedInModel=? WHERE FeedbackID=? AND Status='validated'").run(active.version,id);
    } catch {
      return res.json({...result,feedback_sync_pending:true});
    }
    res.json(result);
  }));
  router.post('/chat/explain',...explainLimits,wrap(async(req,res)=>{
    if(!explainEnabled) fail(503,'Image-grounded explanations are disabled');
    if(!['vi','en'].includes(req.body?.lang) || (req.body.question!=null && !text(req.body.question,2000))) fail(400,'Invalid explanation question or language');
    const row=owned(req);
    if(!Number.isInteger(row.Grade)) fail(409,'Case must be graded first');
    res.json(await ai('/explain',{...await evidence(row,req),question:req.body.question || '',lang:req.body.lang}));
  }));
  router.use((err,_req,res,_next)=>res.status(err.status || 500).json({error:err.status?err.message:'Contest request failed'}));
  return router;
}
