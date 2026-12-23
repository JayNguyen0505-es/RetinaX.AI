import { useState, useEffect } from "react";
import { Pause, Play, Check } from "lucide-react";
import { Photograph, readSample, useSamples } from "../guide/samples.jsx";
export const grades = [
  "No DR",
  "Mild NPDR",
  "Moderate NPDR",
  "Severe NPDR",
  "Proliferative DR",
];
export function Scale({ grade }) {
  return (
    <div className="rx-scale" aria-label={"ICDR grade " + grade + " of 4"}>
      {grades.map((label, i) => (
        <span
          key={i}
          style={{ borderColor: "var(--g" + i + ")" }}
          aria-current={i === grade ? "step" : undefined}
        >
          {i}
        </span>
      ))}
    </div>
  );
}

const slides = [
  [
    "Read the ICDR grade",
    "The model places the photograph on the five-point ICDR scale, from no diabetic retinopathy to proliferative disease.",
  ],
  [
    "Start with key findings",
    "The first view shows only the marks that matter for the suggested grade. All lesions brings back everything the detector found.",
  ],
  [
    "Check each quadrant",
    "Haemorrhages are counted in each quadrant for the 4‑2‑1 rule. Venous beading is not assessed, so check it yourself.",
  ],
  [
    "You have the last word",
    "Agree with the grade, or record a correction with your reason. The AI grade and yours are both kept.",
  ],
];

function Visual({ index, data }) {
  const [all, setAll] = useState(false);
  // Alternates between the two views, as the doctor would with the switch.
  useEffect(() => {
    if (index !== 1 || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const id = setInterval(() => setAll((v) => !v), 2200);
    return () => {
      clearInterval(id);
      setAll(false);
    };
  }, [index]);
  if (!data) return <div className="rx-photo-empty" />;
  const sample = data.samples.find((s) => s.grade === (index === 2 ? 4 : 2));
  const { marks, findings, key } = readSample(sample);
  const haemorrhages = marks.filter((m) => m.key === "HE");
  const shown = [[], all ? marks : key, haemorrhages, key][index];
  return (
    <>
      <Photograph sample={sample} marks={shown} quadrants={index === 2} />
      {index === 2 &&
        findings.quadrants.map((n, i) => (
          <b className={"rx-count q" + i} key={i}>
            {n}
          </b>
        ))}
      <div className="rx-float" key={index}>
        {index === 0 && (
          <>
            <small>AI grade · ICDR</small>
            <strong>
              {sample.grade} · {grades[sample.grade]}
            </strong>
            <Scale grade={sample.grade} />
          </>
        )}
        {index === 1 && (
          <>
            <span className="rx-switch" aria-hidden="true">
              <i className={all ? "" : "is-on"}>Key findings</i>
              <i className={all ? "is-on" : ""}>All lesions</i>
            </span>
            <small>
              Showing {shown.length} of {marks.length} marks
            </small>
          </>
        )}
        {index === 2 && (
          <>
            <strong>Haemorrhages by quadrant</strong>
            <small>4-2-1 needs more than 20 in all four</small>
          </>
        )}
        {index === 3 && (
          <>
            <small>
              AI grade <b>2 · Moderate NPDR</b>
            </small>
            <small>
              Your grade <b>2 · Moderate NPDR</b>
            </small>
            <strong className="rx-saved">
              <Check size={16} /> Assessment saved
            </strong>
          </>
        )}
      </div>
    </>
  );
}

export default function Features() {
  const data = useSamples();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [reduce, setReduce] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduce(media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const stopped = paused || hover || reduce;
  useEffect(() => {
    if (stopped) return;
    const id = setTimeout(() => setIndex((index + 1) % slides.length), 6500);
    return () => clearTimeout(id);
  }, [stopped, index]);
  return (
    <section
      className="section"
      id="features"
      aria-labelledby="features-title"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div className="container">
        <div className="rx-features-head">
          <div>
            <span className="eyebrow">Features</span>
            <h2 id="features-title">Built around the doctor’s review</h2>
            <p className="section-lead">
              Real model output on a public photograph, shown the way the case
              page shows it.
            </p>
          </div>
          {!reduce && (
            <button
              aria-label={paused ? "Resume slideshow" : "Pause slideshow"}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play size={18} /> : <Pause size={18} />}
            </button>
          )}
        </div>
        <div className="rx-features">
          <ol>
            {slides.map(([title, text], i) => (
              <li key={title} className={i === index ? "is-on" : ""}>
                <button
                  aria-pressed={i === index}
                  onClick={() => {
                    setIndex(i);
                    setPaused(true);
                  }}
                >
                  <span className="flow-num">0{i + 1}</span>
                  <span>
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="rx-stage">
            <Visual index={index} data={data} />
          </div>
        </div>
        <p className="rx-credit">
          Photographs: IDRiD (Porwal et al., 2018), CC BY 4.0.
        </p>
      </div>
    </section>
  );
}
