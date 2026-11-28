// Isolated CPU fixtures on ephemeral loopback ports; never contacts production.
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {mkdir,mkdtemp,open,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
const repo=resolve(import.meta.dirname,'../..');
const destination=resolve(process.env.RX_ARTIFACT_DIR || resolve(repo,'../browser-artifacts'));
if(destination===repo || destination.startsWith(repo+'/'))throw Error('Set RX_ARTIFACT_DIR outside the source repository');
await mkdir(destination,{recursive:true});
const root=await mkdtemp(resolve(destination,'run-'));
await mkdir(resolve(root,'verification'),{recursive:true});await mkdir(resolve(root,'logs'),{recursive:true});await mkdir(resolve(root,'tmp'),{recursive:true});
const python=process.env.CONTEST_TEST_PYTHON || 'python3';
const token=randomBytes(24).toString('hex');
const env={...process.env,RX_ARTIFACT_DIR:root,PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:resolve(repo,'ai'),TMPDIR:resolve(root,'tmp'),XDG_CACHE_HOME:resolve(root,'cache'),XDG_CONFIG_HOME:resolve(root,'config'),XDG_DATA_HOME:resolve(root,'data'),XDG_STATE_HOME:resolve(root,'state'),CONTEST_V2_ENABLED:'1',EXPLAIN_CASE_ENABLED:'1',CONTEST_RETRAIN_ENABLED:'1',CONTEST_FAKE_BACKEND:'1',CONTEST_SERVICE_TOKEN:token,CONTEST_STATE_DIR:resolve(root,'service-state')};
const children=[],files=[];
async function launch(command,args,name,{service=false}={}) {
 const file=await open(resolve(root,'logs',name+'.log'),'w');files.push(file);
 const child=spawn(command,args,{cwd:repo,env,stdio:['ignore',file.fd,file.fd]});children.push(child);
 if(service)return child;
 await new Promise((ok,fail)=>{child.once('error',fail);child.once('exit',code=>code===0?ok():fail(Error(`${name} failed (${code}); see ${root}/logs/${name}.log`)));});
}
async function freePort() {const s=createServer().listen(0,'127.0.0.1');await new Promise(ok=>s.once('listening',ok));const p=s.address().port;await new Promise(ok=>s.close(ok));return p;}
try {
 await launch(python,['-B','tests/browser/make_fixture.py'],'image');
 const aiPort=await freePort();let webPort=await freePort();while(aiPort===webPort)webPort=await freePort();
 if([aiPort,webPort].some(p=>[8000,8010,8011].includes(p)))throw Error('Reserved port rejected');
 env.RX_PORT=String(webPort);env.RX_URL=`http://127.0.0.1:${webPort}`;env.RX_AI_URL=`http://127.0.0.1:${aiPort}`;
 // Only the explicit fake backend is enabled. No weights or VLM are loaded.
 await launch('nice',['-n','10',python,'-B','-m','uvicorn','ai_fixture:app','--app-dir','tests/browser','--host','127.0.0.1','--port',String(aiPort)],'ai',{service:true});
 await launch(process.execPath,['tests/browser/fixture.mjs'],'web',{service:true});
 let ready=false;
 for(let i=0;i<100;i++) {
  try {const r=await fetch(env.RX_URL+'/api/model/versions');if(r.ok){ready=true;break;}}catch{}
  await pause(100);
 }
 if(!ready)throw Error('Fixture startup failed');
 await launch(process.execPath,['tests/server.integration.mjs'],'authenticated-server');
 await launch(process.execPath,['tests/browser/flow.mjs'],'flow');
 await writeFile(resolve(root,'DONE'),'passed\n');
 console.log(JSON.stringify({passed:true,artifacts:root,ports:{web:webPort,ai:aiPort}}));
} finally {
 for(const child of children.reverse())if(child.exitCode===null && child.signalCode===null) {
  child.kill('SIGTERM');await Promise.race([new Promise(ok=>child.once('exit',ok)),pause(5000)]);
 }
 for(const file of files)await file.close();
}
