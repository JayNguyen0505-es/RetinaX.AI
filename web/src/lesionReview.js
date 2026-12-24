// Review state is separate from the API's immutable found/none/not_assessed states.
// The colours follow Okabe–Ito; labels and stroke patterns also encode identity.
export const REVIEW_TYPES = [
  {key: 'MA', name: 'Microaneurysms', color: '#56B4E9'},
  {key: 'HE', name: 'Haemorrhages', color: '#E69F00'},
  {key: 'EX', name: 'Hard exudates', color: '#F0E442'},
  {key: 'SE', name: 'Soft exudates', color: '#009E73'},
  {key: 'IRMA', name: 'IRMA', color: '#CC79A7'},
  {key: 'NV', name: 'Neovascularisation', color: '#D55E00'},
];
export const TYPE_KEYS = REVIEW_TYPES.map(t => t.key);
export const PROXY_RULE_ID = 'rx-concept-preview-v1';

export function validFrame(size) {
  return Number.isFinite(size?.width) && size.width > 0
    && Number.isFinite(size?.height) && size.height > 0;
}

export function validPolygon(points) {
  return Array.isArray(points) && points.length >= 3
    && points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
}

export function sourceClasses(lesions) {
  return REVIEW_TYPES.map(({key}) => {
    const item = lesions?.classes?.find(c => c.key === key);
    const state = ['found', 'none', 'not_assessed'].includes(item?.state) ? item.state : 'not_assessed';
    return {...item, key, state, count: Number.isInteger(item?.count) && item.count >= 0 ? item.count : 0,
      polygons: state === 'found' && Array.isArray(item?.polygons) ? item.polygons : [],
      why: item?.why || (state === 'not_assessed' ? lesions?.reason || 'No assessment available' : null)};
  });
}

export function initialMarks(lesions) {
  return sourceClasses(lesions).flatMap(c => c.polygons.flatMap((polygon, index) => {
    if (!validPolygon(polygon)) return [];
    const value = c.confidences?.[index] ?? c.confidence;
    return [{id: `${c.key}-${index}`, key: c.key, originalKey: c.key, index, polygon,
      source: 'model', state: 'unreviewed', note: '',
      confidence: Number.isFinite(value) && value >= 0 && value <= 1 ? value : null}];
  }));
}

export const centre = mark => {
  const xs = mark.polygon.map(p => p[0]), ys = mark.polygon.map(p => p[1]);
  return {x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2};
};
export const bounds = mark => {
  const xs = mark.polygon.map(p => p[0]), ys = mark.polygon.map(p => p[1]);
  return {x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs)-Math.min(...xs), height: Math.max(...ys)-Math.min(...ys)};
};

export function reviewHistory(state, action) {
  if (action.type === 'undo' && state.past.length) return {
    past: state.past.slice(0, -1), present: state.past.at(-1), future: [state.present, ...state.future],
  };
  if (action.type === 'redo' && state.future.length) return {
    past: [...state.past, state.present], present: state.future[0], future: state.future.slice(1),
  };
  if (action.type !== 'edit') return state;
  const next = action.update(state.present);
  if (JSON.stringify(next) === JSON.stringify(state.present)) return state;
  const coalesce = action.group && action.group === state.lastGroup;
  return {past: coalesce ? state.past : [...state.past, state.present], present: next, future: [], lastGroup: action.group};
}

export function addedMark(start, end, key, size, id) {
  if (!validFrame(size) || !TYPE_KEYS.includes(key)) return null;
  const clamp = ([x,y]) => [Math.max(0, Math.min(size.width-.001, x)), Math.max(0, Math.min(size.height-.001, y))];
  const [x1,y1] = clamp([start.x,start.y]), [x2,y2] = clamp([end.x,end.y]);
  const distance = Math.hypot(x2-x1,y2-y1);
  const radius = Math.max(2, Math.min(size.width, size.height) * .009);
  const polygon = distance >= radius ? [[x1,y1],[x2,y1],[x2,y2],[x1,y2]]
    : Array.from({length:16},(_,i)=>clamp([x1 + radius*Math.cos(i*Math.PI/8), y1 + radius*Math.sin(i*Math.PI/8)]));
  // A horizontal/vertical drag still needs an area, rather than a zero-width polygon.
  if (distance >= radius && (Math.abs(x2-x1)<1 || Math.abs(y2-y1)<1)) {
    return addedMark({x:x1,y:y1},{x:x1,y:y1},key,size,id);
  }
  return {id, key, originalKey: null, index: null, polygon, source: 'clinician', state: 'confirmed', note:'', confidence:null};
}

