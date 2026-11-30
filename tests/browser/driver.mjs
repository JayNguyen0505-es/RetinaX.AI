// Dependency-free headless Chromium driver, adapted from W's CDP harness.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
export async function browser() {
  const origin=process.env.RX_URL || 'http://127.0.0.1:5282';
  const artifacts=resolve(process.env.RX_ARTIFACT_DIR);
  await mkdir(resolve(artifacts,'logs'),{recursive:true});
  await mkdir(resolve(artifacts,'screenshots'),{recursive:true});
  const dir=await mkdtemp(resolve(artifacts,'logs/profile-'));
  const child=spawn(process.env.CHROMIUM_BIN || 'chromium',['--headless','--remote-debugging-port=0',`--user-data-dir=${dir}`,
    '--disable-gpu','--disable-software-rasterizer','--no-first-run','--no-default-browser-check','--disable-background-networking','about:blank'],
    {stdio:['ignore','ignore','pipe']});
  const errors=[], dialogs=[], dialogDecisions=[];
  child.stderr.on('data',()=>{});
  const eventually=async fn=>{
    for(let i=0;i<300;i++) {try {const r=await fn();if(r)return r;}catch{} await pause(100);}
    throw Error('Browser condition timed out');
  };
  let ws;
  try {
    const port=await eventually(async()=>+(await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0]);
    const target=(await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t=>t.type==='page');
    ws=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
    let id=0;const pending=new Map();
    ws.addEventListener('message',({data})=>{
      const m=JSON.parse(data);
      if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if(m.method==='Runtime.consoleAPICalled' && m.params.type==='error') errors.push(m.params.args.map(a=>a.value || a.description).join(' '));
      if(m.method==='Page.javascriptDialogOpening') {dialogs.push(m.params);send('Page.handleJavaScriptDialog',{accept:dialogDecisions.length ? dialogDecisions.shift() : true});}
      if(pending.has(m.id)) {const {ok,fail}=pending.get(m.id);pending.delete(m.id);m.error ? fail(Error(m.error.message)) : ok(m.result);}
    });
    const send=(method,params={})=>new Promise((ok,fail)=>{const next=++id;pending.set(next,{ok,fail});ws.send(JSON.stringify({id:next,method,params}));});
    const evaluate=async expression=>{
      const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const click=async selector=>{
      const rect=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing element');e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await mouse(rect.x,rect.y);
    };
    async function mouse(x,y,count=1) {
      for(const type of ['mouseMoved','mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'?'none':'left',buttons:type==='mousePressed'?1:0,clickCount:type==='mouseMoved'?0:count});
    }
    const key=async(key,modifiers=0)=>{
      const special={Escape:27,Tab:9,Enter:13,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,' ':32};
      const windowsVirtualKeyCode=special[key] || key.toUpperCase().charCodeAt(0);
      const code=/^[a-z]$/i.test(key)?`Key${key.toUpperCase()}`:/^[0-9]$/.test(key)?`Digit${key}`:key;
      await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,modifiers,windowsVirtualKeyCode});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,modifiers,windowsVirtualKeyCode});
    };
    const capture=async name=>{await pause(100);const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(resolve(artifacts,'screenshots',name+'.png'),Buffer.from(data,'base64'));};
    const viewport=(width,height,mobile=false)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    const navigate=async(path='/cases/rx-synthetic')=>{await send('Page.navigate',{url:origin+path});await eventually(()=>evaluate("document.body.textContent.includes('SYNTHETIC · RX REVIEW') && Boolean(document.querySelector('img[alt=\"Fundus photograph\"],image[aria-label=\"Fundus photograph\"]'))"));};
    await send('Runtime.enable');await send('Page.enable');
    return {send,evaluate,eventually,click,mouse,key,capture,viewport,navigate,errors,dialogs,dialogDecisions,pause,close:async()=>{ws.close();child.kill();await new Promise(ok=>child.exitCode!==null || child.signalCode!==null ? ok() : child.once('exit',ok));await rm(dir,{recursive:true,force:true,maxRetries:5});}};
  } catch(e) {ws?.close();child.kill();throw e;}
}
