import { useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate, useLocation } from "react-router-dom";
import { api, GRADES, gradeVar } from "../api.js";
import LesionReview from "../LesionReview.jsx";
import NextEyeButton from "./NextEyeButton.jsx";
import useLeaveGuard from "../useLeaveGuard.js";

const when = (iso) =>
  new Date(iso).toLocaleString("en-GB",
    { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

// Remount per case. Going from one eye to the other keeps the same route
// component alive, so without a key the previous eye's half-made assessment,
// edit form, amend mode and delete dialog would carry over to the new eye and
// could be saved against a photograph the doctor has not looked at yet.
export default function CaseDetail({onDirtyChange}) {
  const { id } = useParams();
  return <CaseDetailInner key={id} onDirtyChange={onDirtyChange} />;
}

function CaseDetailInner({onDirtyChange}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [c, setCase] = useState(null);
  const [error, setError] = useState(null);

  const [reviewDirty, setReviewDirty] = useState(false);

  const [agreement, setAgreement] = useState(null);
  const [corrected, setCorrected] = useState(null);
  const [reason, setReason] = useState("");

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [regrading, setRegrading] = useState(false);
  const [amending, setAmending] = useState(false);
  // Inline rename of the patient code: null = showing the text, string = typing.
  const [renaming, setRenaming] = useState(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState(null);
  const skipBlur = useRef(false);
  // Inline edit of year of birth + sex: null = showing the text, object = typing.
  const [details, setDetails] = useState(null);
  const detailsDone = useRef(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const resultQueue = location.state?.resultQueue ?? null;
  const resultStep = location.state?.resultStep ?? 0;

  // A typed note is unsaved work before any agree/disagree is picked. It was
  // missing from this test, so leaving threw the text away without asking.
  const dirty = reviewDirty || agreement !== null
    || corrected !== null || reason.trim() !== "";

  useLeaveGuard(dirty);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  useEffect(() => {
    if (!confirmDelete) return;
    const onKey = (e) => { if (e.key === "Escape" && !deleting) setConfirmDelete(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmDelete, deleting]);

  useEffect(() => {
    let alive = true;
    let timer;

    function load() {
      api.case(id)
        .then((row) => {
          if (!alive) return;
          setCase(row);
          if (row.status === "PROCESSING") timer = setTimeout(load, 2000);
        })
        .catch((e) => alive && setError(e.message));
    }

    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [id]);

  function goToCases(e) {
    if (!dirty) return;
    e.preventDefault();
    if (window.confirm("You have unsaved changes. Leaving this page will discard them. Continue?")) {
      navigate("/cases");
    }
  }

  async function removeCase() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteCase(id, c?.status === "REVIEWED" ? "DELETE-REVIEWED" : undefined);
      navigate("/cases", { replace: true });
    } catch (err) {
      setDeleteError(err.message);
      setDeleting(false);
    }
  }

  // Click the patient code, type, Enter or click away to save, Esc to cancel.
  async function commitRename() {
    if (skipBlur.current) { skipBlur.current = false; return; }
    const next = (renaming ?? "").trim();
    if (!next || next === c.patientCode) { setRenaming(null); return; }
    setRenameBusy(true);
    setRenameError(null);
    try {
      setCase(await api.updateDetails(id, {
        patientCode: next,
        birthYear: c.birthYear ?? "",
        patientSex: c.patientSex ?? "",
        eyePosition: c.eye,
      }));
    } catch (err) {
      setRenameError(err.message);
    } finally {
      setRenameBusy(false);
      setRenaming(null);
    }
  }

  // Click "1999 · M", edit, then Enter / click away to save, Esc to cancel.
  async function finishDetails(save) {
    if (detailsDone.current) return;
    detailsDone.current = true;
    const d = details;
    setDetails(null);
    if (!save || !d) return;
    const year = String(d.birthYear ?? "").trim();
    if (year === String(c.birthYear ?? "") && d.patientSex === (c.patientSex ?? "")) return;
    const max = new Date().getFullYear();
    const n = Number(year);
    if (year && (!Number.isInteger(n) || n < 1900 || n > max)) {
      setRenameError(`Year of birth must be between 1900 and ${max}.`);
      return;
    }
    setRenameError(null);
    try {
      setCase(await api.updateDetails(id, {
        patientCode: c.patientCode ?? "",
        birthYear: year,
        patientSex: d.patientSex,
        eyePosition: c.eye,
      }));
    } catch (err) {
      setRenameError(err.message);
    }
  }

  async function regrade() {
    setRegrading(true);
    setFormError(null);
    try {
      setCase(await api.regrade(id));
    } catch (err) {
      setFormError(err.message);
      setCase(await api.case(id));
    } finally {
      setRegrading(false);
    }
  }

  async function save() {
    setSaving(true);
    setFormError(null);

    try {
      const updated = await api.mark(id, {
        agreement,
        correctedGrade: corrected,
        reason,
      });

      setCase(updated);

      setAgreement(null);
      setCorrected(null);
      setReason("");
      setAmending(false);

    } catch (err) {
      setFormError(err.message);

    } finally {
      setSaving(false);
    }
  }

  if (error) return <div className="page"><div className="err">{error}</div></div>;
  if (!c) return <div className="page muted">Loading…</div>;


  const reviewed = c.status === "REVIEWED";
  const graded = c.status === "GRADED";
  const processing = c.status === "PROCESSING";
  const failed = c.status === "FAILED";
  const canSave = agreement === "AGREE" || (agreement === "DISAGREE" && corrected != null && reason.trim());

  // The saved grade stays independent of edits to lesion marks.
  const modelResult = (
    <>
          <div className="card stack" style={{ padding: 16, gap: 14 }}>
            <div className="label">Model grade · ICDR</div>
            {c.grade == null ? (
              <div className="muted">
                {processing ? "The model is grading this image…"
                  : failed ? "No grade — the grading service could not be reached."
                  : "Not graded."}
              </div>
            ) : (
              <div className="row" style={{ gap: 14 }}>
                <div className="grade-badge lr-model-grade"
                     style={{ color: gradeVar(c.grade), borderColor: gradeVar(c.grade),
                              background: "color-mix(in srgb, " + gradeVar(c.grade) + " 12%, transparent)" }}>
                  {c.grade}
                </div>
                <div className="grade-scale"><strong>{GRADES[c.grade]}</strong>
                  <div>{GRADES.map((name,i)=><span key={name} aria-current={i===c.grade} style={{'--grade':gradeVar(i)}}>{i}</span>)}</div>
                </div>
              </div>
            )}
          </div>
    </>
  );

  // Below the findings: the doctor's own assessment.
  const assessmentCard = processing ? (
            <div className="card stack" style={{ padding: 16, gap: 8 }}>
              <div className="label">Your assessment</div>
              <div style={{ fontWeight: 600 }}>Waiting for the model</div>
              <div className="muted" style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                This case is being graded now. The review controls appear as soon
                as there is a grade to agree or disagree with.
              </div>
            </div>
          ) : failed ? (
            <div className="card stack" style={{ padding: 16, gap: 10 }}>
              <div className="label">Your assessment</div>
              <div style={{ fontWeight: 600, color: "var(--danger)" }}>Grading failed</div>
              <div className="muted" style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                The grading service did not answer, so this image has no model
                grade. There is nothing to agree or disagree with yet — the
                photograph is saved and can be graded again once the service is
                back.
              </div>
              {formError && <div className="err">{formError}</div>}
              <button className="btn" onClick={regrade} disabled={regrading}>
                {regrading ? "Grading…" : "Try grading again"}
              </button>
            </div>
          ) : reviewed && !amending ? (
            <div className="card stack" style={{ padding: 16, gap: 10 }}>
              <div className="label">Your assessment</div>
              <div style={{ fontWeight: 600 }}>
                {c.agreement === "AGREE"
                  ? `Agreed — grade ${c.grade}`
                  : `Disagreed — corrected to ${c.correctedGrade} · ${GRADES[c.correctedGrade]}`}
              </div>
              {c.reason && <div className="muted" style={{ fontSize: 13.5 }}>{c.reason}</div>}

              {(c.reviews?.length ?? 0) > 1 && (
                <details style={{ fontSize: 12.5 }}>
                  <summary className="muted" style={{ cursor: "pointer" }}>
                    Amended {c.reviews.length - 1} time{c.reviews.length === 2 ? "" : "s"} — show history
                  </summary>
                  <div className="stack" style={{ gap: 6, marginTop: 8 }}>
                    {c.reviews.map((r, i) => (
                      <div key={i} className="muted"
                           style={{ borderLeft: "2px solid var(--line-strong)", paddingLeft: 9 }}>
                        <div>
                          {r.agreement === "AGREE" ? "Agreed" : `Disagreed — grade ${r.correctedGrade}`}
                          {" · "}{when(r.at)}
                          {i === c.reviews.length - 1 && " · current"}
                        </div>
                        {r.reason && <div style={{ fontSize: 12 }}>{r.reason}</div>}
                      </div>
                    ))}
                  </div>
                </details>
              )}

              <button type="button" className="btn"
                      onClick={() => {
                        setAmending(true);
                        setAgreement(null);
                        setCorrected(c.correctedGrade ?? null);
                        setReason(c.reason ?? "");
                      }}>
                Change my assessment
              </button>
            </div>
          ) : (
            <div className="card stack" style={{ padding: 16, gap: 13 }}>
              <div className="label">Your assessment</div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {[["AGREE", "Agree"], ["DISAGREE", "Disagree"]].map(([v, label]) => (
                  <button
                    key={v} aria-pressed={agreement===v}
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setAgreement(v);
                      setReason("");
                      if (v === "AGREE") {
                        setCorrected(null);
                      }
                    }}
                    style={{
                      height: 44,
                      borderWidth: agreement === v ? 2 : 1,
                      borderColor: agreement === v ? "var(--accent)" : "var(--line-strong)",
                      background: agreement === v ? "var(--accent-soft)" : "transparent",
                      fontWeight: agreement === v ? 600 : 500,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {agreement === "AGREE" && (
                <div className="stack" style={{ gap: 6 }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13 }}>Note</span>
                    <span className="muted" style={{ fontSize: 11.5 }}>Optional</span>
                  </div>
                  <textarea
                    className="input"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Add an observation about the prediction or lesion marks…"
                  />
                </div>
              )}

              {agreement === "DISAGREE" && (
                <>
                  <div className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <span style={{ fontSize: 13 }}>Correct grade</span>
                      {corrected != null && (
                        <span style={{ fontSize: 12, color: gradeVar(corrected) }}>{GRADES[corrected]}</span>
                      )}
                    </div>
                    <div className="seg">
                      {[0, 1, 2, 3, 4].map((g) => (
                        <button key={g} type="button" aria-pressed={corrected === g}
                                onClick={() => setCorrected(g)} style={{ flex: 1, height: 42 }}>{g}</button>
                      ))}
                    </div>
                  </div>

                  <div className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <span style={{ fontSize: 13 }}>Reason</span>
                      <span className="label" style={{ color: "var(--danger)" }}>Required</span>
                    </div>
                    <textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)}
                              placeholder="What did you see that the model missed?" />
                  </div>
                </>
              )}


              {formError && <div className="err">{formError}</div>}

              <div className="row save-action" style={{ gap: 10 }}>
                <button className="btn grow" disabled={!canSave || saving} onClick={save}>
                  {saving ? "Saving…" : amending ? "Save amendment" : "Save assessment"}
                </button>
                {amending && (
                  <button className="btn btn-ghost" type="button" disabled={saving}
                          onClick={() => { setAmending(false); setAgreement(null); setFormError(null); }}>
                    Cancel
                  </button>
                )}
              </div>
            </div>
          );

  return (
    <div className="page stack case-review-page" style={{ gap: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <div className="stack" style={{ gap: 4 }}>
          <Link to="/cases" className="muted" style={{ fontSize: 16, color: "var(--accent)", fontWeight: 600 }} onClick={goToCases}>← My cases</Link>
          <div className="row" style={{ gap: 12, alignItems: "center" }}>
            {renaming !== null ? (
              <input className="input mono" autoFocus aria-label="Patient code"
                     style={{ width: 220, height: 38, padding: "0 8px", fontSize: 22, fontWeight: 500 }}
                     value={renaming} maxLength={40} readOnly={renameBusy}
                     onChange={(e) => setRenaming(e.target.value)}
                     onFocus={(e) => e.target.select()}
                     onBlur={commitRename}
                     onKeyDown={(e) => {
                       if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                       else if (e.key === "Escape") { e.preventDefault(); skipBlur.current = true; setRenaming(null); }
                     }} />
            ) : (
              <button type="button" className="meta-edit mono" title="Click to rename"
                      style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.4, color: "var(--ink)" }}
                      onClick={() => { skipBlur.current = false; setRenameError(null); setRenaming(c.patientCode ?? ""); }}>
                {c.patientCode}
              </button>
            )}
            <span className="muted">{c.eye === "OD" ? "Right eye · OD" : "Left eye · OS"}</span>
            <span className="muted" aria-hidden="true">|</span>
            {details ? (
              <span className="row" style={{ gap: 6 }}
                    onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) finishDetails(true); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); finishDetails(true); }
                      else if (e.key === "Escape") { e.preventDefault(); finishDetails(false); }
                    }}>
                <input className="input meta-input" type="number" inputMode="numeric" autoFocus
                       aria-label="Year of birth" placeholder="Year" min="1900" max={new Date().getFullYear()}
                       value={details.birthYear}
                       onFocus={(e) => e.target.select()}
                       onChange={(e) => setDetails({ ...details, birthYear: e.target.value })} />
                <select className="input meta-select" aria-label="Sex" value={details.patientSex}
                        onChange={(e) => setDetails({ ...details, patientSex: e.target.value })}>
                  <option value="">—</option>
                  <option value="F">F</option>
                  <option value="M">M</option>
                </select>
              </span>
            ) : (
              <button type="button" className="meta-edit"
                      title={c.otherEyes > 0
                        ? "Click to edit year of birth and sex (also applied to this patient's other eye)"
                        : "Click to edit year of birth and sex"}
                      onClick={() => {
                        detailsDone.current = false;
                        setRenameError(null);
                        setDetails({ birthYear: c.birthYear ?? "", patientSex: c.patientSex ?? "" });
                      }}>
                {c.birthYear || "—"} · {c.patientSex || "—"}
              </button>
            )}
          </div>
          {renameError && <div className="err" style={{ padding: "6px 10px", fontSize: 12.5 }}>{renameError}</div>}
        </div>
        {/* One control for one action. There used to be two - this button, and
            a separate card below carrying its own button - and which appeared
            depended on whether the case was reached from an upload, so the same
            case had two different screens. The card's only real content, the
            position in the upload queue, is now a word beside the button. */}
        <div className="row" style={{ gap: 10, alignItems: "center" }}>
          {resultQueue && (
            <span className="muted" style={{ fontSize: 12.5 }}>
              Result {resultStep + 1} of {resultQueue.length}
            </span>
          )}
          <span className="next-eye-link"><NextEyeButton dirty={dirty} /></span>
          <span className={graded ? "pill pill-live" : "pill"}
                style={failed ? { color: "var(--danger)", borderColor: "var(--danger)" } : undefined}>
            {reviewed ? "Reviewed"
              : graded ? "Awaiting your review"
              : processing ? "Grading…"
              : "Grading failed"}
          </span>
        </div>
      </div>

      <LesionReview key={JSON.stringify([c.id, c.lesions, c.imageSize])}
                    caseData={c} onDirtyChange={setReviewDirty}
                    sideTop={modelResult} sideBottom={assessmentCard} />

      {/* Delete lives at the very bottom, away from the review controls. */}
      <div className="stack" style={{ alignItems: "center", gap: 16 }}>
          <button type="button" className="linkish"
                  style={{ alignSelf: "center", fontSize: 16, fontWeight: 600, color: "var(--danger)" }}
                  onClick={() => { setConfirmText(""); setDeleteError(null); setConfirmDelete(true); }}>
            Delete this case
          </button>

          {confirmDelete && (
            <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="del-title"
                 onMouseDown={(e) => { if (e.target === e.currentTarget && !deleting) setConfirmDelete(false); }}>
              <div className="modal stack" style={{ gap: 12 }}>
                <h3 id="del-title" className="modal-title">Delete this case?</h3>
                <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>
                  The photograph and the
                  model's grade go with it. This cannot be undone.
                </div>

                {reviewed && (
                  <>
                    <div className="modal-losing">
                      This case has a recorded assessment. Deleting it also removes:
                      <div>· the model's grade — {c.gradeLabel ?? "—"}</div>
                      <div>
                        · your assessment — {c.agreement ?? "—"}
                        {c.correctedGrade != null && ` (corrected to ${c.correctedGrade})`}
                      </div>
                      <div>· every earlier amendment of it</div>
                    </div>
                    <label className="label" htmlFor="del-code">
                      Confirm by typing the patient code
                    </label>
                    <div className="mono" style={{ fontSize: 13.5, marginTop: -6 }}>{c.patientCode}</div>
                    <input id="del-code" className="input mono" autoComplete="off" autoFocus
                           value={confirmText} disabled={deleting}
                           onChange={(e) => setConfirmText(e.target.value)} />
                  </>
                )}

                {deleteError && <div className="err">{deleteError}</div>}

                <div className="row" style={{ gap: 10 }}>
                  <button className="btn grow" onClick={removeCase}
                          disabled={deleting || (reviewed && confirmText.trim() !== c.patientCode)}
                          style={{ background: "var(--danger)", borderColor: "var(--danger)" }}>
                    {deleting ? "Deleting…" : "Delete permanently"}
                  </button>
                  <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}
                          disabled={deleting}>Cancel</button>
                </div>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}