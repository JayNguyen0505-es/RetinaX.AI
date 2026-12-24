import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api.js";
import { LEAVE_MESSAGE } from "../useLeaveGuard.js";
import { t } from "../i18n/index.js";

// Jump to the same patient's other eye without going back to My cases.
// Styled as a plain orange link, exactly like "← My cases" next to the code.
export default function NextEyeButton({ dirty = false }) {
  const { id } = useParams();
  const [other, setOther] = useState(null);

  useEffect(() => {
    let alive = true;
    api.cases()
      .then((rows) => {
        if (!alive) return;
        const here = rows.find((r) => r.id === id);
        if (!here) return;
        // Newest first, so a re-upload wins over an older attempt at that eye.
        const match = rows
          .filter((r) => r.patientCode === here.patientCode && r.eye !== here.eye)
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
        setOther(match ?? null);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [id]);

  if (!other) return null;

  function confirmLeave(e) {
    if (dirty && !window.confirm(t(LEAVE_MESSAGE))) {
      e.preventDefault();
    }
  }

  return (
    <Link
      to={`/cases/${other.id}`}
      onClick={confirmLeave}
      style={{ fontSize: 16, color: "var(--accent)", fontWeight: 600 }}
    >
      {other.eye === "OD" ? t("Next eye: right (OD)") : t("Next eye: left (OS)")} →
    </Link>
  );
}