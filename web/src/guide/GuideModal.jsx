import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { colours, Fundus, readSample, useSamples } from "./samples.jsx";

const GRADES = ["No DR", "Mild NPDR", "Moderate NPDR", "Severe NPDR", "Proliferative DR"];
const VIEWS = ["Original", "Key findings", "All lesions"];

const CRITERIA = [
  ["No abnormality", "No marks"],
  ["Microaneurysms (MA) only", "All microaneurysms"],
  ["More than microaneurysms, less than severe NPDR",
    "All haemorrhages (HE), plus one example each of hard (EX) and soft exudates (SE)"],
  ["More than 20 haemorrhages in each of 4 quadrants, or venous beading in 2 or more, or prominent IRMA in 1 or more. No proliferative signs",
    "IRMA, and haemorrhages with a count for each quadrant"],
  ["Neovascularisation, or vitreous or preretinal haemorrhage",
    "Neovascularisation (NV). If none is found, the page tells you to look for it"],
];
const SHORTCUTS = [
  ["A", "Confirm the selected mark"],
  ["R", "Reject the selected mark"],
  ["1 to 6", "Set the type: MA, HE, EX, SE, IRMA, NV"],
  ["N", "Next unreviewed mark"],
  ["H", "Hide or show marks"],
  ["Z / Shift+Z", "Undo / redo"],
  ["?", "Show all shortcuts"],
];

