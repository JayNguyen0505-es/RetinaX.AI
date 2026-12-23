import "./landing.css";
import Navbar from "./Navbar.jsx";
import Footer from "./Footer.jsx";
import Hero from "./Hero.jsx";
import Features from "./Features.jsx";
import PartnerLogos from "./PartnerLogos.jsx";
import HowItWorks from "./HowItWorks.jsx";
import ResearchCards from "./ResearchCards.jsx";
import FinalCTA from "./FinalCTA.jsx";
import GuideModal from "../guide/GuideModal.jsx";

/**
 * The public welcome page. Everything inside .rx-landing is styled by
 * landing.css, which is scoped to that class so the demo's palette cannot
 * reach the themed application behind the login.
 *
 * /guide is this same page with the guide open on top of it.
 */
export default function Landing({ me, onSignOut, guideOpen }) {
  return (
    <div className="rx-landing">
      <Navbar me={me} onSignOut={onSignOut} />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <ResearchCards />
        <PartnerLogos />
        <FinalCTA me={me} />
      </main>
      <Footer />
      {guideOpen && <GuideModal />}
    </div>
  );
}
