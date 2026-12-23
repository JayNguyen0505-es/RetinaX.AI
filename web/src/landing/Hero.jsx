import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
export default function Hero({ me }) {
  return (
    <section className="rx-hero">
      <div className="container">
        <div>
          <span className="eyebrow">Ophthalmology · Research prototype</span>
          <h1>AI-assisted grading of diabetic retinopathy</h1>
          <p>
            Review a suggested grade and inspect possible lesions on the fundus
            photograph. RetinaX.ai supports the ophthalmologist’s judgement
            without replacing it.
          </p>
          <div className="rx-actions">
            <Link className="rx-primary" to="/guide">
              Open the guide <ArrowRight size={18} />
            </Link>
            <Link to={me ? "/cases" : "/login"}>
              {me ? "My cases" : "Sign in"}
            </Link>
          </div>
        </div>
        <div className="rx-images">
          <img
            src="/assets/hero-fundus.jpg"
            alt="Greyscale retinal photograph"
          />
          <img
            src="/assets/hero-overlay.png"
            alt="Retinal image with an overlay"
          />
        </div>
      </div>
    </section>
  );
}
