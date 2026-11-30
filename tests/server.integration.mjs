import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createServer as netServer} from 'node:net';
import {mkdir,writeFile,open,rm,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import jwt from '../server/node_modules/jsonwebtoken/index.js';
const repo=resolve(import.meta.dirname,'..');
const root=resolve(process.env.RX_ARTIFACT_DIR),dataDir=resolve(root,'verification/auth-state');
await rm(dataDir,{recursive:true,force:true});await mkdir(dataDir,{recursive:true});
process.env.VAR_DIR=dataDir;
const {db}=await import('../server/db.js');
const now=new Date().toISOString(),caseId='auth-synthetic';
for(const id of ['owner','admin','other'])db.prepare('INSERT OR IGNORE INTO doctors(DoctorID,FullName,Email,PasswordHash,CreatedAt) VALUES(?,?,?,?,?)').run(id,'Synthetic reviewer',`${id}@invalid.test`,'unused',now);
db.prepare('INSERT OR IGNORE INTO cases(CaseID,DoctorID,PatientCode,EyePosition,ImagePath,Status,CreatedAt) VALUES(?,?,?,?,?,?,?)').run(caseId,'owner','SYNTHETIC','OD',resolve(root,'synthetic.png'),'GRADED',now);
db.prepare('INSERT OR IGNORE INTO predictions(PredictionID,CaseID,Grade,ImageWidth,ImageHeight,Lesions,LesionModelVersion,CreatedAt) VALUES(?,?,?,?,?,?,?,?)').run('prediction-fixture',caseId,2,640,640,'{"classes":[]}','lesion-v0',now);
const checks=[];let modelRequest,lesionVersion='lesion-v0';
const ollama=createServer(async(req,res)=>{let body='';for await(const b of req)body+=b;if(req.method==='GET'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({model_loaded:true}));}if(req.url.startsWith('/infer')){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({grade:2,image_size:[640,640],model_version:lesionVersion,lesions:{classes:[]},regions:[],heatmap_cam_png_base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/n1cAAAAASUVORK5CYII='}));}modelRequest=JSON.parse(body);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:{content:'General chat remains available'},done_reason:'stop'}));}).listen(0,'127.0.0.1');await new Promise(ok=>ollama.once('listening',ok));
const probe=netServer().listen(0,'127.0.0.1');await new Promise(ok=>probe.once('listening',ok));const port=probe.address().port;await new Promise(ok=>probe.close(ok));
const secret='rx2-synthetic-session-secret-for-tests';
const logfile=await open(resolve(root,'logs/auth-server.log'),'w');
const child=spawn(process.execPath,['server.js'],{cwd:resolve(repo,'server'),env:{...process.env,PORT:String(port),SEED_DEMO:'0',JWT_SECRET:secret,CONTEST_V2_ENABLED:'1',EXPLAIN_CASE_ENABLED:'1',CONTEST_ADMIN_IDS:'admin',CONTEST_AI_URL:process.env.RX_AI_URL,AI_URL:`http://127.0.0.1:${ollama.address().port}`,CONTEST_SERVICE_TOKEN:process.env.CONTEST_SERVICE_TOKEN,OLLAMA_URL:`http://127.0.0.1:${ollama.address().port}`},stdio:['ignore',logfile.fd,logfile.fd]});
await writeFile(resolve(root,'logs/auth-server.pid'),String(child.pid));
const request=async(path,{user='owner',method='GET',body,form}={})=>{
 const cookie=user?`rx=${jwt.sign({sub:user,epo:0,jti:'fixture-'+user},secret,{expiresIn:'5m'})}`:'';
 const res=await fetch(`http://127.0.0.1:${port}/api${path}`,{method,headers:{...(form?{}:{'Content-Type':'application/json'}),Cookie:cookie},...(form?{body:form}:body?{body:JSON.stringify(body)}:{})});return {status:res.status,body:await res.json().catch(()=>null)};
};
try {
 for(let i=0;i<50;i++){try{await request('/me');break;}catch{await new Promise(ok=>setTimeout(ok,100));}}
 assert.equal((await request('/cases/'+caseId+'/feedback',{user:null})).status,401);checks.push('real JWT middleware protects feedback');
 assert.equal((await request('/cases/'+caseId+'/feedback',{user:'other'})).status,404);checks.push('real case ownership conceals other reviewers cases');
 assert.equal((await request('/model/versions')).status,403);checks.push('admin ids do not include ordinary accounts');
 assert.equal((await request('/contest/config',{user:'admin'})).body.admin,true);checks.push('explicit administrator allowlist is exposed through capability response');
 assert.equal((await request('/model/versions',{user:'admin'})).status,200);checks.push('admin model registry reaches private AI service');
 const data={model_version:'lesion-v0',reviewer_id:'forged',scribbles:[{id:'s-auth',lesion_type:'MA',polarity:'negative',brush_px:8,points:[[15,15],[25,25]],created_at:now}],decisions:[],reason_codes:['false_positive']};
 const created=await request('/cases/'+caseId+'/feedback',{method:'POST',body:data});assert.equal(created.status,201);assert.equal(created.body.status,'queued');checks.push('feedback is durable in real application SQLite');
 const saved=db.prepare('SELECT Payload FROM contest_feedback WHERE FeedbackID=?').get(created.body.feedback_id);assert.notEqual(JSON.parse(saved.Payload).reviewer_id,'forged');checks.push('reviewer identity is derived from authenticated account');
 assert.equal((await request('/cases/'+caseId+'/feedback',{method:'POST',body:{...data,model_version:'lesion-v99'}})).status,409);checks.push('feedback version is bound to recorded lesion evidence');
 const explained=await request('/chat/explain',{method:'POST',body:{case_id:caseId,question:'Explain evidence',lang:'en',model_grade:4}});assert.equal(explained.status,200);assert.equal(explained.body.grade,2);checks.push('grounded explain takes grade and image from the owned record');
 const chat=await request('/chat?stream=0',{method:'POST',body:{messages:[{role:'user',content:'How do I upload a case?'}]}});assert.equal(chat.body.reply,'General chat remains available');assert.equal(modelRequest.model,'qwen3.5:4b');checks.push('existing general chat still uses its pinned model and response shape');
 assert.equal(db.prepare('SELECT Grade FROM predictions WHERE CaseID=?').get(caseId).Grade,2);assert.equal(db.prepare('SELECT Agreement FROM cases WHERE CaseID=?').get(caseId).Agreement,null);checks.push('feedback and explanation leave saved grade and clinical assessment untouched');
 const list=await request('/cases/'+caseId+'/feedback');assert.ok(list.body.some(f=>f.feedback_id===created.body.feedback_id));checks.push('case-scoped feedback list returns durable items');
 const form=new FormData();form.set('patientCode','SYNTHETIC-UPLOAD');form.set('birthYear','1980');form.set('eyePosition','OD');form.set('image',new Blob([await readFile(resolve(root,'synthetic.png'))],{type:'image/jpeg'}),'synthetic.jpg');
 const upload=await request('/cases',{method:'POST',form});assert.equal(upload.status,201,JSON.stringify(upload));assert.equal(upload.body.modelVersion,'lesion-v0');checks.push('new uploads persist lesion model provenance');
 lesionVersion='lesion-v1';
 const redrawn=await request('/cases/'+upload.body.id+'/explain?ccem=0',{method:'POST',body:{}});assert.equal(redrawn.status,200,JSON.stringify(redrawn));assert.equal(redrawn.body.modelVersion,'lesion-v1');assert.equal(redrawn.body.grade,2);checks.push('redraw updates lesion provenance while preserving model grade');
 db.prepare('INSERT INTO cases(CaseID,DoctorID,PatientCode,EyePosition,ImagePath,Status,CreatedAt) VALUES(?,?,?,?,?,?,?)').run('failed-fixture','owner','SYNTHETIC-FAILED','OD',resolve(root,'synthetic.png'),'FAILED',now);
 const retry=await request('/cases/failed-fixture/regrade',{method:'POST',body:{}});assert.equal(retry.status,200,JSON.stringify(retry));assert.equal(retry.body.modelVersion,'lesion-v1');checks.push('retry after failed grading persists lesion version');
 // Only the newly uploaded copy is deleted; the shared synthetic fixture is retained.
 const deleted=await request('/cases/'+upload.body.id,{method:'DELETE'});assert.equal(deleted.status,204);checks.push('case deletion remains available with the new feedback schema');
 await writeFile(resolve(root,'verification/auth-integration-results.json'),JSON.stringify({passed:checks.length,checks,ports:{api:port,ollama_fixture:ollama.address().port}},null,2));console.log(`${checks.length} authenticated application integration checks passed`);
}finally{child.kill('SIGTERM');await new Promise(ok=>child.exitCode!==null || child.signalCode!==null?ok():child.once('exit',ok));ollama.closeAllConnections();await new Promise(ok=>ollama.close(ok));db.close();await logfile.close();}
