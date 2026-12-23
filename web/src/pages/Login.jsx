import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../api.js";

// One screen, several states. The reset state is entered by a link in the email
// (/reset?token=...), so it is read from the URL rather than clicked to.
const tokenFromUrl = () => new URLSearchParams(window.location.search).get("token");

export default function Login({ onSignedIn }) {
  const location = useLocation();

  const [view, setView] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const path = window.location.pathname;
    if (path === "/login/verify") return "loginVerify";
    // The address-confirmation link from signup. Without this line it fell to
    // the test below - which asks only whether there is a token at all - and
    // the doctor was shown "choose a new password": a different token, a
    // different table, and a form that could not have worked.
    if (path === "/verify") return "emailVerify";
    return params.get("token") ? "reset" : "login";
  });
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState(null);
  // Set when the server refuses the sign-in because the address was never
  // confirmed. It is the only failure here the doctor can act on themselves.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [note, setNote] = useState(() =>
    location.state?.reason === "upload"
      ? "You need to log in first before using our product. If you haven't had an account yet, please sign up."
      : null
  );
  const [busy, setBusy] = useState(false);

  const DEMO = { email: "quang@retinax.ai", password: "retinax123" };

  function go(next) {
    setEmail("");
    setPassword("");
    setView(next);
    setError(null);
    setNote(null);
    setUnconfirmed(false);
  }

  async function run(fn) {
    setBusy(true);
    setError(null);
    setUnconfirmed(false);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
      if (err.code === "EMAIL_NOT_VERIFIED") setUnconfirmed(true);
    } finally {
      setBusy(false);
    }
  }

  const resend = () =>
    run(async () => {
      const out = await api.resendVerification(email);
      setNote(out?.delivery === "email"
        ? "A new confirmation link is on its way. It expires in 24 hours."
        : "This build has no email provider configured, so no link was sent. Ask the server owner for it.");
    });

  const submitLogin = (e) => {
    e.preventDefault();
    run(async () => {
      const out = await api.login(email, password, keep);
      if (out?.verificationRequired) {
        setNote(out.delivery === "email"
          ? "We sent a sign-in approval link to your email. Open it on this browser to continue."
          : "Email is not configured, so the sign-in approval link was not sent. Ask the server owner for the link.");
        return;
      }
      onSignedIn(out);
    });
  };

  const submitForgot = (e) => {
    e.preventDefault();
    run(async () => {
      const out = await api.forgotPassword(email);
      setNote(
        out?.delivery === "email"
          ? "If that address has an account, a reset link is on its way. It expires in 30 minutes."
          : "This build has no email provider configured, so no link was sent. " +
            "The reset link is written to the server log — ask whoever runs this instance for it."
      );
    });
  };

  const submitSignup = (e) => {
    e.preventDefault();
    run(async () => {
      const out = await api.signup(fullName, email, password);
      setEmail(email);
      // Confirmation comes FIRST. Signing in before the address is confirmed is
      // refused with 403, so telling them to sign in here sent them to a door
      // that was locked, and they read the email only after being turned away.
      setNote(
        out?.verificationRequired
          ? `Account created. We sent a confirmation link to ${email} — open it, then sign in here.`
          : "Your account is ready. Sign in to continue."
      );
      setView("login");
    });
  };

  const submitLoginVerify = () => run(async () => {
    const out = await api.verifyLogin(new URLSearchParams(window.location.search).get("token"));
    window.history.replaceState({}, "", "/login");
    onSignedIn(out);
  });

  // A button, not an automatic request on load: link scanners and mail
  // previewers fetch every URL in a message, and confirmation should be the
  // doctor's act, not their mail provider's.
  const submitEmailVerify = () => run(async () => {
    await api.verifyEmail(tokenFromUrl());
    window.history.replaceState({}, "", "/login");
    go("login");
    setNote("Your address is confirmed and this browser is trusted for 30 days. Sign in to continue.");
  });

  const submitReset = (e) => {
    e.preventDefault();
    run(async () => {
      await api.resetPassword(tokenFromUrl(), password);
      window.history.replaceState({}, "", "/");
      setPassword("");
      go("login");
      setNote("Password changed. Sign in with the new one.");
    });
  };

  return (
    <div className="stack" style={{ minHeight: "100vh", alignItems: "center", justifyContent: "center", padding: 22 }}>
      <div className="stack" style={{ width: "100%", maxWidth: 400, gap: 20 }}>
        <Link to="/" className="linkish" style={{ alignSelf: "flex-start", fontSize: 13 }}>
          ← Back to RetinaX.ai
        </Link>

        <div className="stack" style={{ gap: 4 }}>
          <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.5px" }}>
            RetinaX<span style={{ color: "var(--accent)" }}>.ai</span>
          </div>
          <div className="muted" style={{ fontSize: 13.5 }}>Diabetic retinopathy screening</div>
        </div>

        {(view === "login" || view === "signup") && (
          <div className="card stack" style={{ padding: 0, gap: 0, overflow: "hidden" }}>
            <div className="seg" style={{ border: "none", borderRadius: 0,
                                          borderBottom: "1px solid var(--line)" }}>
              <button type="button" style={{ flex: 1, height: 46 }}
                      aria-pressed={view === "login"} onClick={() => go("login")}>Log in</button>
              <button type="button" style={{ flex: 1, height: 46 }}
                      aria-pressed={view === "signup"} onClick={() => go("signup")}>Sign up</button>
            </div>

        {view === "signup" && (
          <form className="stack" style={{ padding: 24, gap: 16 }} onSubmit={submitSignup}>
            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="name">Full name</label>
              <input id="name" className="input" value={fullName} placeholder="Dr. Nguyen Van A"
                     onChange={(e) => setFullName(e.target.value)} autoComplete="name" required />
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="su-email">Email</label>
              <input id="su-email" className="input" type="email" value={email}
                     onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="su-password">Password</label>
              <input id="su-password" className="input" type="password" value={password}
                     onChange={(e) => setPassword(e.target.value)}
                     autoComplete="new-password" required />
              <div className="muted" style={{ fontSize: 12 }}>At least 8 characters.</div>
            </div>

            {error && <div className="err">{error}</div>}

            <button className="btn" type="submit" disabled={busy}>
              {busy ? "Creating your account…" : "Create account"}
            </button>
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              Your worklist starts empty. Upload a fundus photograph and the
              model grades it — you only ever see cases you uploaded yourself.
            </div>
          </form>
        )}

        {view === "login" && (
          <form className="stack" style={{ padding: 24, gap: 16 }} onSubmit={submitLogin}>
            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" className="input" type="email" value={email}
                     onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
            </div>

            <div className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
                <label className="label" htmlFor="password">Password</label>
                <button type="button" className="linkish" onClick={() => go("forgot")}>Forgot password?</button>
              </div>
              <input id="password" className="input" type="password" value={password}
                     onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>

            <label className="row" style={{ gap: 9, fontSize: 13.5, cursor: "pointer" }}>
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              Trust this browser for 30 days
            </label>

            {error && <div className="err">{error}</div>}
            {unconfirmed && (
              <button type="button" className="linkish" disabled={busy} onClick={resend}>
                Send the confirmation email again
              </button>
            )}
            {note && <div className="note">{note}</div>}

            <button className="btn" type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Log in"}
            </button>

            <button type="button" className="linkish" style={{ alignSelf: "center", fontSize: 12.5 }}
                    onClick={() => { setEmail(DEMO.email); setPassword(DEMO.password); setError(null); }}>
              Use the demo account
            </button>
          </form>
        )}
          </div>
        )}

        {view === "forgot" && (
          <form className="card stack" style={{ padding: 24, gap: 16 }} onSubmit={submitForgot}>
            <div className="stack" style={{ gap: 5 }}>
              <div style={{ fontSize: 16, fontWeight: 600 }}>Reset your password</div>
              <div className="muted" style={{ fontSize: 13 }}>
                We will email you a link that works once and expires in 30 minutes.
              </div>
            </div>

            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="forgot-email">Email</label>
              <input id="forgot-email" className="input" type="email" value={email}
                     onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
            </div>

            {error && <div className="err">{error}</div>}
            {note && <div className="note">{note}</div>}

            <div className="row" style={{ gap: 10 }}>
              <button className="btn" type="submit" disabled={busy} style={{ flex: 1 }}>
                {busy ? "Sending…" : "Send reset link"}
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => go("login")}>Back</button>
            </div>
          </form>
        )}

        {view === "loginVerify" && (
          <div className="card stack" style={{ padding: 24, gap: 16 }}>
            <div className="stack" style={{ gap: 5 }}>
              <div style={{ fontSize: 16, fontWeight: 600 }}>Approve this sign-in</div>
              {/* Opened from the emailed link, often in a different browser, so
                  this screen cannot know whether the box was ticked - that choice
                  lives on the verification row, server-side. It used to promise
                  thirty days regardless, which was wrong every time the box was
                  left clear. The heading and the button already say what to do,
                  so this line only has to say why the email arrived. */}
              <div className="muted" style={{ fontSize: 13 }}>
                A sign-in was requested from a browser we do not recognise.
              </div>
            </div>
            {error && <div className="err">{error}</div>}
            <button className="btn" type="button" disabled={busy} onClick={submitLoginVerify}>
              {busy ? "Approving…" : "Approve sign-in"}
            </button>
          </div>
        )}

        {view === "emailVerify" && (
          <div className="card stack" style={{ padding: 24, gap: 16 }}>
            <div className="stack" style={{ gap: 5 }}>
              <div style={{ fontSize: 16, fontWeight: 600 }}>Confirm your address</div>
              <div className="muted" style={{ fontSize: 13 }}>
                The last step of signing up. This browser is trusted at the same time,
                so there is no second email to wait for. Your password does not change.
              </div>
            </div>
            {error && <div className="err">{error}</div>}
            <button className="btn" type="button" disabled={busy} onClick={submitEmailVerify}>
              {busy ? "Confirming…" : "Confirm my address"}
            </button>
          </div>
        )}

        {view === "reset" && (
          <form className="card stack" style={{ padding: 24, gap: 16 }} onSubmit={submitReset}>
            <div className="stack" style={{ gap: 5 }}>
              <div style={{ fontSize: 16, fontWeight: 600 }}>Choose a new password</div>
              <div className="muted" style={{ fontSize: 13 }}>At least 8 characters.</div>
            </div>

            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="new-password">New password</label>
              <input id="new-password" className="input" type="password" value={password}
                     onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </div>

            {error && <div className="err">{error}</div>}

            <button className="btn" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Set new password"}
            </button>
          </form>
        )}

        <div className="disclaimer">
          <span aria-hidden="true">⚠</span>
          <div><strong>Decision support only.</strong> The AI can be wrong. Every grade must be
          confirmed by a clinician before it is used.</div>
        </div>
      </div>
    </div>
  );
}