/** A transparent research proxy, never a replacement for the saved model grade.
 * Defaults mirror D's untuned concept rule: NV>=1; IRMA>=2 or HE>=21 in
 * each quadrant; other non-MA>=1; MA>=1. Venous beading is not represented.
 * Unreviewed proposals participate, rejected ones do not. Unknown classes stay
 * unknown: the numeric result is an evidence floor and is shown as "at least".
 */
export function previewGrade(marks, lesions, size) {
  const classes = sourceClasses(lesions);
  const counts = Object.fromEntries(TYPE_KEYS.map(k => [k, 0]));
  const quadrants = [0,0,0,0];
  for (const mark of marks) {
    if (mark.state === 'rejected' || !TYPE_KEYS.includes(mark.key)) continue;
    counts[mark.key]++;
    if (mark.key === 'HE' && validFrame(size)) {
      const p=centre(mark);quadrants[(p.y >= size.height/2 ? 2 : 0)+(p.x >= size.width/2 ? 1 : 0)]++;
    }
  }
  const unknown = classes.filter(c => c.state === 'not_assessed').map(c => c.key);
  const unlocalized = classes.filter(c => c.state === 'found'
    && c.count !== initialMarks({classes:[c]}).length).map(c => c.key);
  let grade=0, rule='No included mark meets a proxy threshold.';
  if (counts.NV) {grade=4;rule=`NV ×${counts.NV} meets the proliferative proxy.`;}
  else if (counts.IRMA >= 2) {grade=3;rule=`IRMA ×${counts.IRMA} meets the severe proxy (≥2 marks).`;}
  else if (quadrants.every(n => n >= 21)) {grade=3;rule=`HE in all four quadrants (${quadrants.join(' / ')}) meets the severe proxy (≥21 each).`;}
  else if (['HE','EX','SE','IRMA'].some(k=>counts[k])) {
    grade=2;rule=`${['HE','EX','SE','IRMA'].filter(k=>counts[k]).map(k=>`${k} ×${counts[k]}`).join(', ')} meets the moderate proxy.`;
  } else if(counts.MA) {grade=1;rule=`MA ×${counts.MA} meets the mild proxy.`;}
  const unreviewed=marks.filter(m=>m.source==='model' && m.state==='unreviewed').length;
  const unavailable = !validFrame(size) || unlocalized.length > 0;
  return {grade: unavailable ? null : grade, rule, counts, unknown, unlocalized, unreviewed,
    incomplete: unknown.length > 0, ruleId: PROXY_RULE_ID,
    trace: [rule, `Included marks: ${TYPE_KEYS.map(k=>`${k} ${counts[k]}`).join(' · ')}.`,
      unreviewed ? `${unreviewed} unreviewed proposal${unreviewed===1?'':'s'} included.` : 'All visible proposals reviewed.',
      unknown.length ? `Not assessed by model: ${unknown.join(', ')}. Clinician marks do not establish absence elsewhere.` : 'All six model classes assessed.',
      ...(unavailable ? ['Preview unavailable: image coordinates or complete polygon evidence are missing.'] : [])]};
}

export function traceDiff(before, after) {
  const previous = new Set(before), next = new Set(after);
  return [...before.filter(line=>!next.has(line)).map(text=>({kind:'removed',text})),
    ...after.map(text=>({kind:previous.has(text)?'unchanged':'added',text}))];
}

