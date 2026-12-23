import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
export default function FinalCTA() {
  return (
    <section className="container rx-cta">
      <h2>Review a sample case</h2>
      <Link className="rx-primary" to="/guide#reading">
        Open the guide <ArrowRight size={18} />
      </Link>
    </section>
  );
}