function Samples() {
  const data = useSamples();
  const [index, setIndex] = useState(2);
  const [view, setView] = useState(1);
  if (!data)
    return (
      <div className="modal-page">
        <p role="status">
          {data === null ? "The sample photographs could not be loaded." : "Loading samples…"}
        </p>
      </div>
    );
  const sample = data.samples[index];
  const { marks, key, findings } = readSample(sample);
  const shown = [[], key, marks][view];
  const score = Math.min(4, Math.max(0, sample.score));
  return (
    <div className="modal-body">
      <div className="modal-rail">
        {data.samples.map((item, i) => (
          <button
            key={item.id}
            type="button"
            className={`modal-thumb ${i === index ? "modal-thumb-active" : ""}`}
            aria-pressed={i === index}
            aria-label={`Sample with grade ${item.grade}, ${GRADES[item.grade]}`}
            onClick={() => setIndex(i)}
          >
            <Fundus sample={item} />
            <span>G{item.grade}</span>
          </button>
        ))}
      </div>

      <div className="modal-main">
        <div className="modal-circle">
          <Fundus sample={sample} marks={shown} />
        </div>
        <div className="view-tabs">
          {VIEWS.map((label, i) => (
            <button
              key={label}
              type="button"
              className={`view-tab ${view === i ? "view-tab-active" : ""}`}
              aria-pressed={view === i}
              onClick={() => setView(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="modal-caption">
          {view === 0
            ? "Original fundus photograph"
            : `Showing ${shown.length} of ${marks.length} marks`}
        </p>
      </div>

      <aside className="modal-panel" aria-live="polite">
        <p className="panel-title">AI Screening Result</p>
        <div className={`grade-block ${sample.grade === 0 ? "grade-block-0" : ""}`}>
          <span className="grade-sub">Diabetic Retinopathy</span>
          <p className="grade-name">{GRADES[sample.grade]}</p>
          <span className="grade-sub">ICDR grade {sample.grade}</span>
          <div className="score-row">
            <span className="score-val">{score.toFixed(2)}</span>
            <span className="score-lab">Severity score</span>
          </div>
        </div>
        <div className="scale">
          <div className="scale-track">
            <span className="scale-marker" style={{ left: `${(score / 4) * 100}%` }} />
          </div>
          <div className="scale-ticks">
            {["No DR", "Mild", "Moderate", "Severe", "PDR"].map((t) => (
              <span className="scale-tick" key={t}>{t}</span>
            ))}
          </div>
        </div>
        <p className="weight-label">{findings.headline}</p>
        {findings.detail && <p className="modal-focus">{findings.detail}</p>}
        {shown.length > 0 && (
          <p className="modal-legend">
            {Object.entries(colours).map(([type, color]) => {
              const n = shown.filter((m) => m.key === type).length;
              return n > 0 && (
                <span key={type}><i style={{ background: color }} />{type} {n}</span>
              );
            })}
          </p>
        )}
        <p className="proto-note">
          Photograph: IDRiD (Porwal et al., 2018), CC BY 4.0. Its expert grade is{" "}
          {sample.expertGrade}. Marks and grade are real model output.
        </p>
      </aside>
    </div>
  );
}

const CHAPTERS = [
  ["samples", "Sample cases", <Samples />],
  ["start", "Your first case", (
    <div className="modal-page">
      <ol className="modal-steps">
        {[
          ["New case", "Sign in, open My cases and choose New case. Enter the patient code."],
          ["Choose the eye", "Add a photograph for the right eye, the left eye or both. Each eye is graded separately."],
          ["Read the result", "Compare the grade and the marks with your own examination, then record your assessment."],
        ].map(([title, text], i) => (
          <li key={title}><b>0{i + 1}</b><h3 className="h3">{title}</h3><p>{text}</p></li>
        ))}
      </ol>
      <p>Use a colour fundus photograph centred on the retina, in JPEG or PNG, up to 12 MB.</p>
    </div>
  )],
  ["grades", "ICDR grades", (
    <div className="modal-page">
      <table>
        <thead><tr><th>Grade</th><th>ICDR definition</th><th>Shown in Key findings</th></tr></thead>
        <tbody>
          {CRITERIA.map(([definition, marks], i) => (
            <tr key={i}><th scope="row">{i} · {GRADES[i]}</th><td>{definition}</td><td>{marks}</td></tr>
          ))}
        </tbody>
      </table>
      <p>The software does not assess venous beading or vitreous and preretinal haemorrhage. Check these yourself.</p>
    </div>
  )],
  ["marks", "Reviewing marks", (
    <div className="modal-page">
      <p>
        Select a mark to confirm it, reject it or change its type. If the detector
        missed something, choose Add lesion, pick the type and click the spot.
      </p>
      <table>
        <thead><tr><th>Key</th><th>Action</th></tr></thead>
        <tbody>
          {SHORTCUTS.map(([keys, action]) => (
            <tr key={keys}><th scope="row">{keys}</th><td>{action}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )],
  ["assessment", "Your assessment", (
    <div className="modal-page">
      <h3 className="h3">You agree</h3>
      <p>Choose Agree, then save. The case moves to Reviewed.</p>
      <h3 className="h3">You disagree</h3>
      <p>Choose the correct ICDR grade and write your reason. The AI grade stays on record next to yours.</p>
      <h3 className="h3">The marks and the grade do not match</h3>
      <p>
        This can happen, because one model grades the photograph and another marks
        the lesions. Rejecting a mark updates the counts but never changes the AI
        grade. Go by what you see in the photograph.
      </p>
    </div>
  )],
  ["limits", "Limits", (
    <div className="modal-page">
      <h3 className="h3">A research prototype, not a medical device</h3>
      <p>It can miss lesions or mark normal structures. Grade 0 does not rule out disease.</p>
      <h3 className="h3">Always check yourself</h3>
      <p>
        Look at the whole photograph, including areas without marks. Look for
        neovascularisation, venous beading and vitreous or preretinal haemorrhage.
      </p>
      <h3 className="h3">Poor photographs</h3>
      <p>If the photograph is blurred or cut off, or the result conflicts with your examination, take a better one before grading.</p>
    </div>
  )],
];

export default function GuideModal() {
  const navigate = useNavigate();
  const location = useLocation();
  const dialog = useRef(null);
  const [chapter, setChapter] = useState(() =>
    Math.max(0, CHAPTERS.findIndex(([id]) => location.hash === "#" + id)),
  );

  // showModal() keeps focus inside, closes on Escape and dims the page behind.
  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
    element.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      element.close();
    };
  }, []);

  // On a phone the chapter tabs scroll sideways; keep the current one in view.
  useEffect(() => {
    dialog.current
      .querySelector(".modal-chapters .view-tab-active")
      .scrollIntoView({ block: "nearest", inline: "center" });
  }, [chapter]);

  // Opened from inside the site: go back to that page. Opened by link: go home.
  const close = () => (location.state?.inside ? navigate(-1) : navigate("/"));
  function go(next) {
    setChapter(next);
    dialog.current.scrollTop = 0;
  }

  return (
    <dialog
      ref={dialog}
      className="modal-shell"
      tabIndex={-1}
      aria-labelledby="guide-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === dialog.current && close()}
    >
      <header className="modal-head">
        <div>
          <h2 className="modal-title" id="guide-title">RetinaX.ai Guide</h2>
          <p className="modal-sub">Pick a retinal sample, or read how to review a case.</p>
        </div>
        <button type="button" className="modal-close" onClick={close} aria-label="Close guide">
          <X size={18} />
        </button>
      </header>

      <div className="modal-chapters">
        <div className="view-tabs">
          {CHAPTERS.map(([id, title], i) => (
            <button
              key={id}
              type="button"
              className={`view-tab ${i === chapter ? "view-tab-active" : ""}`}
              aria-pressed={i === chapter}
              onClick={() => go(i)}
            >
              {title}
            </button>
          ))}
        </div>
      </div>

      <div key={chapter}>{CHAPTERS[chapter][2]}</div>

      <footer className="modal-foot">
        <button type="button" className="btn btn-outline btn-sm" disabled={chapter === 0}
                onClick={() => go(chapter - 1)}>
          <ArrowLeft size={16} /> Previous
        </button>
        <span>{chapter + 1} / {CHAPTERS.length}</span>
        {chapter < CHAPTERS.length - 1 ? (
          <button type="button" className="btn btn-retina btn-sm" onClick={() => go(chapter + 1)}>
            Next <ArrowRight size={16} />
          </button>
        ) : (
          <button type="button" className="btn btn-retina btn-sm" onClick={close}>Done</button>
        )}
      </footer>
    </dialog>
  );
}
