import { useEffect, useState } from "react";
import { REVIEW_TYPES, keyFindings } from "../lesionReview.js";

export const colours = Object.fromEntries(
  REVIEW_TYPES.map((t) => [t.key, t.color]),
);

// Turns one exported sample into the same mark objects the case page uses, so
// the guide and the case page always apply one Key findings rule.
export function readSample(sample) {
  const marks = sample.lesions.map((l, i) => ({
    ...l,
    id: i,
    source: "model",
    state: "proposed",
  }));
  const size = { width: sample.width, height: sample.height };
  const findings = keyFindings({ grade: sample.grade, marks, size });
  return { marks, findings, key: marks.filter((m) => findings.ids.has(m.id)) };
}

export function useSamples() {
  const [data, setData] = useState();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/assets/guide/samples.json", { signal: controller.signal })
      .then((response) => response.json())
      .then((json) => {
        if (!json.samples?.length) throw Error();
        setData(json);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      });
    return () => controller.abort();
  }, []);
  return data;
}

export function Photograph({ sample, marks, quadrants }) {
  const [failed, setFailed] = useState(false);
  const { image, width, height } = sample;
  return (
    <div className="book-photo">
      {failed ? (
        <p role="alert">Photograph unavailable.</p>
      ) : (
        <div style={{ aspectRatio: width + "/" + height }}>
          <img
            src={image}
            onError={() => setFailed(true)}
            alt={"Sample fundus photograph, ICDR grade " + sample.grade}
          />
          <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            {quadrants && (
              <path
                d={`M${width / 2} 0V${height}M0 ${height / 2}H${width}`}
                stroke="#fff"
                strokeOpacity=".55"
                strokeDasharray="6 6"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {marks.map(({ id, key, polygon }) => (
              <polygon
                key={id}
                points={polygon.join(" ")}
                fill={colours[key]}
                fillOpacity=".24"
                stroke={colours[key]}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}
