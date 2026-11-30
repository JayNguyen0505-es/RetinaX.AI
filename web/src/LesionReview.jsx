import {useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState} from 'react';
import {api, API_BASE, API_HEADERS} from './api.js';
import {REVIEW_TYPES, TYPE_KEYS, validFrame, initialMarks, sourceClasses, centre, bounds,
  reviewHistory, addedMark, previewGrade, traceDiff, exportReview} from './lesionReview.js';
import './lesionReview.css';
import ContestPanel from './ContestPanel.jsx';
import {reviewDocument,strokePoint,eraserHits,uncertaintyRegions} from './contestReview.js';

const typeInfo = key => REVIEW_TYPES.find(t => t.key === key);
const markLabel = m => `${m.key} ${m.source === 'clinician' ? '+' : `#${m.index+1}`}`;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const gradeText = p => p.grade == null ? 'Unavailable' : `${p.incomplete ? 'At least ' : ''}${p.grade}`;

// SVG <image> keeps photograph, maps and polygons in the same native-pixel grid.
function useImageUrl(path) {
  const [state, setState] = useState({url:null, error:false});
  useEffect(() => {
    const controller = new AbortController();
    let url;
    setState({url:null, error:false});
    if (!path) return () => controller.abort();
    fetch(API_BASE+path,{credentials:'include',headers:API_HEADERS,signal:controller.signal})
      .then(r => {
        if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw Error('Image unavailable');
        return r.blob();
      }).then(blob => {
        if (controller.signal.aborted) return;
        url=URL.createObjectURL(blob);setState({url,error:false});
      }).catch(() => {if (!controller.signal.aborted) setState({url:null,error:true});});
    return () => {controller.abort();if(url) URL.revokeObjectURL(url);};
  },[path]);
  return state;
}

function Help({open, onClose}) {
  const dialog = useRef(null);
  useEffect(() => {
    if(open && !dialog.current.open) dialog.current.showModal();
    if(!open && dialog.current.open) dialog.current.close();
  },[open]);
  return <dialog ref={dialog} className="lr-help" aria-labelledby="lr-help-title"
    onCancel={e=>{e.preventDefault();onClose();}} onClose={onClose}
    onKeyDown={e=>{if(e.key==='Escape') {e.preventDefault();e.stopPropagation();onClose();}}}
    onClick={e=>{if(e.target===e.currentTarget) onClose();}}>
    <div className="lr-help-content">
      <div className="lr-heading"><h2 id="lr-help-title">Review shortcuts</h2><button type="button" className="lr-button" onClick={onClose} aria-label="Close shortcut help">Close</button></div>
      <p>Select a lesion first. Shortcuts pause while you type in a field.</p>
      <dl className="lr-shortcuts">
        <dt><kbd>A</kbd></dt><dd>Confirm selected lesion</dd>
        <dt><kbd>R</kbd></dt><dd>Reject selected lesion</dd>
        <dt><kbd>1</kbd>–<kbd>6</kbd></dt><dd>Change type: MA, HE, EX, SE, IRMA, NV (or choose the type to add)</dd>
        <dt><kbd>N</kbd></dt><dd>Next unreviewed proposal, including hidden layers</dd>
        <dt><kbd>Z</kbd></dt><dd>Undo last edit</dd>
        <dt><kbd>Shift</kbd> + <kbd>Z</kbd></dt><dd>Redo last edit</dd>
        <dt><kbd>Esc</kbd></dt><dd>Close popover or cancel add mode</dd>
        <dt><kbd>?</kbd></dt><dd>Show this help</dd>
      </dl>
      <p>Wheel or pinch to zoom. Drag to pan. Double-click a lesion to zoom to it. Use the zoom and pan buttons with a keyboard.</p>
      <p className="lr-muted">Reviews stay in this tab until exported or submitted as feedback. The model grade and your saved assessment are separate.</p>
    </div>
  </dialog>;
}

