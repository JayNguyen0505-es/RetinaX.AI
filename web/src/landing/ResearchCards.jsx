import { useEffect, useRef, useState } from "react";
const results = [
  [
    "Messidor-2",
    0.872,
    "1,744 photographs, two-model ensemble, no Messidor-2 labels used in training",
  ],
  ["MAPLES-DR", 0.818, "198 photographs, adapted with 80 local labels"],
  ["MESSIDOR", 0.903, "963 photographs, adapted with 80 local labels"],
  [
    "Proposed method",
    null,
    "Lesion-aware few-shot adapter, with the MS-Lesion detector",
  ],
];
function CountUp({ target }) {
  const ref = useRef(null);
  const [value, setValue] = useState(target);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches || !window.IntersectionObserver) return;
    setValue(0);
    let frame;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      function tick(now) {
        const t = Math.min(1, Math.max(0, (now - start) / 950));
        setValue(t === 1 ? target : target * (1 - (1 - t) ** 3));
        if (t < 1) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    });
    function finish() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      setValue(target);
    }
    media.addEventListener("change", finish);
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      media.removeEventListener("change", finish);
    };
  }, [target]);
  return (
    <>
      <span className="rx-sr">{target.toFixed(3)}</span>
      <span aria-hidden="true" ref={ref}>
        {value.toFixed(3)}
      </span>{" "}
      <small>QWK</small>
    </>
  );
}
export default function ResearchCards() {
  return (
    <section className="section container" id="research">
      <span className="eyebrow">Research</span>
      <h2>Evaluated on public benchmarks</h2>
      <p className="section-lead">
        Our manuscript reports these results for the research system on public
        datasets. These results are not clinical validation. This demo currently
        runs an earlier grading model.
      </p>
      <div className="rx-results">
        {results.map(([name, value, note]) => (
          <article key={name}>
            <strong>{name}</strong>
            <h3>{value ? <CountUp target={value} /> : "ProtoAdapt"}</h3>
            {note}
          </article>
        ))}
      </div>
      <p>
        Quadratic weighted kappa (QWK) measures agreement with expert grades. A
        score of 1 means perfect agreement.
      </p>
    </section>
  );
}
