import { useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Eye, Menu, X } from "lucide-react";
import { api } from "../api.js";

const sections = [
  ["how-it-works", "How it works"],
  ["features", "Features"],
  ["research", "Research"],
];

export default function Navbar({ me, onSignOut }) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("");
  const toggle = useRef(null);
  useLayoutEffect(() => {
    setOpen(false);
    if (location.pathname !== "/") return;
    const elements = sections.map(([id]) => document.getElementById(id));
    function track() {
      setActive(
        elements.find((el) => {
          const r = el.getBoundingClientRect();
          return r.top <= 120 && r.bottom > 120;
        })?.id,
      );
    }
    const target = document.getElementById(location.hash.slice(1));
    if (target)
      target.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    else window.scrollTo(0, 0);
    track();
    window.addEventListener("scroll", track);
    return () => window.removeEventListener("scroll", track);
  }, [location]);
  async function signOut() {
    await api.logout();
    onSignOut(null);
    setOpen(false);
  }
  return (
    <header
      className="rx-nav"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setOpen(false);
          toggle.current.focus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className="container">
        <Link className="rx-brand" to="/" aria-label="RetinaX.ai home">
          <Eye />
          RetinaX.ai
        </Link>
        <button
          ref={toggle}
          className="rx-menu"
          aria-label="Menu"
          aria-controls="public-links"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav
          id="public-links"
          aria-label="Main navigation"
          className={open ? "is-open" : ""}
        >
          {sections.map(([id, label]) => (
            <Link
              key={id}
              to={"/#" + id}
              aria-current={active === id ? "location" : undefined}
            >
              {label}
            </Link>
          ))}
          <Link
            to="/guide"
            aria-current={
              location.pathname.startsWith("/guide") ? "page" : undefined
            }
          >
            Guide
          </Link>
          {me && (
            <button className="rx-signout-menu" onClick={signOut}>
              Sign out
            </button>
          )}
        </nav>
        <div className="rx-session">
          {me && (
            <button className="rx-signout" onClick={signOut}>
              Sign out
            </button>
          )}
          <Link className="rx-account" to={me ? "/cases" : "/login"}>
            {me ? "My cases" : "Sign in"}
          </Link>
        </div>
      </div>
    </header>
  );
}
