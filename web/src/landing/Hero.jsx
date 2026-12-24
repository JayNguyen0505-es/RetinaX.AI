import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown } from "lucide-react";
import { readSample, useSamples } from "../guide/samples.jsx";
import { goToSection } from "./Navbar.jsx";
import { t } from "../i18n/index.js";

// hero-retina.webp is the centred square of this sample, exported again from
// the full-size original, so the sample's marks line up with it.
const SAMPLE_ID = "s4";

export default function Hero() {
  const data = useSamples();
  const sample = data?.samples.find((s) => s.id === SAMPLE_ID);

  return (
    <section className="hero-dark">
      <div className="hero-copy">
        <h1 className="h1">
          {t("AI tool assisting doctors in screening diabetic retinopathy")}
        </h1>

        <p className="hero-sub">
          {t("See what the model finds in a fundus photograph, how it is graded and what you still need to check yourself.")}
        </p>

        <div className="hero-actions">
          <Link to="/guide" state={{ inside: true }} className="btn btn-retina btn-lg">
            {t("Open the guide")} <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>

        <p className="disclaimer">
          {t("Research prototype. Clinical decision support only.")}
        </p>
      </div>

      <figure className="hero-figure">
        <div className="hero-eye">
          <img src="/assets/hero-retina.webp" width="1400" height="1400"
               alt={t("Fundus photograph with signs of diabetic retinopathy")} />
          {sample && <Scan sample={sample} />}
        </div>
      </figure>

      <button type="button" className="hero-next" onClick={() => goToSection("features")}
              aria-label={t("Go to Features")}>
        <ChevronDown size={22} />
      </button>
    </section>
  );
}

// One pass of light uncovers the marks the detector really returned for this
// photograph, then the names and the suggested grade follow.
function Scan({ sample }) {
  const { width, height, grade } = sample;
  const { marks } = readSample(sample);
  return (
    <>
      <div className="hero-scan" aria-hidden="true" />
      <svg className="hero-marks" aria-hidden="true"
           viewBox={`${(width - height) / 2} 0 ${height} ${height}`}>
        {marks.map((m) => (
          <polygon key={m.id} points={m.polygon.join(" ")} className={`hero-mark-${m.key}`} />
        ))}
      </svg>
      <span className="hero-label hero-label-ex">{t("Hard exudates")}</span>
      <span className="hero-label hero-label-he">{t("Haemorrhages")}</span>
      <span className="hero-grade">
        {t("Suggested grade")} <b>{grade}</b>
      </span>
    </>
  );
}
