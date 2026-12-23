import { useState } from "react";
import { grades, Scale } from "../landing/Features.jsx";
import { colours, Photograph, readSample, useSamples } from "./samples.jsx";

export default function Viewer() {
  const data = useSamples();
  const [index, setIndex] = useState(2);
  const [all, setAll] = useState(false);
  if (!data)
    return (
      <p role="status">
        {data === null
          ? "Sample photographs are unavailable. The next chapter explains the grade scale."
          : "Loading samples…"}
      </p>
    );
  const sample = data.samples[index] ?? data.samples[0];
  const { grade, expertGrade } = sample;
  const { marks: lesions, findings, key } = readSample(sample);
  const marks = all ? lesions : key;
  return (
    <>
      <div className="book-tools">
        <strong>Sample cases</strong>
        <div>
          {["Key findings", "All lesions"].map((label, i) => (
            <button
              key={label}
              aria-pressed={all === !!i}
              onClick={() => setAll(!!i)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="book-view">
        <div className="book-rail">
          {data.samples.map((s, i) => (
            <button
              key={s.id}
              aria-label={`Sample ${i + 1}, grade ${s.grade}`}
              aria-pressed={s === sample}
              onClick={() => {
                setIndex(i);
                setAll(false);
              }}
            >
              S{i + 1}
              <small>ICDR {s.grade}</small>
            </button>
          ))}
        </div>
        <Photograph key={sample.id} sample={sample} marks={marks} />
        <div className="book-result" aria-live="polite" aria-atomic="true">
          <small>AI grade · ICDR</small>
          <h3>
            {grade} · {grades[grade]}
          </h3>
          <Scale grade={grade} />
          <p>
            <strong>{findings.headline}</strong>
            {findings.detail && <span>{findings.detail}</span>}
            <span>Dataset expert grade: {expertGrade}.</span>
          </p>
          <strong>
            Showing {marks.length} of {lesions.length} marks
          </strong>
          <div className="book-legend">
            {Object.entries(colours).map(([key, color]) => {
              const count = marks.filter((m) => m.key === key).length;
              return (
                count > 0 && (
                  <span key={key}>
                    <i style={{ background: color }} />
                    {key} {count}
                  </span>
                )
              );
            })}
          </div>
        </div>
      </div>
      <p className="book-source">{data.attribution}</p>
      <p>
        Key findings shows a selection for the grade. Switch to All lesions to
        see every detector mark. A mark is a suggestion to check against the
        photograph.
      </p>
    </>
  );
}