export function exportReview(caseId, modelGrade, lesions, size, marks) {
  return {schema:'retinax-lesion-review-v1', caseId, exportedAt:new Date().toISOString(),
    coordinates:'original_image_pixels', imageSize:size, modelGrade,
    originalLesions:lesions, marks, preview:previewGrade(marks,lesions,size),
    scope:'Local research review draft; not saved to the case API or used to train a model.'};
}

function polygonArea({polygon}) {
  return Math.abs(polygon.reduce((sum,[x,y],i)=>{
    const [u,v] = polygon[(i+1)%polygon.length];
    return sum + x*v - y*u;
  },0))/2;
}

export function keyFindings({grade, marks, lesions, size}) {
  const active = marks.filter(m=>m.state!=='rejected');
  const ids = new Set(active.filter(m=>m.source==='clinician').map(m=>m.id));
  const groups = Object.fromEntries(TYPE_KEYS.map(key=>[key,active.filter(m=>m.key===key)]));
  const {MA,HE,EX,SE,IRMA,NV} = groups;
  const notAssessed = sourceClasses(lesions).filter(c=>c.state==='not_assessed').map(c=>c.key);
  const quadrants = [0,0,0,0];
  if(validFrame(size)) for(const mark of HE) {
    const {x,y}=centre(mark);
    quadrants[(x>=size.width/2?1:0)+(y>=size.height/2?2:0)]++;
  }
  const extensive = quadrants.every(n=>n>20);
  const include = group=>group.forEach(m=>ids.add(m.id));
  function example(group) {
    const best = group.slice().sort((a,b)=>(b.confidence??-1)-(a.confidence??-1)
      || polygonArea(b)-polygonArea(a))[0];
    if(best) ids.add(best.id);
  }
  // Each note is [template, values], so the page can show it in either language.
  let basis='defining', headline='';
  const notes=[], note=(text,values)=>notes.push([text,values]);
  switch(grade) {
    case 4:
      if(NV.length) {
        include(NV);
        headline='Neovascularisation';
      } else {
        basis='supporting';
        headline='No neovascularisation located';
        [IRMA,HE,SE,EX,MA].forEach(example);
        note('The model graded this eye 4, but no neovascularisation was located. Check the disc, the arcades and for preretinal or vitreous haemorrhage yourself.');
      }
      break;
    case 3:
      include(IRMA);
      if(extensive || !IRMA.length) include(HE);
      headline=extensive ? 'Over 20 haemorrhages in each quadrant' : 'IRMA';
      if(!extensive && !IRMA.length) {
        basis='supporting';
        headline='The marks do not meet 4-2-1';
      }
      note('Venous beading is not assessed by this software.');
      break;
    case 2:
      include(HE);
      [EX,SE].forEach(example);
      headline=HE.length?'Haemorrhages by quadrant':EX.length || SE.length?'Exudates':'No haemorrhages or exudates located';
      if(!HE.length && !EX.length && !SE.length) basis='none';
      if(MA.length) note(MA.length===1?'{n} microaneurysm marked.':'{n} microaneurysms marked.',{n:MA.length});
      break;
    case 1:
      include(MA);
      headline=MA.length?'Microaneurysms':'No microaneurysms located';
      if(!MA.length) basis='none';
      if(active.length>MA.length) note('Other lesion types were also found.');
      break;
    case 0:
      basis='none';
      headline='No diabetic retinopathy found by the model.';
      if(active.length) note(active.length===1?'{n} mark is available in All lesions.':'{n} marks are available in All lesions.',{n:active.length});
      break;
    default:
      basis='none';
      headline='No model grade available';
      include(active);
  }
  const rule=NV.length?4:extensive || IRMA.length?3:HE.length || EX.length || SE.length?2:MA.length?1:0;
  if(grade!=null && grade!==rule && basis!=='supporting') {
    note('The lesion rule differs from the model grade.');
  }
  const detail=notes.map(([text,values])=>text.replace('{n}',values?.n)).join(' ');
  const hiddenByType={};
  for(const m of marks) if(!ids.has(m.id)) hiddenByType[m.key]=(hiddenByType[m.key]||0)+1;
  return {ids,basis,headline,detail,notes,quadrants,shown:ids.size,total:marks.length,hiddenByType,notAssessed};
}
