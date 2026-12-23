import { Link } from "react-router-dom";

export default function FinalCTA({ me }) {
  return (
    <section className="section">
      <div className="container">
        <div className="cta">
          <h2 className="h2 cta-title">
            Bring explainable AI into retinal screening.
          </h2>
          <p>
            Try the sample cases in the guide, or sign in to review your own.
          </p>
          <div className="cta-actions">
            <Link to={me ? "/cases" : "/login"} className="btn btn-accent btn-lg">
              {me ? "My cases" : "Sign in"}
            </Link>
            <Link to="/guide" state={{ inside: true }} className="btn btn-ghost btn-lg">
              Open the guide
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
