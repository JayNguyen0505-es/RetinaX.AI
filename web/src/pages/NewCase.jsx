import { Upload } from "lucide-react";
import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "../api.js";
import useLeaveGuard, { LEAVE_MESSAGE } from "../useLeaveGuard.js";
import { t, tm } from "../i18n/index.js";
import { ModelStatusPanel, startModel } from "../ModelStatus.jsx";

const EYES = [
  { key: "OD", label: "Right eye", sub: "OD" },
  { key: "OS", label: "Left eye", sub: "OS" },
];

/**
 * A patient is screened once; each eye is graded separately.
 *
 * So the details are typed once and each photograph becomes its own case —
 * which keeps the grade an eye-level fact, as it is clinically, without making
 * the doctor fill this form twice for one patient. Uploading one eye is still
 * fine; the other slot is simply left empty.
 */
export default function NewCase({ onDirtyChange }) {
  const [form, setForm] = useState({ patientCode: "", birthYear: "", patientSex: "F" });
  const [images, setImages] = useState({ OD: null, OS: null });
  const [previews, setPreviews] = useState({ OD: null, OS: null });
  const [progress, setProgress] = useState({});     // eye -> "grading" | "done" | error text
  const [saved, setSaved] = useState({});           // eye -> the case the server created
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  // Có dữ liệu chưa lưu nếu đã gõ patient code / birth year, hoặc đã chọn ảnh cho ít nhất 1 mắt.
  const typed = Boolean(
    form.patientCode.trim() || form.birthYear.trim() || images.OD || images.OS
  );
  // A graded eye is on the server, not unsaved work. What is still unsaved is a
  // chosen photograph the server has not taken.
  const dirty = typed && (
    !(saved.OD || saved.OS) ||
    Boolean((images.OD && !saved.OD) || (images.OS && !saved.OS))
  );

  // Đóng tab / reload / gõ URL khác / bấm Back — đều hỏi xác nhận.
  useLeaveGuard(dirty);

  // Opening this page means a photograph is coming. Ask for the model now so it
  // loads while the patient details are typed; the server refuses if the shared
  // machine is short of memory, and the model panel shows the outcome.
  useEffect(() => {
    startModel();
  }, []);
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const chosen = EYES.filter((e) => images[e.key]);
  const savedCases = EYES.map((e) => saved[e.key]).filter(Boolean);
  // Once an eye is graded the patient details belong to a saved case; editing
  // them here would describe that case wrongly.
  const locked = savedCases.length > 0;
  const rejected = EYES.filter((e) => images[e.key] && !saved[e.key]);

  function pick(eye) {
    return (e) => {
      const f = e.target.files?.[0];
      if (!f || busy || saved[eye]) return;
      if (!["image/jpeg","image/png"].includes(f.type) || f.size > 12*1024*1024) {
        setError("Choose a JPEG or PNG photograph up to 12 MB.");
        return;
      }
      setError(null);
      if (previews[eye]) URL.revokeObjectURL(previews[eye]);
      const preview = URL.createObjectURL(f);
      setImages((p) => ({ ...p, [eye]: f }));
      setPreviews((p) => ({ ...p, [eye]: preview }));
      setProgress((p) => ({ ...p, [eye]: undefined }));
    };
  }

  function clear(eye) {
    if (saved[eye]) return;
    if (previews[eye]) URL.revokeObjectURL(previews[eye]);
    setImages((p) => ({ ...p, [eye]: null }));
    setPreviews((p) => ({ ...p, [eye]: null }));
    setProgress((p) => ({ ...p, [eye]: undefined }));
  }

  function openResults(list) {
    if (list.length === 1) return navigate(`/cases/${list[0].id}`);
    navigate(`/cases/${list[0].id}`, {
      state: { resultQueue: list.map((c) => c.id), resultStep: 0 },
    });
  }

  async function submit(e) {
    e.preventDefault();
    if (chosen.length === 0) return setError("Add a photograph for at least one eye");
    setBusy(true);
    setError(null);

    // Eyes already graded are not sent again: re-posting one would be a second
    // case for the same eye, which the server refuses anyway.
    const next = { ...saved };
    for (const { key } of chosen) {
      if (next[key]) continue;
      setProgress((p) => ({ ...p, [key]: "grading" }));
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append("eyePosition", key);
      fd.append("image", images[key]);
      try {
        next[key] = await api.createCase(fd);
        setProgress((p) => ({ ...p, [key]: "done" }));
      } catch (err) {
        // One eye failing must not discard the other. Report it against the eye
        // it belongs to and carry on.
        setProgress((p) => ({ ...p, [key]: err.message }));
      }
    }
    setSaved(next);
    setBusy(false);

    const done = EYES.map((e) => next[e.key]).filter(Boolean);
    if (done.length === 0) {
      setError("Nothing was saved. Read the message under each eye, or check the grading service is running.");
      return;
    }
    // A photograph the model would not accept is never graded, so the doctor
    // stays here with the other eye already safe and can put a different
    // photograph in the slot that was refused.
    if (done.length < chosen.length) {
      setError("One eye was not accepted. Replace that photograph and press upload again, or continue with what is saved.");
      return;
    }
    openResults(done);
  }

  function goToCases(e) {
    if (!dirty) return;
    e.preventDefault();
    if (window.confirm(t(LEAVE_MESSAGE))) {
      navigate("/cases");
    }
  }

  return (
    <div className="page stack new-case" style={{ gap: 18, maxWidth: 1040 }}>
      <div className="stack" style={{ gap: 6 }}>
        <Link to="/cases" className="muted" style={{ fontSize: 16, color: "var(--accent)", fontWeight: 600 }} onClick={goToCases}>← {t("My cases")}</Link>
        <h1 style={{ fontSize: 32, fontWeight: 600, margin: 0 }}>{t("New case")}</h1>
      </div>


      <form onSubmit={submit} className="stack" style={{ gap: 18 }}>
        <div className="card stack" style={{ padding: 22, gap: 18 }}>
          <h2>{t("Patient information")}</h2>
          <div className="patient-fields" style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 14 }}>
            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="pc">{t("Patient code")}</label>
              <input id="pc" className="input mono" value={form.patientCode} onChange={set("patientCode")}
                     placeholder="VN-0412" required disabled={locked} />
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <label className="label" htmlFor="by">{t("Year of birth")}</label>
              <input id="by" className="input mono" value={form.birthYear} onChange={set("birthYear")}
                     placeholder="1968" inputMode="numeric" pattern="\d{4}" maxLength={4}
                     title={t("Four digits, e.g. 1968")} required disabled={locked} />
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <span className="label" id="sex-label">{t("Sex")}</span>
              <div className="seg" role="group" aria-labelledby="sex-label">
                {["M", "F"].map((s) => (
                  <button disabled={locked} key={s} type="button" aria-pressed={form.patientSex === s}
                          onClick={() => setForm({ ...form, patientSex: s })} style={{ flex: 1 }}>{t(s)}</button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div><h2>{t("Fundus photographs")}</h2><span className="muted">{t("Add one eye or both. Each photograph is graded separately.")}</span></div>
        <div className="eye-slots" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
          {EYES.map(({ key, label, sub }) => (
            <div className="stack" key={key} style={{ gap: 10 }}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
                <div className="row" style={{ gap: 9 }}>
                  <span style={{ fontWeight: 600, fontSize: 14.5 }}>{t(label)}</span>
                  <span className="mono muted" style={{ fontSize: 12 }}>{sub}</span>
                </div>
                {saved[key]
                  ? <Link className="linkish" to={`/cases/${saved[key].id}`}>{t("View result")}</Link>
                  : images[key] && !busy && (
                      <button type="button" className="linkish" onClick={() => clear(key)}>{t("Remove")}</button>
                    )}
              </div>

              <label className="card stack grow drop-zone"
                     onDragOver={e=>e.preventDefault()}
                     onDrop={e=>{e.preventDefault();pick(key)({target:e.dataTransfer});}}
                     style={{ padding: 20, gap: 12, alignItems: "center", justifyContent: "center",
                              borderStyle: "dashed", cursor: busy ? "default" : "pointer", minHeight: 260 }}>
                <input type="file" accept="image/jpeg,image/png" disabled={busy || Boolean(saved[key])}
                       onChange={e=>{pick(key)(e);e.target.value="";}} aria-label={t(label)} />
                {previews[key] ? (
                  <>
                    <img src={previews[key]} alt={t(label)} style={{ maxWidth: 200, maxHeight: 200, borderRadius: "50%" }} />
                    <div className="mono" style={{ fontSize: 12 }}>{images[key].name}</div>
                    {!busy && !saved[key] && (
                      <span style={{ color: "var(--accent)", fontSize: 13 }}>
                        {progress[key] && !["grading", "done"].includes(progress[key])
                          ? t("Use a different photograph")
                          : t("Replace")}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <Upload size={28} /><strong>{t("Drop a photograph or")} <span>{t("browse")}</span></strong>
                    <div className="muted" style={{ fontSize: 12.5 }}>{t("JPEG or PNG, up to 12 MB")}</div>
                  </>
                )}
              </label>

              {progress[key] === "grading" && <div className="note">{key === "OD" ? t("Grading the right eye…") : t("Grading the left eye…")}</div>}
              {progress[key] === "done" && <div className="note">{t("Graded and saved.")}</div>}
              {progress[key] && !["grading", "done"].includes(progress[key]) && (
                <div className="err">{tm(progress[key])}</div>
              )}
            </div>
          ))}
        </div>

        <ModelStatusPanel />
        {error && <div className="err">{tm(error)}</div>}

        <div className="stack" style={{ gap: 8, alignItems: "center" }}>
          <button className="btn" type="submit" disabled={busy || (chosen.length > 0 && rejected.length === 0)} style={{ minWidth: 260 }}>
            {busy
              ? t("Grading…")
              : rejected.length === 2
                ? t("Upload and grade both eyes")
                : rejected.length === 1
                  ? rejected[0].key === "OD" ? t("Upload and grade the right eye") : t("Upload and grade the left eye")
                  : t("Upload and grade")}
          </button>
          {savedCases.length > 0 && (
            <button type="button" className="linkish" onClick={() => openResults(savedCases)}>
              {savedCases.length === 1 ? t("Continue to the result") : t("Continue to the results")} →
            </button>
          )}
          <div className="muted" style={{ fontSize: 12.5 }}>
            {t("Each photograph goes to the grading model straight away.")}
          </div>
        </div>
      </form>
    </div>
  );
}
