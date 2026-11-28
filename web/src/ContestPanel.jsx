import {useEffect,useState} from 'react';
import {api} from './api.js';
import {feedbackDecisions,FEEDBACK_REASONS} from './contestReview.js';

function metricRows(metrics,prefix='') {
  return Object.entries(metrics || {}).flatMap(([key,value])=>{
    const name=prefix?`${prefix}.${key}`:key;
    return value && typeof value==='object' && !Array.isArray(value)?metricRows(value,name):[[name,value]];
  });
}
const metricText=value=>Number.isFinite(value)?value.toFixed(4):value==null?'—':String(value);
export function ModelVersionPanel() {
  const [versions,setVersions]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[job,setJob]=useState(null),[notice,setNotice]=useState('');
  const refresh=()=>api.modelVersions().then(setVersions).catch(e=>setError(e.message));
  useEffect(()=>{refresh();},[]);
  async function action(kind,version) {
    if(!window.confirm(kind==='retrain'?'Start a guarded candidate training job? Promotion requires a separate review.':`${kind==='promote'?'Promote':'Roll back to'} ${version}? This changes the active lesion model for future analyses.`))return;
    setBusy(true);setError('');setNotice('');
    try {
      const result=await api.modelAction(kind,kind==='retrain'?{}:kind==='rollback'?{to_version:version}:{version});
      setNotice(kind==='retrain'?'Candidate job accepted; promotion requires a separate action.':`${kind==='promote'?'Promotion':'Rollback'} accepted for ${version}.${result.feedback_sync_pending?' Feedback status will synchronize on refresh.':''}`);
      if(result.job_id)setJob({job_id:result.job_id,state:result.state || 'queued'});
      await refresh();
    }catch(e){setError(e.message);await refresh();}finally{setBusy(false);}
  }
  return <section className="lr-contest-panel" aria-label="Administrator model versions">
    <h3>Model versions · Administrator</h3><p className="lr-muted">Review candidate results on fixed anchor sets. Promotion always requires your explicit action.</p>
    <div className="lr-toolbar"><button type="button" className="lr-button" disabled={busy} onClick={()=>action('retrain')}>Train candidate</button><button type="button" className="lr-button" disabled={busy} onClick={refresh}>Refresh versions</button></div>
    {job && <p role="status">Job {job.job_id}: {job.state}{job.candidate_version?` · ${job.candidate_version}`:''}{job.error?` · ${job.error}`:''} <button type="button" className="lr-button" onClick={async()=>{try{setJob({...await api.modelJob(job.job_id),job_id:job.job_id});}catch(e){setError(e.message);}}}>Refresh job</button></p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="lr-warning">{error}</p>}
    {versions.map(v=><article key={v.version} className="lr-feedback-item"><strong>{v.version} · {v.status}</strong>{v.fake_model && <p><strong>Synthetic fixture · fake model</strong></p>}<p>Parent: {v.parent || 'baseline'} · Anchor checks: {v.canary?.passed===true?'passed':'not passed'}</p><table className="lr-anchor-metrics" aria-label={`Anchor metrics for ${v.version}`}><thead><tr><th scope="col">Anchor metric</th><th scope="col">Parent</th><th scope="col">This version</th></tr></thead><tbody>{metricRows(v.canary?.anchor_metrics).map(([key,value])=><tr key={key}><th scope="row">{key}</th><td>{metricText(metricRows(v.canary?.previous_metrics).find(([name])=>name===key)?.[1])}</td><td>{metricText(value)}</td></tr>)}{!metricRows(v.canary?.anchor_metrics).length && <tr><td colSpan="3">Anchor metrics unavailable</td></tr>}</tbody></table><details><summary>Acceptance tolerances and provenance</summary><pre>{JSON.stringify({tolerance:v.canary?.tolerance,feedback_ids:v.trained_on_feedback_ids},null,2)}</pre></details>
      <div className="lr-toolbar"><button type="button" className="lr-button" disabled={busy || v.status!=='candidate' || v.canary?.passed!==true} onClick={()=>action('promote',v.version)}>Promote {v.version}</button><button type="button" className="lr-button" disabled={busy || v.status!=='rolled_back'} onClick={()=>action('rollback',v.version)}>Roll back to {v.version}</button></div></article>)}
  </section>;
}
export default function ContestPanel({caseId,document,modelVersion,capabilities,onSubmitted}) {
  const [reasons,setReasons]=useState([]),[note,setNote]=useState(''),[items,setItems]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const refresh=()=>api.feedback(caseId).then(setItems).catch(e=>setError(e.message));
  useEffect(()=>{if(capabilities?.enabled)refresh();},[caseId,capabilities?.enabled]);
  if(!capabilities?.enabled)return null;
  async function submit() {
    setBusy(true);setError('');
    try {
      const snapshot=structuredClone(document);
      const item=await api.submitFeedback(caseId,{model_version:modelVersion,scribbles:snapshot.scribbles,decisions:feedbackDecisions(snapshot.marks),reason_codes:reasons,note});
      setItems(xs=>[item,...xs]);onSubmitted(snapshot);await refresh();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function validateQueued() {
    setBusy(true);setError('');
    try{for(const item of items.filter(i=>i.status==='queued'))await api.validateFeedback(caseId,item.feedback_id);await refresh();}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const hasFeedback=document.scribbles.length || feedbackDecisions(document.marks).length;
  return <>
    <section className="lr-contest-panel" aria-labelledby="lr-feedback-title"><h3 id="lr-feedback-title">Submit clinician feedback</h3><p className="lr-muted">Stored separately from your clinical assessment. Validation may hold an item for a second review; submission never changes the global model. Use a pseudonymous case note without patient identifiers.</p>
      <fieldset className="lr-reasons"><legend>Reason codes · choose at least one</legend>{FEEDBACK_REASONS.map(([value,label])=><label key={value}><input type="checkbox" checked={reasons.includes(value)} onChange={e=>setReasons(xs=>e.target.checked?[...xs,value]:xs.filter(x=>x!==value))} />{label}</label>)}</fieldset>
      <label className="lr-field">Feedback note<textarea rows="2" maxLength="2000" value={note} onChange={e=>setNote(e.target.value)} /></label>
      <p>Feedback model version: <strong>{modelVersion || 'unavailable'}</strong>{!modelVersion?' · Load uncertainty to choose the feedback model version before submitting.':''}</p>
      <div className="lr-toolbar"><button type="button" className="lr-button" disabled={busy || !hasFeedback || !reasons.length || !modelVersion} onClick={submit}>{busy?'Working…':'Submit feedback'}</button><button type="button" className="lr-button" disabled={busy} onClick={refresh}>Refresh feedback</button><button type="button" className="lr-button" disabled={busy || !items.some(i=>i.status==='queued')} onClick={validateQueued}>Validate queued feedback</button></div>
      {error && <p className="lr-warning" role="alert">{error}</p>}
      <ul className="lr-feedback-list" aria-label="Feedback status" aria-live="polite">{items.map(item=><li key={item.feedback_id} className="lr-feedback-item"><strong>{item.status}{item.used_in_model?` · used in model ${item.used_in_model}`:''}</strong><span>{item.feedback_id}</span>{Boolean(item.reasons?.length) && <p>Reasons: {item.reasons.join(', ')}</p>}</li>)}</ul>
    </section>{capabilities.admin && <ModelVersionPanel />}
  </>;
}
