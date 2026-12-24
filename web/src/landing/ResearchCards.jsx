import { useEffect, useRef, useState } from "react";

const STATS = [
  { label: "Messidor-2 QWK", value: 0.872,
    note: "1,744 photographs, no Messidor-2 labels used in training" },
  { label: "MAPLES-DR QWK", value: 0.818,
    note: "198 photographs, adapted with 80 local labels" },
  { label: "MESSIDOR QWK", value: 0.903,
    note: "963 photographs, adapted with 80 local labels" },
  { label: "Proposed method", text: "ProtoAdapt",
    note: "Lesion-aware few-shot adapter, with the MS-Lesion detector" },
];

function CountUp({ target, start }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(target);
      return;
    }
    if (!start) {
      setDisplay(0);
      return;
    }
    const begin = performance.now();
    let frame = 0;
    const tick = (now) => {
      const progress = Math.min(Math.max((now - begin) / 1600, 0), 1);
      setDisplay(target * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [start, target]);
  return (
    <>
      <span aria-hidden="true">{display.toFixed(3)}</span>
      <span className="sr-only">{target.toFixed(3)}</span>
    </>
  );
}

export default function ResearchCards() {
  const [visible, setVisible] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    // Count again on every visit: start once a third of the row is in view,
    // and go back to zero only when all of it has left the screen.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) setVisible(false);
        else if (entry.intersectionRatio >= 0.35) setVisible(true);
      },
      { threshold: [0, 0.35] },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="section section-alt" id="research">
      <div className="container">
        <span className="eyebrow">Research</span>
        <h2 className="h2">Evaluated on Public Benchmarks</h2>
        <p className="section-lead">
          Results of the research system in our manuscript, on public datasets.
          They are not clinical validation, and this demo currently runs an
          earlier grading model. QWK measures agreement with expert grades; 1 is
          perfect.
        </p>

        <div className="stat-row" ref={ref}>
          {STATS.map((stat) => (
            <div className="card stat-card" key={stat.label}>
              <span className="stat-label">{stat.label}</span>
              <strong className="stat-value">
                {stat.text ?? <CountUp target={stat.value} start={visible} />}
              </strong>
              <span className="stat-note">{stat.note}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
