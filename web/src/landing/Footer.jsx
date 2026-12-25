import { Link } from "react-router-dom";
import { Eye } from "lucide-react";
import { LINKS, goToSection } from "./Navbar.jsx";
import { t } from "../i18n/index.js";

export default function Footer({ me }) {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <Link to="/" className="brand" aria-label={t("RetinaX.ai home")}>
            <span className="brand-mark" aria-hidden="true">
              <Eye size={22} />
            </span>
            <span className="brand-text">
              RetinaX<span className="brand-dot">.</span>ai
            </span>
          </Link>
          <p className="footer-note">
            {t("Research prototype for explainable diabetic-retinopathy grading. Clinical decision support only: not a medical device and not intended for autonomous diagnosis.")}
          </p>
        </div>

        <nav className="footer-col" aria-label={t("Footer navigation")}>
          <h4>{t("Explore")}</h4>
          <Link to="/guide" state={{ inside: true }}>{t("Open the guide")}</Link>
          <Link to={me ? "/cases" : "/login"}>{me ? t("My cases") : t("Sign in")}</Link>
          {LINKS.map((link) => (
            <button key={link.id} type="button" onClick={() => goToSection(link.id)}>
              {t(link.label)}
            </button>
          ))}
        </nav>

        <div className="footer-col">
          <h4>{t("Status")}</h4>
          <span>{t("Research prototype")}</span>
          <span>{t("Decision support only")}</span>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>© 2026 RetinaX.ai</span>
        <span>{t("Clinical decision support only.")}</span>
      </div>
    </footer>
  );
}