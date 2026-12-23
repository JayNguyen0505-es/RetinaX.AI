import { ClipboardCheck, Eye, Upload } from "lucide-react";

const STEPS = [
  {
    n: "01",
    title: "Upload",
    icon: <Upload size={38} strokeWidth={1.75} />,
    text: "Record the patient code and eye, and upload a fundus photograph.",
  },
  {
    n: "02",
    title: "Analyse",
    icon: <Eye size={38} strokeWidth={1.75} />,
    text: "One model estimates the ICDR grade. A separate detector marks possible lesions.",
  },
  {
    n: "03",
    title: "Review",
    icon: <ClipboardCheck size={38} strokeWidth={1.75} />,
    text: "Check the marks and record your assessment. The original AI grade stays on file.",
  },
];

export default function HowItWorks() {
  return (
    <section className="section" id="how-it-works">
      <div className="container">
        <span className="eyebrow">Workflow</span>
        <h2 className="h2">How it works</h2>
        <p className="section-lead">
          Follow one eye from photograph to review.
        </p>

        <div className="flow">
          <svg
            className="flow-curve"
            viewBox="0 0 1000 190"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M 212 78 C 285 145, 370 145, 448 78"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeDasharray="9 9"
              strokeLinecap="round"
              opacity="0.55"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d="M 552 78 C 625 18, 710 18, 788 60"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeDasharray="9 9"
              strokeLinecap="round"
              opacity="0.55"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {STEPS.map((step, i) => (
            <div className={`flow-step flow-step-${i + 1}`} key={step.n}>
              <div className="flow-ring">
                <span className="flow-num">{step.n}</span>
                {step.icon}
              </div>
              <h3 className="flow-title">{step.title}</h3>
              <p className="flow-text">{step.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
