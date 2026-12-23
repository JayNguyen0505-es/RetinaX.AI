import Features from "./Features.jsx";
import FinalCTA from "./FinalCTA.jsx";
import "./landing.css";
import Navbar from "./Navbar.jsx";
import Footer from "./Footer.jsx";
import Hero from "./Hero.jsx";
import PartnerLogos from "./PartnerLogos.jsx";
import HowItWorks from "./HowItWorks.jsx";
import ResearchCards from "./ResearchCards.jsx";

/**
 * The public welcome page. Everything inside .rx-landing is styled by
 * landing.css, which is scoped to that class so the demo's palette cannot
 * reach the themed application behind the login.
 */
export default function Landing({ me, onSignOut }) {
  return (
    <div className="rx-landing">
      <Navbar me={me} onSignOut={onSignOut} />
      <main>
        <Hero me={me} />
        <HowItWorks />
        <Features />
        <ResearchCards />
        <PartnerLogos />
        <FinalCTA />
      </main>
      <Footer />
    </div>
  );
}