export default function LesionReview({caseData: c, onDirtyChange, onRedraw, redrawing, redrawError}) {
  const frame = validFrame(c.imageSize) ? c.imageSize : null;
  const width = frame?.width || 640, height = frame?.height || 640;
  const baseline = useMemo(()=>initialMarks(c.lesions),[c.lesions]);
  const classes = useMemo(()=>sourceClasses(c.lesions),[c.lesions]);
  const [history, dispatch] = useReducer(reviewHistory, {past:[],present:reviewDocument(baseline),future:[]});
  const marks = history.present.marks;
  const scribbles = history.present.scribbles;
  const [selectedId, setSelectedId] = useState(null);
  const selected = marks.find(m=>m.id===selectedId);
  const [layers,setLayers] = useState(()=>Object.fromEntries(TYPE_KEYS.map(k=>[k,true])));
  const [opacity,setOpacity] = useState(.85);
  const [mode,setMode] = useState('photo');
  const [tool,setTool]=useState('pan'),[polarity,setPolarity]=useState('positive'),[brush,setBrush]=useState(10);
  const [capabilities,setCapabilities]=useState(null),[uncertainty,setUncertainty]=useState(null),[uncertaintyError,setUncertaintyError]=useState(''),[uncertaintyBusy,setUncertaintyBusy]=useState(false);
  const [showUncertainty,setShowUncertainty]=useState(false),[unsureOnly,setUnsureOnly]=useState(false),[selectedUncertain,setSelectedUncertain]=useState(null),[liveStroke,setLiveStroke]=useState(null);
  const uncertaintyMarks=useMemo(()=>uncertaintyRegions(uncertainty),[uncertainty]);
  const uncertainRemaining=uncertaintyMarks.filter(r=>!history.present.uncertaintyReviewed.includes(r.id));
  const [adding,setAdding] = useState(false);
  const [addType,setAddType] = useState('MA');
  const [noteOpen,setNoteOpen] = useState(false);
  const [help,setHelp] = useState(false);
  const [notice,setNotice] = useState('');
  const [exported,setExported] = useState(null);
  const [view,setView] = useState({x:0,y:0,width,height});
  const [viewport,setViewport] = useState({width:800,height:560});
  const [anchor,setAnchor] = useState({x:8,y:8});
  const [sketch,setSketch] = useState(null);
  const root = useRef(null), stage = useRef(null), svg = useRef(null), panel = useRef(null);
  const noteInput = useRef(null), closeButton = useRef(null), helpButton = useRef(null);
  const pointers = useRef(new Map()), gesture = useRef(null), nextId = useRef(0);
  const image = useImageUrl(`/api/cases/${c.id}/image`);
  const heatmap = useImageUrl(mode==='cam' ? `/api/cases/${c.id}/heatmap/cam` : null);
  const canEdit = Boolean(frame && image.url);
  const snapshot=JSON.stringify(history.present);
  const hasEdits = snapshot!==JSON.stringify(reviewDocument(baseline));
  const dirty = hasEdits && snapshot!==exported;
  const reviewed = marks.filter(m=>m.source==='model' && m.state!=='unreviewed').length;
  const total = baseline.length;
  const remaining = marks.filter(m=>m.source==='model' && m.state==='unreviewed');
  const before = useMemo(()=>previewGrade(baseline,c.lesions,frame),[baseline,c.lesions,frame?.width,frame?.height]);
  const after = useMemo(()=>previewGrade(marks,c.lesions,frame),[marks,c.lesions,frame?.width,frame?.height]);
  const zoomLevel = width/view.width;
  const pixelScale = Math.min(viewport.width/view.width,viewport.height/view.height);
  const explanationNotice = c.suppressionReason==='outside_fov'
    ? 'Attention map withheld: model attention fell outside the retinal field.'
    : !c.overlays?.includes('cam') && !c.regions?.length
      ? 'No attention map was provided for this image.' : null;

  useEffect(()=>{api.contestConfig().then(setCapabilities).catch(()=>setCapabilities(null));},[]);
  useEffect(()=>{onDirtyChange(dirty);},[dirty,onDirtyChange]);
  useEffect(()=>{
    const observer=new ResizeObserver(entries=>{
      const {width,height}=entries[0].contentRect;setViewport({width,height});
    });
    observer.observe(stage.current);return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(!selected || !svg.current || !panel.current) return;
    const p=centre(selected), matrix=svg.current.getScreenCTM();
    if(!matrix) return;
    const screen=new DOMPoint(p.x,p.y).matrixTransform(matrix);
    const rect=stage.current.getBoundingClientRect(), box=panel.current.getBoundingClientRect();
    const x=clamp(screen.x-rect.left+20,8,Math.max(8,rect.width-box.width-8));
    const y=clamp(screen.y-rect.top+20,8,Math.max(8,rect.height-box.height-8));
    setAnchor({x,y});
  },[selected,view,viewport,noteOpen]);
  useEffect(()=>{
    if(!selectedId) return;
    if(!selected) {setSelectedId(null);return;}
    closeButton.current?.focus({preventScroll:true});
  },[selectedId,Boolean(selected)]);

  function edit(update, group) {dispatch({type:'edit',update:doc=>({...doc,marks:update(doc.marks)}),group});setNotice('');}
  function editDocument(update) {dispatch({type:'edit',update});setNotice('');}
  async function loadUncertainty() {
    setUncertaintyBusy(true);setUncertaintyError('');
    try {const data=await api.uncertainty(c.id);setUncertainty(data);setShowUncertainty(true);setSelectedUncertain(null);}
    catch(e){setUncertaintyError(e.message);}finally{setUncertaintyBusy(false);}
  }
  function focusUncertain(region) {
    setAdding(false);setTool('pan');setSelectedId(null);setSelectedUncertain(region.id);setAddType(region.key);setLayers(l=>({...l,[region.key]:true}));setShowUncertainty(true);
    const p=centre(region),b=bounds(region),w=clamp(Math.max(b.width*2,b.height*2*width/height),width/8,width);
    setView(constrain({x:p.x-w/2,y:p.y-w*height/width/2,width:w,height:w*height/width}));
  }
  function patchSelected(patch, group) {
    if(!selected || !canEdit) return;
    edit(xs=>xs.map(m=>m.id===selected.id ? {...m,...patch} : m),group);
  }
  function decide(state) {
    patchSelected({state});
    if(selected) setNotice(`${markLabel(selected)} ${state}.`);
  }
  function changeType(key) {
    if(!selected || !TYPE_KEYS.includes(key)) return;
    patchSelected({key,state:'confirmed'});
    setLayers(l=>({...l,[key]:true}));
  }
  function closePopover() {
    const id=selectedId;setSelectedId(null);setNoteOpen(false);
    requestAnimationFrame(()=>(document.getElementById(`lr-row-${id}`) || root.current?.querySelector('button'))?.focus({preventScroll:true}));
  }
  function constrain(next) {
    const w=clamp(next.width,width/12,width), h=w*height/width;
    return {width:w,height:h,x:clamp(next.x,0,width-w),y:clamp(next.y,0,height-h)};
  }
  function pointAt(clientX,clientY) {
    const matrix=svg.current?.getScreenCTM();
    return matrix ? new DOMPoint(clientX,clientY).matrixTransform(matrix.inverse()) : null;
  }
  function zoom(factor, point) {
    setView(v=>{
      const p=point || {x:v.x+v.width/2,y:v.y+v.height/2};
      const w=clamp(v.width/factor,width/12,width), h=w*height/width;
      return constrain({width:w,height:h,x:p.x-(p.x-v.x)*w/v.width,y:p.y-(p.y-v.y)*h/v.height});
    });
  }
  function focusMark(mark, strong=false) {
    if(!canEdit) return;
    setAdding(false);setTool('pan');setSelectedUncertain(null);setSketch(null);setSelectedId(mark.id);setNoteOpen(Boolean(mark.note));
    setLayers(l=>({...l,[mark.key]:true}));
    const p=centre(mark), b=bounds(mark);
    const w=strong ? clamp(Math.max(b.width*5,b.height*5*width/height),width/8,width/2) : Math.min(view.width,width/2);
    setView(constrain({x:p.x-w/2,y:p.y-w*height/width/2,width:w,height:w*height/width}));
    requestAnimationFrame(()=>document.getElementById(`lr-row-${mark.id}`)?.scrollIntoView({block:'nearest'}));
  }
  function nextUnreviewed() {
    if(unsureOnly) {if(!uncertainRemaining.length)return;const index=uncertainRemaining.findIndex(r=>r.id===selectedUncertain);focusUncertain(uncertainRemaining[(index+1)%uncertainRemaining.length]);return;}
    if(!remaining.length) return;
    const index=marks.findIndex(m=>m.id===selectedId);
    const next=marks.slice(index+1).find(m=>m.source==='model' && m.state==='unreviewed') || remaining[0];
    focusMark(next);
  }
  function undoRedo(type) {
    dispatch({type});setNotice(type==='undo'?'Last edit undone.':'Last edit restored.');
  }
  function toggleAdd() {
    setTool('pan');setAdding(v=>!v);setSelectedId(null);setSketch(null);
  }
  function closeHelp() {setHelp(false);requestAnimationFrame(()=>helpButton.current?.focus());}

  // Pointer Events handle mouse, pen and touch with the same coordinate transform.
  function pointerDown(e) {
    if(e.button!==0 || !canEdit) return;
    const p=pointAt(e.clientX,e.clientY);
    if(!p) return;
    pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
    svg.current.setPointerCapture(e.pointerId);
    if(pointers.current.size===2) {
      const [a,b]=[...pointers.current.values()];
      gesture.current={kind:'pinch',distance:Math.hypot(a.x-b.x,a.y-b.y),view,
        point:pointAt((a.x+b.x)/2,(a.y+b.y)/2)};
      setSketch(null);setLiveStroke(null);return;
    }
    if(pointers.current.size>2) {gesture.current={kind:'cancel'};setSketch(null);setLiveStroke(null);return;}
    const inside=p.x>=0 && p.y>=0 && p.x<=width && p.y<=height;
    if((adding || tool!=='pan') && !inside) {gesture.current={kind:'cancel'};return;}
    if(tool==='brush' || tool==='eraser') {
      setSelectedId(null);setSelectedUncertain(null);
      const stroke={id:`stroke-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${++nextId.current}`}`,lesion_type:addType,polarity,brush_px:brush,points:[strokePoint(p,frame)],created_at:new Date().toISOString()};
      gesture.current={kind:tool,stroke,last:stroke.points[0],erased:new Set()};
      if(tool==='eraser') for(const s of scribbles)if(s.lesion_type===addType && eraserHits(s,stroke.points[0],stroke.points[0],brush/2))gesture.current.erased.add(s.id);
      setLiveStroke(tool==='brush'?stroke:{erased:[...gesture.current.erased]});return;
    }
    gesture.current={kind:adding?'add':'pan',start:p,client:{x:e.clientX,y:e.clientY},view,
      markId:e.target.closest('[data-mark-id]')?.dataset.markId,moved:false};
    if(adding) setSketch({start:p,end:p});
  }
  function pointerMove(e) {
    if(!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const g=gesture.current;
    if(!g || g.kind==='cancel') return;
    if(g.kind==='brush' || g.kind==='eraser') {
      const coalesced=e.nativeEvent.getCoalescedEvents?.();
      const events=coalesced?.length?coalesced:[e];
      for(const event of events) {
        const p=pointAt(event.clientX,event.clientY);if(!p)continue;const pt=strokePoint(p,frame);
        if(g.kind==='brush') {if(g.stroke.points.length<4096 && Math.hypot(pt[0]-g.last[0],pt[1]-g.last[1])>=.5)g.stroke.points.push(pt);}
        else for(const s of scribbles)if(s.lesion_type===addType && eraserHits(s,g.last,pt,brush/2))g.erased.add(s.id);
        g.last=pt;
      }
      setLiveStroke(g.kind==='brush'?{...g.stroke,points:[...g.stroke.points]}:{erased:[...g.erased]});return;
    }
    if(g.kind==='pinch') {
      if(pointers.current.size!==2 || !g.point || g.distance<1) return;
      const [a,b]=[...pointers.current.values()];
      const distance=Math.hypot(a.x-b.x,a.y-b.y);
      const w=clamp(g.view.width*g.distance/Math.max(1,distance),width/12,width), h=w*height/width;
      // Preserve the initial image point under the moving two-finger midpoint.
      const rect=svg.current.getBoundingClientRect();
      const scale=Math.min(rect.width/w,rect.height/h);
      const offsetX=(rect.width-w*scale)/2, offsetY=(rect.height-h*scale)/2;
      setView(constrain({width:w,height:h,x:g.point.x-((a.x+b.x)/2-rect.left-offsetX)/scale,
        y:g.point.y-((a.y+b.y)/2-rect.top-offsetY)/scale}));
      return;
    }
    const dx=e.clientX-g.client.x, dy=e.clientY-g.client.y;
    if(Math.hypot(dx,dy)>5) g.moved=true;
    if(g.kind==='add') {
      const p=pointAt(e.clientX,e.clientY);
      if(p) setSketch({start:g.start,end:{x:clamp(p.x,0,width),y:clamp(p.y,0,height)}});
    } else if(g.moved) {
      setView(constrain({...g.view,x:g.view.x-dx/pixelScale,y:g.view.y-dy/pixelScale}));
    }
  }
  function pointerUp(e) {
    const g=gesture.current;
    pointers.current.delete(e.pointerId);
    if(svg.current.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId);
    if(!g) return;
    if(g.kind==='pinch' || g.kind==='cancel') {
      if(!pointers.current.size) gesture.current=null;
      else gesture.current={kind:'cancel'};
      setSketch(null);return;
    }
    gesture.current=null;
    if(g.kind==='brush') {
      const end=pointAt(e.clientX,e.clientY);
      if(end && g.stroke.points.length<4096) {const pt=strokePoint(end,frame);if(Math.hypot(pt[0]-g.last[0],pt[1]-g.last[1])>=.5)g.stroke.points.push(pt);}
      if(scribbles.length>=256)setNotice('Stroke limit reached. Erase a stroke before adding another.');
      else editDocument(doc=>({...doc,scribbles:[...doc.scribbles,g.stroke]}));
      setLiveStroke(null);return;
    }
    if(g.kind==='eraser') {const end=pointAt(e.clientX,e.clientY);if(end)for(const s of scribbles)if(s.lesion_type===addType && eraserHits(s,g.last,strokePoint(end,frame),brush/2))g.erased.add(s.id);editDocument(doc=>({...doc,scribbles:doc.scribbles.filter(s=>!g.erased.has(s.id))}));setLiveStroke(null);return;}
    if(g.kind==='add') {
      const end=pointAt(e.clientX,e.clientY) || g.start;
      const mark=addedMark(g.start,end,addType,frame,`added-${++nextId.current}`);
      if(mark) {edit(xs=>[...xs,mark]);setLayers(l=>({...l,[mark.key]:true}));setSelectedId(mark.id);setNoteOpen(false);setNotice(`${mark.key} added by clinician.`);}
      setAdding(false);setSketch(null);
    } else if(!g.moved) {
      if(g.markId) {setSelectedId(g.markId);setNoteOpen(Boolean(marks.find(m=>m.id===g.markId)?.note));}
      else setSelectedId(null);
    }
  }
  function cancelPointer(e) {
    pointers.current.delete(e.pointerId);gesture.current={kind:'cancel'};setSketch(null);setLiveStroke(null);
  }

  useEffect(()=>{
    const node=stage.current;
    const wheel=e=>{
      if(!canEdit || panel.current?.contains(e.target)) return;
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY,-160,160)*.006),pointAt(e.clientX,e.clientY));
    };
    node.addEventListener('wheel',wheel,{passive:false});
    return ()=>node.removeEventListener('wheel',wheel);
  },[canEdit,width,height]);
  useEffect(()=>{
    const onKey=e=>{
      if(help || e.defaultPrevented || e.altKey) return;
      if(e.key==='Escape') {
        if(selected) closePopover();setAdding(false);setTool('pan');setSketch(null);setLiveStroke(null);gesture.current={kind:'cancel'};return;
      }
      if(e.target.closest?.('textarea,select,input:not([type="checkbox"]):not([type="range"]),[contenteditable="true"]')) return;
      if(e.target!==document.body && !root.current?.contains(e.target)) return;
      const key=e.key.toLowerCase();
      if((e.ctrlKey || e.metaKey) && key!=='z') return;
      if(key==='?' && !e.ctrlKey && !e.metaKey) {e.preventDefault();setHelp(true);return;}
      if(!canEdit) return;
      if(key==='a' && selected) {e.preventDefault();decide('confirmed');}
      else if(key==='r' && selected) {e.preventDefault();decide('rejected');}
      else if(key==='n') {e.preventDefault();nextUnreviewed();}
      else if(key==='z') {e.preventDefault();undoRedo(e.shiftKey?'redo':'undo');}
      else if(/^[1-6]$/.test(key)) {
        e.preventDefault();const type=TYPE_KEYS[Number(key)-1];
        if(adding || tool!=='pan') setAddType(type);else changeType(type);
      }
    };
    window.addEventListener('keydown',onKey);return ()=>window.removeEventListener('keydown',onKey);
  });

  function download() {
    const record={...exportReview(c.id,c.grade,c.lesions,frame,marks),schema:'retinax-lesion-review-v2',scribbles,uncertaintyReviewed:history.present.uncertaintyReviewed,model_version:uncertainty?.model_version || c.modelVersion || null};
    const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download=`retinax-review-${String(c.id).replace(/[^a-zA-Z0-9_-]/g,'')}.json`;
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    setExported(snapshot);setNotice('Review draft exported as JSON. Your case assessment is saved separately below.');
  }

  return <section ref={root} className="lr-workspace" aria-labelledby="lr-title">
    <div className="lr-heading">
      <div><p className="lr-eyebrow">CLINICIAN WORKSPACE</p><h2 id="lr-title">Review lesion evidence</h2><p className="lr-muted">Inspect each proposal, then compare the effect of your edits.</p></div>
      <button type="button" ref={helpButton} className="lr-button" onClick={()=>setHelp(true)} aria-haspopup="dialog" aria-keyshortcuts="?">? Shortcuts</button>
    </div>
    <div className="lr-draft-notice"><strong>Review draft · {hasEdits ? dirty ? 'not saved or exported' : 'saved or exported' : 'no edits yet'}</strong><span>Edits stay in this tab. Export before leaving; save your clinical assessment separately below.</span></div>
    <div className="lr-grid">
      <div className="lr-image-column">
        <div className="lr-toolbar" role="group" aria-label="Image tools">
          <button type="button" className={`lr-button ${adding?'is-active':''}`} onClick={toggleAdd} aria-pressed={adding} disabled={!canEdit}>+ Add lesion</button>
          <label className="lr-type-picker">Lesion type<select value={addType} onChange={e=>setAddType(e.target.value)} disabled={!canEdit}>{REVIEW_TYPES.map(t=><option key={t.key} value={t.key}>{t.key} · {t.name}</option>)}</select></label>
          <span className="lr-toolbar-spacer" />
          <button type="button" className="lr-button" onClick={()=>undoRedo('undo')} disabled={!history.past.length} aria-keyshortcuts="Z" aria-label="Undo last lesion edit">↶ Undo</button>
          <button type="button" className="lr-button" onClick={()=>undoRedo('redo')} disabled={!history.future.length} aria-keyshortcuts="Shift+Z" aria-label="Redo last lesion edit">↷ Redo</button>
        </div>
        {capabilities?.enabled && <>
          <div className="lr-scribble-tools" role="group" aria-label="Scribble tools">
            <button type="button" className="lr-button" aria-pressed={tool==='pan'} onClick={()=>{setTool('pan');setAdding(false);}}>Pan / select</button>
            <button type="button" className="lr-button" aria-pressed={tool==='brush'} disabled={!canEdit} onClick={()=>{setTool('brush');setAdding(false);setSelectedId(null);}}>Brush</button>
            <button type="button" className="lr-button" aria-pressed={tool==='eraser'} disabled={!canEdit} onClick={()=>{setTool('eraser');setAdding(false);setSelectedId(null);}}>Eraser</button>
            <label className="lr-field">Stroke polarity<select value={polarity} onChange={e=>setPolarity(e.target.value)}><option value="positive">Positive · lesion present</option><option value="negative">Negative · lesion absent</option></select></label>
            <label className="lr-field">Brush size · {brush} original px<input aria-label="Brush size in original image pixels" type="range" min="1" max="128" value={brush} onChange={e=>setBrush(Number(e.target.value))} /></label>
          </div>
          <p className="lr-muted lr-context-note">Strokes use the selected lesion type above. Positive = solid; negative = dashed. Eraser removes whole strokes of that type. {scribbles.length} vector strokes.</p>
          <div className="lr-toolbar"><button type="button" className="lr-button" disabled={!canEdit || uncertaintyBusy || Boolean(uncertainty)} onClick={loadUncertainty}>{uncertaintyBusy?'Loading uncertainty…':'Load uncertainty'}</button><label className="lr-toggle"><input type="checkbox" checked={showUncertainty} disabled={!uncertainty} onChange={e=>setShowUncertainty(e.target.checked)} />Uncertainty overlay · {addType}</label></div>
          {uncertainty && <p className="lr-muted lr-context-note">{uncertainty.fake_model && <strong>Synthetic fixture · fake model · </strong>}{!c.modelVersion?'Current model uncertainty · saved prediction version unavailable · ':''}{uncertainty.method} · {uncertainty.calibrated?'calibrated':'uncalibrated'} · {uncertainty.model_version}</p>}
          {uncertaintyError && <p className="lr-warning" role="alert">{uncertaintyError}</p>}
        </>}
        <div className={`lr-stage ${adding || tool!=='pan'?'is-adding':''}`} ref={stage}>
          <svg ref={svg} className="lr-canvas" viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
            preserveAspectRatio="xMidYMid meet" role="group" aria-label="Fundus image and interactive lesion overlays"
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
            onPointerCancel={cancelPointer} onLostPointerCapture={e=>{if(pointers.current.has(e.pointerId)) cancelPointer(e);}}
            onDoubleClick={e=>{
              if(adding || tool!=='pan' || !canEdit) return;
              const id=e.target.closest('[data-mark-id]')?.dataset.markId;
              const point=pointAt(e.clientX,e.clientY);
              // Pointer capture can retarget the second click to the SVG itself.
              const mark=marks.find(m=>m.id===id) || (point && marks.filter(m=>layers[m.key]).find(m=>{
                const p=centre(m);return Math.hypot(p.x-point.x,p.y-point.y)*pixelScale<=22;
              }));
              if(mark) focusMark(mark,true);else zoom(2,pointAt(e.clientX,e.clientY));
            }}>
            <title>Fundus photograph. Use the adjacent list to review lesions with a keyboard.</title>
            {image.url && <image href={image.url} x="0" y="0" width={width} height={height} preserveAspectRatio={frame?'none':'xMidYMid meet'} aria-label="Fundus photograph" />}
            {mode==='cam' && heatmap.url && <image href={heatmap.url} width={width} height={height} opacity={opacity} pointerEvents="none" aria-label="Grading model attention map" />}
            {mode==='regions' && (c.regions || []).map((r,i)=><g key={i} className="lr-attention" aria-hidden="true" pointerEvents="none">
              {r.polygon ? <polygon points={r.polygon.map(p=>p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" /> : <rect x={r.x} y={r.y} width={r.w} height={r.h} vectorEffect="non-scaling-stroke" />}
            </g>)}
            {showUncertainty && TYPE_KEYS.filter(key=>key===addType).map(key=>{const data=uncertainty?.per_class?.[key],box=data?.map_box;if(!data?.map_png_b64 || !Array.isArray(box) || box.length!==4 || !box.every(Number.isFinite))return null;return <image key={key} href={`data:image/png;base64,${data.map_png_b64}`} x={box[0]} y={box[1]} width={box[2]-box[0]} height={box[3]-box[1]} opacity={opacity*.28} pointerEvents="none" aria-label={`${key} uncertainty map`} />;})}
            {showUncertainty && uncertaintyMarks.map(r=><polygon key={r.id} data-uncertainty-id={r.id} points={r.polygon.map(p=>p.join(',')).join(' ')} fill="none" stroke={typeInfo(r.key).color} strokeWidth={r.id===selectedUncertain?4:2} strokeDasharray="3 5" vectorEffect="non-scaling-stroke" pointerEvents="none" opacity={history.present.uncertaintyReviewed.includes(r.id)?.3:1} />)}
            {canEdit && marks.filter(m=>layers[m.key]).map(mark=>{
              const p=centre(mark), b=bounds(mark), info=typeInfo(mark.key), isSelected=selectedId===mark.id;
              const hitRadius=Math.max(22/pixelScale,Math.min(b.width,b.height)/2);
              return <g key={mark.id} id={`lr-mark-${mark.id}`} data-mark-id={mark.id} data-state={mark.state} data-source={mark.source}
                className={`lr-mark is-${mark.state} ${isSelected?'is-selected':''}`} style={{'--lesion-color':info.color}}
                role="button" tabIndex={adding?-1:0} aria-label={`${markLabel(mark)} · ${info.name} · ${mark.state}${mark.source==='clinician'?' · clinician-added':''}`}
                aria-haspopup="dialog" aria-expanded={isSelected}
                onKeyDown={e=>{if(e.key==='Enter' || e.key===' ') {e.preventDefault();focusMark(mark);}}}>
                <circle className="lr-hit" cx={p.x} cy={p.y} r={hitRadius} />
                <g className="lr-mark-visual" opacity={opacity} pointerEvents="none">
                  <polygon className="lr-mark-shadow" points={mark.polygon.map(p=>p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
                  <polygon className="lr-mark-outline" points={mark.polygon.map(p=>p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
                  {mark.source==='clinician' && <rect className="lr-added-box" x={p.x-8/pixelScale} y={p.y-8/pixelScale} width={16/pixelScale} height={16/pixelScale} vectorEffect="non-scaling-stroke" />}
                  {mark.state==='rejected' && <line className="lr-rejected-strike" x1={b.x} y1={b.y+b.height} x2={b.x+b.width} y2={b.y} vectorEffect="non-scaling-stroke" />}
                  <text className="lr-mark-label" x={p.x} y={b.y-7/pixelScale} textAnchor="middle" fontSize={12/pixelScale}>{markLabel(mark)}</text>
                </g>
                {isSelected && <circle className="lr-selected-ring" cx={p.x} cy={p.y} r={Math.max(b.width,b.height)/2+8/pixelScale} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
              </g>;
            })}
            {[...scribbles.filter(s=>layers[s.lesion_type] && !liveStroke?.erased?.includes(s.id)),...(liveStroke?.points?[liveStroke]:[])].map(s=><g key={s.id} data-scribble-id={s.id} data-polarity={s.polarity} pointerEvents="none"><polyline points={s.points.map(p=>p.join(',')).join(' ')} fill="none" stroke={typeInfo(s.lesion_type).color} strokeWidth={s.brush_px} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={s.polarity==='negative'?`${s.brush_px*1.5} ${s.brush_px}`:undefined} opacity=".8" />{s.points.length===1 && <circle cx={s.points[0][0]} cy={s.points[0][1]} r={s.brush_px/2} fill={typeInfo(s.lesion_type).color} />}<text x={s.points[0][0]} y={s.points[0][1]-s.brush_px} fill={typeInfo(s.lesion_type).color} fontSize={12/pixelScale}>{s.polarity==='positive'?'+':'−'} {s.lesion_type}</text></g>)}
            {sketch && <rect className="lr-sketch" x={Math.min(sketch.start.x,sketch.end.x)} y={Math.min(sketch.start.y,sketch.end.y)} width={Math.abs(sketch.start.x-sketch.end.x)} height={Math.abs(sketch.start.y-sketch.end.y)} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
          </svg>
          {!image.url && <div className="lr-image-message" role="status">{image.error?'Photograph unavailable. Reload this case to try again.':'Loading photograph…'}</div>}
          <span className="lr-image-badge">{adding?`Place ${addType} · click or drag`:'Original image coordinates'}</span>
          {selected && canEdit && <div ref={panel} className="lr-popover" role="dialog" aria-labelledby="lr-popover-title" style={{left:anchor.x,top:anchor.y}}
            onPointerDown={e=>e.stopPropagation()}>
            <div className="lr-heading"><h3 id="lr-popover-title">{markLabel(selected)} · {typeInfo(selected.key).name}</h3><button ref={closeButton} type="button" className="lr-icon-button" onClick={closePopover} aria-label="Close lesion popover">×</button></div>
            <p className="lr-mark-meta"><strong>{selected.state}</strong> · {selected.source==='clinician'?'Clinician-added':`Confidence: ${selected.confidence==null?'not provided':`${Math.round(selected.confidence*100)}%`}`}</p>
            {selected.originalKey && selected.key!==selected.originalKey && <p className="lr-muted">Changed from {selected.originalKey}</p>}
            {classes.find(t=>t.key===selected.originalKey)?.reliability==='provisional' && <p className="lr-muted">Experimental model proposal; check the image.</p>}
            <div className="lr-popover-actions"><button type="button" className="lr-button lr-primary" onClick={()=>decide('confirmed')} aria-pressed={selected.state==='confirmed'}>Confirm <kbd>A</kbd></button><button type="button" className="lr-button" onClick={()=>decide('rejected')} aria-pressed={selected.state==='rejected'}>Reject <kbd>R</kbd></button></div>
            <label className="lr-field">Change type<select value={selected.key} onChange={e=>changeType(e.target.value)}>{REVIEW_TYPES.map(t=><option key={t.key} value={t.key}>{t.key} · {t.name}</option>)}</select></label>
            <button type="button" className="lr-button lr-note-toggle" aria-expanded={noteOpen} onClick={()=>{setNoteOpen(v=>!v);requestAnimationFrame(()=>noteInput.current?.focus());}}>Note{selected.note?' · added':''}</button>
            {noteOpen && <label className="lr-field">Lesion note<textarea ref={noteInput} value={selected.note} maxLength={1000} rows="2" placeholder="Describe your observation" onChange={e=>patchSelected({note:e.target.value},`note:${selected.id}`)} /></label>}
            {selected.source==='clinician' ? <button type="button" className="lr-text-button" onClick={()=>{edit(xs=>xs.filter(m=>m.id!==selected.id));closePopover();}}>Remove added lesion</button> : <button type="button" className="lr-text-button" onClick={()=>{patchSelected({key:selected.originalKey,state:'unreviewed',note:''});setLayers(l=>({...l,[selected.originalKey]:true}));}}>Reset this proposal</button>}
          </div>}
        </div>
        <div className="lr-navigation" role="group" aria-label="Zoom and pan">
          <button type="button" className="lr-button" aria-label="Zoom out" disabled={!canEdit || zoomLevel<=1} onClick={()=>zoom(1/1.5)}>−</button>
          <output aria-label="Image zoom">{Math.round(zoomLevel*100)}%</output>
          <button type="button" className="lr-button" aria-label="Zoom in" disabled={!canEdit || zoomLevel>=12} onClick={()=>zoom(1.5)}>+</button>
          <button type="button" className="lr-button" onClick={()=>{setView({x:0,y:0,width,height});setSelectedId(null);}} disabled={!canEdit}>Fit image</button>
          <span className="lr-toolbar-spacer" />
          {[['←',-1,0,'left'],['↑',0,-1,'up'],['↓',0,1,'down'],['→',1,0,'right']].map(([label,x,y,direction])=><button key={direction} type="button" className="lr-button" aria-label={`Pan ${direction}`} disabled={!canEdit || zoomLevel<=1} onClick={()=>setView(v=>constrain({...v,x:v.x+x*v.width*.2,y:v.y+y*v.height*.2}))}>{label}</button>)}
        </div>
        <p className="lr-gesture-hint">{adding?'Click to mark a point, or drag a small area. Escape cancels.':'Wheel / pinch to zoom · Drag to pan · Double-click a lesion to inspect'}</p>
        {!frame && <p className="lr-warning" role="status">Original image dimensions are unavailable. Lesion placement and review are disabled to avoid misaligned marks.</p>}
        <div className="lr-display-controls">
          <label className="lr-field">Image view<select value={mode} onChange={e=>setMode(e.target.value)}><option value="photo">Photograph</option>{Boolean(c.regions?.length) && <option value="regions">Attention regions</option>}{c.overlays?.includes('cam') && <option value="cam">Grad-CAM attention</option>}</select></label>
          <label className="lr-opacity">Overlay opacity <output>{Math.round(opacity*100)}%</output><input type="range" min="0.15" max="1" step="0.05" value={opacity} onChange={e=>setOpacity(Number(e.target.value))} /></label>
        </div>
        {mode!=='photo' && <p className="lr-muted lr-context-note">Attention shows where the grading model looked; these regions are separate from the lesion proposals.{mode==='cam' && heatmap.error?' Attention map unavailable.':''}</p>}
        {explanationNotice && <p className="lr-muted lr-context-note">{explanationNotice}</p>}
        <div className="lr-legend" aria-label="Lesion review state legend">
          <span><i className="lr-legend-line is-dashed" />Unreviewed</span><span><i className="lr-legend-line" />Confirmed</span><span><i className="lr-legend-line is-struck" />Rejected</span><span><i className="lr-legend-added">+</i>Clinician-added</span>
        </div>
        <div className="lr-preview" aria-labelledby="lr-preview-title">
          <div className="lr-heading"><div><p className="lr-eyebrow">LIVE CONCEPT PREVIEW</p><h3 id="lr-preview-title">What changed in the rule?</h3></div><span className="lr-model-grade">Saved model grade <strong>{c.grade ?? '—'}</strong></span></div>
          <div className="lr-grade-comparison" aria-live="polite"><div><span>Before edits</span><strong>{gradeText(before)}</strong></div><span aria-hidden="true">→</span><div><span>After edits</span><strong>{gradeText(after)}</strong></div></div>
          <p className="lr-muted">Research proxy, not a clinical grade. Unreviewed proposals are included. {after.incomplete?'“At least” reflects unassessed classes; an absence is never inferred.':''} Severe criteria and other findings are incompletely represented.</p>
          {after.unlocalized.length>0 && <p className="lr-warning">{after.unlocalized.join(', ')} counts do not match drawable polygons. Numeric preview withheld.</p>}
          <ol className="lr-trace" aria-label="Before and after rule trace diff">{traceDiff(before.trace,after.trace).map((line,i)=><li key={i} className={`is-${line.kind}`}><span>{line.kind==='removed'?'− Before':line.kind==='added'?'+ After':'= Same'}</span>{line.kind==='removed'?<del>{line.text}</del>:line.text}</li>)}</ol>
          <details className="lr-rule-details"><summary>How this preview is calculated</summary><p>The first matching rule wins: NV ≥1 → 4; IRMA ≥2 or HE ≥21 in each image quadrant → 3; HE / EX / SE / IRMA ≥1 → 2; MA ≥1 → 1; otherwise → 0. These untuned research thresholds do not implement full ICDR criteria. The browser counts included polygons; scribbles are sparse feedback and do not change this proxy. It does not rerun the CNN or detector.</p></details>
        </div>
        {onRedraw && <div className="lr-redraw"><button type="button" className="lr-button" onClick={onRedraw} disabled={redrawing || hasEdits}>{redrawing?'Redrawing…':'Redraw attention map'}</button><span className="lr-muted">{hasEdits?'Reset the draft before requesting new model evidence.':'Recomputes the attention map; the saved model grade stays the same.'}</span>{redrawError && <p className="err">{redrawError}</p>}</div>}
      </div>
      <aside className="lr-review-column" aria-labelledby="lr-list-title">
        {uncertainty && <section className="lr-uncertainty-queue" aria-label="Uncertainty review queue"><h3>Review where the AI is unsure</h3><label className="lr-toggle"><input type="checkbox" checked={unsureOnly} onChange={e=>setUnsureOnly(e.target.checked)} />Use uncertainty queue with Next unreviewed</label><p>{uncertainRemaining.length} regions remaining</p><ol>{uncertaintyMarks.map(r=><li key={r.id}><button type="button" className="lr-button" aria-pressed={selectedUncertain===r.id} onClick={()=>focusUncertain(r)}>{r.key} · {r.kind.replaceAll('_',' ')}{history.present.uncertaintyReviewed.includes(r.id)?' · reviewed':''}</button></li>)}</ol>{selectedUncertain && <button type="button" className="lr-button" disabled={history.present.uncertaintyReviewed.includes(selectedUncertain)} onClick={()=>editDocument(doc=>({...doc,uncertaintyReviewed:[...doc.uncertaintyReviewed,selectedUncertain]}))}>Mark uncertain region reviewed</button>}</section>}

        <div className="lr-list-header"><div className="lr-heading"><h3 id="lr-list-title">Lesion review</h3><span className="lr-count">{total} visible proposals</span></div><p role="status" className="lr-progress-label">{reviewed} of {total} visible proposals reviewed{total && reviewed===total && !after.unlocalized.length?' · Complete':''}{after.unlocalized.length?' · Boundaries missing':''}</p><progress max={total || 1} value={reviewed} aria-label="Lesion review progress" /><button type="button" className="lr-button lr-primary" onClick={nextUnreviewed} disabled={!canEdit || (unsureOnly?!uncertainRemaining.length:!remaining.length)} aria-keyshortcuts="N">Next unreviewed <kbd>N</kbd></button></div>
        <div className="lr-lesion-list">
          {classes.map(source=>{
            const info=typeInfo(source.key), group=marks.filter(m=>m.key===source.key);
            const active=group.filter(m=>m.state!=='rejected').length;
            return <section key={source.key} className="lr-type-group" aria-labelledby={`lr-group-${source.key}`}>
              <div className="lr-type-heading"><label className="lr-layer-toggle" title={`Show or hide ${info.name} overlays`}><input type="checkbox" checked={layers[source.key]} onChange={e=>{const on=e.target.checked;setLayers(l=>({...l,[source.key]:on}));if(!on && selected?.key===source.key) closePopover();}} aria-label={`Show ${source.key} layer`} /><span className="lr-type-swatch" style={{background:info.color}} aria-hidden="true" /><strong id={`lr-group-${source.key}`}>{source.key}</strong></label><span className="lr-group-count">{active} included</span></div>
              <p className="lr-type-description">{info.name}</p>
              <p className="lr-assessment-state">{source.state==='found'?`${source.count} model proposals${source.reliability==='provisional'?' · experimental':''}`:source.state==='none'?'None detected by model':'Not assessed by model'}</p>
              {source.state==='not_assessed' && <p className="lr-unknown" title={source.why}>Unknown, not a negative finding</p>}
              {source.count>source.polygons.filter(p=>Array.isArray(p) && p.length>=3).length && source.state==='found' && <p className="lr-unknown">Some proposals have no drawable boundary.</p>}
              <ul>{group.map(mark=><li key={mark.id}><button type="button" id={`lr-row-${mark.id}`} className={`lr-lesion-row is-${mark.state} ${selectedId===mark.id?'is-selected':''}`} aria-current={selectedId===mark.id?'true':undefined} onClick={()=>focusMark(mark)} disabled={!canEdit}>
                <span className="lr-row-symbol" aria-hidden="true">{mark.source==='clinician'?'+':mark.state==='confirmed'?'✓':mark.state==='rejected'?'×':'◌'}</span><span><strong>{markLabel(mark)}</strong><small>{mark.source==='clinician'?'Clinician-added · ':''}{mark.state}{mark.note?' · note':''}{mark.originalKey && mark.originalKey!==mark.key?` · was ${mark.originalKey}`:''}</small></span><span aria-hidden="true">↗</span>
              </button></li>)}</ul>
            </section>;
          })}
        </div>
        <div className="lr-export"><button type="button" className="lr-button lr-primary" onClick={download} disabled={!hasEdits}>Export review draft</button><button type="button" className="lr-button" onClick={()=>{editDocument(()=>reviewDocument(baseline));setSelectedId(null);setSelectedUncertain(null);setAdding(false);setTool('pan');}} disabled={!hasEdits}>Reset review</button><p className="lr-muted">JSON includes geometry, decisions, notes and the rule trace. No image is included.</p></div>
      </aside>
    </div>
    <p className="lr-live-notice" role="status" aria-live="polite">{notice}</p>
    <ContestPanel caseId={c.id} document={history.present} modelVersion={uncertainty?.model_version || c.modelVersion} capabilities={capabilities} onSubmitted={doc=>{setExported(JSON.stringify(doc));setNotice('Feedback queued for validation. Your clinical assessment is saved separately.');}} />
    <Help open={help} onClose={closeHelp} />
  </section>;
}
