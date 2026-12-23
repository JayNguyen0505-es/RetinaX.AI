import { Link } from "react-router-dom";
import { ArrowRight, ScanEye, Sparkles } from "lucide-react";
import SafeImage from "./SafeImage.jsx";

export default function Hero() {
    return (
        <section className="hero-dark">
            <div className="container hero-grid">
                <div className="hero-stack">
                    <div className="hero-img-card hero-img-main">
                        <SafeImage src="/assets/hero-fundus.jpg" alt="Retinal image" label="hero-fundus.jpg" />
                    </div>

                    <div className="hero-img-card hero-img-overlay">
                        <SafeImage src="/assets/hero-overlay.png" alt="Lesion-aware explanation overlay" label="hero-overlay.png" />
                    </div>

                    <span className="float-badge badge-a"><Sparkles size={14} /> Explainable AI</span>
                    <span className="float-badge badge-b"><ScanEye size={14} /> Lesion-aware</span>
                </div>

                <div className="hero-copy">
                    <h1 className="h1">
                        AI tool assisting doctors in screening diabetic retinopathy
                    </h1>

                    <p className="hero-sub">
                        See what the model finds in a fundus photograph, how it is graded and
                        what you still need to check yourself.
                    </p>

                    <div className="hero-actions">
                        <Link to="/guide" state={{ inside: true }} className="btn btn-retina btn-lg">
                            Open the guide <ArrowRight size={17} />
                        </Link>
                    </div>

                    <p className="disclaimer">
                        Research prototype — clinical decision support only.
                    </p>
                </div>
            </div>
        </section>
    );
}
