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

// The retina sits in the middle of each photograph, so a centred square crop
// fits the round frames used across the landing page and the guide.
export function Fundus({ sample, marks = [] }) {
  const { image, width, height, grade } = sample;
  return (
    <svg
      className="fundus"
      viewBox={`${(width - height) / 2} 0 ${height} ${height}`}
      role="img"
      aria-label={`Sample fundus photograph, ICDR grade ${grade}, ${marks.length} marks shown`}
    >
      <image href={image} width={width} height={height} />
      {marks.map(({ id, key, polygon }) => (
        <polygon
          key={id}
          points={polygon.join(" ")}
          fill={colours[key]}
          fillOpacity=".28"
          stroke={colours[key]}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
