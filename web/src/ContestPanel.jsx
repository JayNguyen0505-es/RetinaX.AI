import {useEffect,useState} from 'react';
import {api} from './api.js';
import {t,tm} from './i18n/index.js';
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
    if(!window.confirm(kind==='retrain'?t('Start a guarded candidate training job? Promotion requires a separate review.'):t(kind==='promote'?'Promote {version}? This changes the active lesion model for future analyses.':'Roll back to {version}? This changes the active lesion model for future analyses.',{version})))return;
    setBusy(true);setError('');setNotice('');
    try {
      const result=await api.modelAction(kind,kind==='retrain'?{}:kind==='rollback'?{to_version:version}:{version});
      setNotice((kind==='retrain'?t('Candidate job accepted; promotion requires a separate action.'):t(kind==='promote'?'Promotion accepted for {version}.':'Rollback accepted for {version}.',{version}))+(result.feedback_sync_pending?` ${t('Feedback status will synchronize on refresh.')}`:''));
      if(result.job_id)setJob({job_id:result.job_id,state:result.state || 'queued'});
      await refresh();
    }catch(e){setError(e.message);await refresh();}finally{setBusy(false);}
  }
  return <section className="lr-contest-panel" aria-label={t("Administrator model versions")}>
    <h3>{t("Model versions · Administrator")}</h3><p className="lr-muted">{t("Review candidate results on fixed anchor sets. Promotion always requires your explicit action.")}</p>
    <div className="lr-toolbar"><button type="button" className="lr-button" disabled={busy} onClick={()=>action('retrain')}>{t("Train candidate")}</button><button type="button" className="lr-button" disabled={busy} onClick={refresh}>{t("Refresh versions")}</button></div>
    {job && <p role="status">{t("Job")} {job.job_id}: {t(job.state)}{job.candidate_version?` · ${job.candidate_version}`:''}{job.error?` · ${job.error}`:''} <button type="button" className="lr-button" onClick={async()=>{try{setJob({...await api.modelJob(job.job_id),job_id:job.job_id});}catch(e){setError(e.message);}}}>{t("Refresh job")}</button></p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="lr-warning">{tm(error)}</p>}
    {versions.map(v=><article key={v.version} className="lr-feedback-item"><strong>{v.version} · {t(v.status)}</strong>{v.fake_model && <p><strong>{t("Synthetic fixture · fake model")}</strong></p>}<p>{t('Parent')}: {v.parent || t('baseline')} · {v.canary?.passed===true?t('Anchor checks: passed'):t('Anchor checks: not passed')}</p><table className="lr-anchor-metrics" aria-label={t("Anchor metrics for {version}",{version:v.version})}><thead><tr><th scope="col">{t("Anchor metric")}</th><th scope="col">{t("Parent")}</th><th scope="col">{t("This version")}</th></tr></thead><tbody>{metricRows(v.canary?.anchor_metrics).map(([key,value])=><tr key={key}><th scope="row">{key}</th><td>{metricText(metricRows(v.canary?.previous_metrics).find(([name])=>name===key)?.[1])}</td><td>{metricText(value)}</td></tr>)}{!metricRows(v.canary?.anchor_metrics).length && <tr><td colSpan="3">{t("Anchor metrics unavailable")}</td></tr>}</tbody></table><details><summary>{t("Acceptance tolerances and provenance")}</summary><pre>{JSON.stringify({tolerance:v.canary?.tolerance,feedback_ids:v.trained_on_feedback_ids},null,2)}</pre></details>
      <div className="lr-toolbar"><button type="button" className="lr-button" disabled={busy || v.status!=='candidate' || v.canary?.passed!==true} onClick={()=>action('promote',v.version)}>{t("Promote {version}",{version:v.version})}</button><button type="button" className="lr-button" disabled={busy || v.status!=='rolled_back'} onClick={()=>action('rollback',v.version)}>{t("Roll back to {version}",{version:v.version})}</button></div></article>)}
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
    <section className="lr-contest-panel" aria-labelledby="lr-feedback-title"><h3 id="lr-feedback-title">{t("Submit clinician feedback")}</h3><p className="lr-muted">{t("Stored separately from your clinical assessment. Validation may hold an item for a second review; submission never changes the global model. Use a pseudonymous case note without patient identifiers.")}</p>
      <fieldset className="lr-reasons"><legend>{t("Reason codes · choose at least one")}</legend>{FEEDBACK_REASONS.map(([value,label])=><label key={value}><input type="checkbox" checked={reasons.includes(value)} onChange={e=>setReasons(xs=>e.target.checked?[...xs,value]:xs.filter(x=>x!==value))} />{t(label)}</label>)}</fieldset>
      <label className="lr-field">{t("Feedback note")}<textarea rows="2" maxLength="2000" value={note} onChange={e=>setNote(e.target.value)} /></label>
      <p>{t('Feedback model version')}: <strong>{modelVersion || t('unavailable')}</strong>{!modelVersion?` · ${t('Load uncertainty to choose the feedback model version before submitting.')}`:''}</p>
      <div className="lr-toolbar"><button type="button" className="lr-button" disabled={busy || !hasFeedback || !reasons.length || !modelVersion} onClick={submit}>{busy?t('Working…'):t('Submit feedback')}</button><button type="button" className="lr-button" disabled={busy} onClick={refresh}>{t("Refresh feedback")}</button><button type="button" className="lr-button" disabled={busy || !items.some(i=>i.status==='queued')} onClick={validateQueued}>{t("Validate queued feedback")}</button></div>
      {error && <p className="lr-warning" role="alert">{tm(error)}</p>}
      <ul className="lr-feedback-list" aria-label={t("Feedback status")} aria-live="polite">{items.map(item=><li key={item.feedback_id} className="lr-feedback-item"><strong>{t(item.status)}{item.used_in_model?` · ${t('used in model {version}',{version:item.used_in_model})}`:''}</strong><span>{item.feedback_id}</span>{Boolean(item.reasons?.length) && <p>{t("Reasons")}: {item.reasons.join(', ')}</p>}</li>)}</ul>
    </section>{capabilities.admin && <ModelVersionPanel />}
  </>;
}
