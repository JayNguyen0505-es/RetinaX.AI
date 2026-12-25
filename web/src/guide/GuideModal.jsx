import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { colours, Fundus, readSample, useSamples } from "./samples.jsx";
import { decimal, t } from "../i18n/index.js";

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
          {data === null ? t("The sample photographs could not be loaded.") : t("Loading samples…")}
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
            aria-label={t("Sample with grade {grade}, {name}", { grade: item.grade, name: t(GRADES[item.grade]) })}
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
              {t(label)}
            </button>
          ))}
        </div>
        <p className="modal-caption">
          {view === 0
            ? t("Original fundus photograph")
            : t("Showing {n} of {total} marks", { n: shown.length, total: marks.length })}
        </p>
      </div>

      <aside className="modal-panel" aria-live="polite">
        <p className="panel-title">{t("AI Screening Result")}</p>
        <div className={`grade-block ${sample.grade === 0 ? "grade-block-0" : ""}`}>
          <span className="grade-sub">{t("Diabetic Retinopathy")}</span>
          <p className="grade-name">{t(GRADES[sample.grade])}</p>
          <span className="grade-sub">{t("Grade {grade}", { grade: sample.grade })}</span>
          <div className="score-row">
            <span className="score-val">{decimal(score, 2)}</span>
            <span className="score-lab">{t("Severity score")}</span>
          </div>
        </div>
        <div className="scale">
          <div className="scale-track">
            <span className="scale-marker" style={{ left: `${(score / 4) * 100}%` }} />
          </div>
          <div className="scale-ticks">
            {["No DR", "Mild", "Moderate", "Severe", "PDR"].map((step) => (
              <span className="scale-tick" key={step}>{t(step)}</span>
            ))}
          </div>
        </div>
        <p className="weight-label">{t(findings.headline)}</p>
        {findings.notes.length > 0 && (
          <p className="modal-focus">{findings.notes.map(([text, values]) => t(text, values)).join(" ")}</p>
        )}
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
          {t("Photograph: IDRiD (Porwal et al., 2018), CC BY 4.0. Its expert grade is {grade}. Marks and grade are real model output.",
            { grade: sample.expertGrade })}
        </p>
      </aside>
    </div>
  );
}

const Table = ({ head, rows }) => (
  <table>
    <thead><tr>{head.map((h) => <th key={h}>{t(h)}</th>)}</tr></thead>
    <tbody>
      {rows.map(([name, ...cells]) => (
        <tr key={name}>
          <th scope="row">{name}</th>
          {cells.map((cell, i) => <td key={cell} data-label={t(head[i + 1])}>{t(cell)}</td>)}
        </tr>
      ))}
    </tbody>
  </table>
);
const Topic = ({ title, children }) => (
  <><h3 className="h3">{t(title)}</h3><p>{t(children)}</p></>
);

// Functions, not elements: each one reads the language when it is shown.
const CHAPTERS = [
  ["samples", "Sample cases", () => <Samples />],
  ["start", "Your first case", () => (
    <div className="modal-page">
      <ol className="modal-steps">
        {[
          ["New case", "Sign in, open My cases and choose New case. Enter the patient code."],
          ["Choose the eye", "Add a photograph for the right eye, the left eye or both. Each eye is graded separately."],
          ["Read the result", "Compare the grade and the marks with your own examination, then record your assessment."],
        ].map(([title, text], i) => (
          <li key={title}><b>0{i + 1}</b><Topic title={title}>{text}</Topic></li>
        ))}
      </ol>
      <p>{t("Use a colour fundus photograph centred on the retina, in JPEG or PNG, up to 12 MB.")}</p>
    </div>
  )],
  ["grades", "Grading scale", () => (
    <div className="modal-page">
      <Topic title="Which scale is used?">
        RetinaX.ai grades with the International Clinical Diabetic Retinopathy (ICDR) severity scale (Wilkinson et al., Ophthalmology, 2003). It has five grades, from 0 to 4. A higher grade means more severe disease.
      </Topic>
      <Table head={["Grade", "ICDR definition", "Shown in Key findings"]}
             rows={CRITERIA.map((cells, i) => [`${i} · ${t(GRADES[i])}`, ...cells])} />
      <p>{t("The worklist calls grade 2 and above referable. The software does not assess venous beading or vitreous and preretinal haemorrhage. Check these yourself.")}</p>
    </div>
  )],
  ["marks", "Reviewing marks", () => (
    <div className="modal-page">
      <p>{t("Select a mark to confirm it, reject it or change its type. If the detector missed something, open All lesions, choose Add lesion, pick the type and click the spot.")}</p>
      <Table head={["Key", "Action"]} rows={SHORTCUTS.map(([keys, action]) => [t(keys), action])} />
    </div>
  )],
  ["assessment", "Your assessment", () => (
    <div className="modal-page">
      <Topic title="You agree">Choose Agree, then save. The case moves to Reviewed.</Topic>
      <Topic title="You disagree">Choose the correct grade and write your reason. The AI grade stays on record next to yours.</Topic>
      <Topic title="The marks and the grade do not match">
        This can happen, because one model grades the photograph and another marks the lesions. Rejecting a mark updates the counts but never changes the AI grade. Go by what you see in the photograph.
      </Topic>
    </div>
  )],
  ["limits", "Limits", () => (
    <div className="modal-page">
      <Topic title="A research prototype, not a medical device">It can miss lesions or mark normal structures. Grade 0 does not rule out disease.</Topic>
      <Topic title="Always check yourself">
        Look at the whole photograph, including areas without marks. Look for neovascularisation, venous beading and vitreous or preretinal haemorrhage.
      </Topic>
      <Topic title="Poor photographs">
        If the photograph is blurred or cut off, or the result conflicts with your examination, take a better one before grading.
      </Topic>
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
          <h2 className="modal-title" id="guide-title">{t("RetinaX.ai Guide")}</h2>
          <p className="modal-sub">{t("Pick a retinal sample, or read how to review a case.")}</p>
        </div>
        <button type="button" className="modal-close" onClick={close} aria-label={t("Close guide")}>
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
              {t(title)}
            </button>
          ))}
        </div>
      </div>

      <div key={chapter}>{CHAPTERS[chapter][2]()}</div>

      <footer className="modal-foot">
        <button type="button" className="btn btn-outline btn-sm" disabled={chapter === 0}
                onClick={() => go(chapter - 1)}>
          <ArrowLeft size={16} /> {t("Previous")}
        </button>
        <span>{chapter + 1} / {CHAPTERS.length}</span>
        {chapter < CHAPTERS.length - 1 ? (
          <button type="button" className="btn btn-retina btn-sm" onClick={() => go(chapter + 1)}>
            {t("Next")} <ArrowRight size={16} />
          </button>
        ) : (
          <button type="button" className="btn btn-retina btn-sm" onClick={close}>{t("Done")}</button>
        )}
      </footer>
    </dialog>
  );
}
