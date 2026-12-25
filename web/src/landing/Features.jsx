import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Fundus, readSample, useSamples } from "../guide/samples.jsx";
import { locale, t } from "../i18n/index.js";

const SCALE = ["No DR", "Mild", "Moderate", "Severe", "PDR"];

// Illustrative only — no real patient data appears on the public page.
const ROWS = [
  { id: "VN-0505", eye: "OD", date: "2026-08-26", grade: "No DR", status: "Reviewed" },
  { id: "VN-0290", eye: "OS", date: "2026-08-25", grade: "Severe", status: "Awaiting review" },
  { id: "VN-0161", eye: "OD", date: "2026-08-24", grade: "Mild", status: "Reviewed" },
];

const FEATURES = [
  {
    title: "Fast DR Grading",
    text: "Upload a fundus photograph and receive an AI-assisted estimate of diabetic-retinopathy severity to support faster clinical review.",
    render: ({ sample, marks, key }) => (
      <div className="mock mock-grading">
        <div className="mock-fundus">
          <Fundus sample={sample} />
        </div>
        <div className="mock-scale">
          {SCALE.map((step, i) => (
            <div className={`scale-step ${i === sample.grade ? "scale-step-active" : ""}`} key={step}>
              <span className="scale-dot" />
              <span>{t(step)}</span>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    title: "See the Evidence Behind the Grade",
    text: "A lesion detector marks haemorrhages, exudates and other signs on the photograph, so you can check them against the grade instead of trusting a number alone.",
    render: ({ sample, marks, key }) => (
      <div className="mock mock-split">
        <div>
          <span className="mock-caption">{t("Original Fundus")}</span>
          <div className="mock-pane">
            <Fundus sample={sample} />
          </div>
        </div>
        <div>
          <span className="mock-caption">{t("Detected Lesions")}</span>
          <div className="mock-pane">
            <Fundus sample={sample} marks={marks} />
          </div>
        </div>
      </div>
    ),
  },
  {
    title: "Key Findings First",
    text: "The case opens on the marks that support the suggested grade. One click on All lesions brings back everything else the detector found.",
    render: ({ sample, marks, key }) => (
      <div className="mock mock-xai">
        <div className="mock-tabs">
          <span className="mock-tab mock-tab-active">{t("Key findings")} · {key.length}</span>
          <span className="mock-tab">{t("All lesions")} · {marks.length}</span>
        </div>
        <div className="mock-pane mock-pane-tall">
          <Fundus sample={sample} marks={key} />
        </div>
      </div>
    ),
  },
  {
    title: "The Clinician Has the Last Word",
    text: "Agreeing takes one click. Disagreeing needs a corrected grade and a written reason. The AI's original grade is never overwritten, so you can always compare the two.",
    render: ({ sample, marks, key }) => (
      <div className="mock mock-table">
        <div className="mini-row mini-head">
          <span>{t("Patient")}</span><span>{t("Eye")}</span><span>{t("Captured")}</span>
          <span>{t("AI grade")}</span><span>{t("Status")}</span>
        </div>
        {ROWS.map((row) => (
          <div className="mini-row" key={row.id}>
            <span className="mono">{row.id}</span>
            <span>{row.eye}</span>
            <span>{new Date(row.date).toLocaleDateString(locale(), { day: "2-digit", month: "short" })}</span>
            <span>{t(row.grade)}</span>
            <span>
              <em className={`chip ${row.status === "Reviewed" ? "chip-ok" : "chip-warn"}`}>
                {t(row.status)}
              </em>
            </span>
          </div>
        ))}
      </div>
    ),
  },
];

export default function Features() {
  const data = useSamples();
  const sample = data?.samples.find((s) => s.grade === 2);
  const shown = sample && { sample, ...readSample(sample) };
  const [index, setIndex] = useState(0);
  const [hover, setHover] = useState(false);
  const feature = FEATURES[index];
  const go = (next) => setIndex((next + FEATURES.length) % FEATURES.length);

  useEffect(() => {
    if (hover || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(
      () => setIndex((prev) => (prev + 1) % FEATURES.length), 6000);
    return () => window.clearTimeout(timer);
  }, [index, hover]);

  return (
    <section className="section" id="features">
      <div className="container">
        <span className="eyebrow">{t("Features")}</span>
        <h2 className="h2">{t("Built Around Clinician Review")}</h2>

        <div className="carousel card"
             onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          <div className="carousel-visual" key={`visual-${index}`}>{shown && feature.render(shown)}</div>

          <div className="carousel-copy" key={`copy-${index}`}>
            <span className="feature-index">
              0{index + 1} <em>/ 0{FEATURES.length}</em>
            </span>
            <h3 className="h3">{t(feature.title)}</h3>
            <p>{t(feature.text)}</p>

            <div className="carousel-controls">
              <button type="button" className="round-btn" onClick={() => go(index - 1)}
                      aria-label={t("Previous feature")}><ChevronLeft size={18} /></button>
              <button type="button" className="round-btn" onClick={() => go(index + 1)}
                      aria-label={t("Next feature")}><ChevronRight size={18} /></button>
              <div className="dots">
                {FEATURES.map((f, i) => (
                  <button key={f.title} type="button"
                          className={`dot ${i === index ? "dot-active" : ""}`}
                          onClick={() => setIndex(i)}
                          aria-label={t("Show feature {n}", { n: i + 1 })} />
                ))}
              </div>
            </div>
          </div>
        </div>
        <p className="photo-credit">{t("Photograph: IDRiD (Porwal et al., 2018), CC BY 4.0.")}</p>
      </div>
    </section>
  );
}
