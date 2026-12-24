import { useEffect, useState } from "react";
import { Routes, Route, Navigate, Link, useNavigate, useLocation } from "react-router-dom";
import { Eye } from "lucide-react";
import { api } from "./api.js";
import Landing from "./landing/Landing.jsx";
import Login from "./pages/Login.jsx";
import Cases from "./pages/Cases.jsx";
import NewCase from "./pages/NewCase.jsx";
import CaseDetail from "./pages/CaseDetail.jsx";
import ChatbotPopup from "./ChatbotPopup.jsx";
import LangSwitch from "./i18n/LangSwitch.jsx";
import { t, useLang } from "./i18n/index.js";
import { LEAVE_MESSAGE } from "./useLeaveGuard.js";

export default function App() {
    useLang(); // a language change renders the whole app again
    const [me, setMe] = useState(undefined); // undefined = still checking
    const [newCaseDirty, setNewCaseDirty] = useState(false);
    const [caseDirty, setCaseDirty] = useState(false);
    const navigate = useNavigate();
    const location = useLocation();

    useEffect(() => {
        api.me().then(setMe).catch(() => setMe(null));
    }, []);

    // A session can end somewhere else: signed out in another tab, or simply
    // expired. Without this the header keeps showing a name with no session
    // behind it, and the next click fails with an error instead of taking the
    // doctor to the sign-in screen.
    useEffect(() => {
        const ended = () => setMe((current) => (current ? null : current));
        const onStorage = (e) => { if (e.key === "retinax:signed-out") ended(); };
        const onVisible = () => {
            if (document.visibilityState !== "visible") return;
            api.me().then(setMe).catch(ended);
        };
        window.addEventListener("retinax:session-ended", ended);
        window.addEventListener("storage", onStorage);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.removeEventListener("retinax:session-ended", ended);
            window.removeEventListener("storage", onStorage);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, []);

    // The landing page is public and renders immediately. Waiting on the session
    // check would show a spinner to a visitor who is not signing in at all.
    // If the session check later confirms they are already signed in (e.g. they
    // logged in from another tab), bounce them straight to their worklist.
    // /guide is the landing page with the guide open on top of it.
    const guideOpen = /^\/guide\/?$/.test(location.pathname);
    if (location.pathname === "/" || guideOpen) {
        return (
            <>
                <Landing me={me} onSignOut={setMe} guideOpen={guideOpen} />
                {me && <ChatbotPopup />}
            </>
        );
    }

    if (me === undefined) {
        return (
            <div className="stack" style={{ height: "100vh", alignItems: "center", justifyContent: "center", gap: 14 }}>
                <div className="row" style={{ gap: 12 }}>
                    <span className="logo-mark logo-mark-lg" aria-hidden="true">
                        <Eye size={26} />
                    </span>
                    <span className="logo-text logo-text-lg">
                             RetinaX<span className="logo-dot">.</span>ai
                    </span>
                </div>
                <div className="muted">{t("Preparing your worklist…")}</div>
            </div>
        );
    }

    if (!me) {
        // Token links must render Login directly so their query string survives.
        if (location.pathname === "/login" || location.pathname === "/reset" || location.pathname === "/verify" || location.pathname === "/login/verify") {
            return <Login onSignedIn={setMe} />;
        }
        // Anything else behind the login goes to the sign-in screen — not a blank
        // page, and not silently back to the landing. Where they were going is
        // carried along, so a session that expired mid-work resumes there.
        return (
            <Navigate to="/login" replace
                      state={{ next: location.pathname + location.search }} />
        );
    }

    // Signed in but pointed at /login: send them to the worklist.
    // Someone who pressed Upload on the landing page wanted the upload form,
    // not the worklist. Hero puts that destination in the navigation state.
    if (location.pathname === "/login") {
        return <Navigate to={location.state?.next || "/cases"} replace />;
    }

    async function signOut() {
        if (caseDirty && !window.confirm(t("You have unsaved changes. Signing out will discard them. Continue?"))) return;
        await api.logout();
        setMe(null);
        navigate("/");
    }

    function goToLanding(e) {
        if (!newCaseDirty && !caseDirty) return;
        e.preventDefault();
        if (window.confirm(t(LEAVE_MESSAGE))) {
            navigate("/");
        }
    }

    return (
        <>
            <header className="header">
                <Link to="/" className="brand" aria-label={t("RetinaX.ai home")} onClick={goToLanding}>
                    <span className="logo-mark" aria-hidden="true">
                            <Eye size={20} />
                    </span>
                    <span className="logo-text">
                            RetinaX<span className="logo-dot">.</span>ai
                    </span>
                </Link>
                <div className="row" style={{ gap: 16 }}>
                    <Link className="guide-link" to="/guide" state={{ inside: true }} onClick={e=>{
                        if ((newCaseDirty || caseDirty) && !window.confirm(t(LEAVE_MESSAGE))) e.preventDefault();
                    }}>{t("Guide")}</Link>
                    <LangSwitch />
                    <span style={{ fontSize: 13.5 }}>{me.fullName}</span>
                    <button className="btn btn-ghost" style={{ height: 36, padding: "0 12px", fontSize: 13 }} onClick={signOut}>
                        {t("Sign out")}
                    </button>
                </div>
            </header>
            <Routes>
                <Route path="/cases" element={<Cases />} />
                <Route path="/cases/new" element={<NewCase onDirtyChange={setNewCaseDirty} />} />
                <Route path="/cases/:id" element={<CaseDetail onDirtyChange={setCaseDirty} />} />
                <Route path="*" element={<Navigate to="/cases" replace />} />
            </Routes>
            <ChatbotPopup />
        </>
    );
}
