import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye } from "lucide-react";
import { api } from "../api.js";

export const LINKS = [
  { id: "features", label: "Features" },
  { id: "how-it-works", label: "How It Works" },
  { id: "research", label: "Research" },
];

export function goToSection(id) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: still ? "instant" : "smooth" });
}

export default function Navbar({ me, onSignOut }) {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState("");

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
      const middle = window.innerHeight / 2;
      const current = LINKS.find(({ id }) => {
        const rect = document.getElementById(id)?.getBoundingClientRect();
        return rect && rect.top <= middle && rect.bottom >= middle;
      });
      setActive(current?.id ?? "");
    };
    window.addEventListener("scroll", onScroll);
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function signOut() {
    await api.logout();
    onSignOut(null);
  }

  return (
    <header className={`navbar ${scrolled ? "navbar-scrolled" : "navbar-transparent"}`}>
      <div className="container navbar-inner">
        <Link to="/" className="brand" aria-label="RetinaX.ai home">
          <span className="brand-mark" aria-hidden="true">
            <Eye size={20} />
          </span>
          <span className="brand-text">
            RetinaX<span className="brand-dot">.</span>ai
          </span>
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          {LINKS.map((link) => (
            <button
              key={link.id}
              type="button"
              className={`nav-link ${active === link.id ? "nav-link-active" : ""}`}
              onClick={() => goToSection(link.id)}
            >
              {link.label}
            </button>
          ))}
          <Link to="/guide" state={{ inside: true }} className="nav-link">
            Guide
          </Link>
          {me ? (
            <>
              <Link to="/cases" className="btn btn-primary btn-sm nav-cta">
                My cases
              </Link>
              <button type="button" className="btn btn-primary btn-sm nav-cta" onClick={signOut}>
                Sign out
              </button>
            </>
          ) : (
            <Link to="/login" className="btn btn-primary btn-sm nav-cta">
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
