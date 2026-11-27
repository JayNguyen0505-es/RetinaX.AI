import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";

// What a doctor needs before uploading: is the grading model loaded, loading,
// or held back because the shared GPU machine is short of memory. The server
// decides whether a start is allowed; this component only asks and reports.
const LABEL = {
  ready: "Model ready",
  starting: "Model starting",
  standby: "Model on standby",
  low_memory: "Server busy",
  unreachable: "Model offline",
  offline: "Server offline",
};

const HINT = {
  ready: "Grading takes a few seconds per photograph.",
  starting: "Loading the grading model. Photographs uploaded now are saved and can be re-graded.",
  standby: "The model is unloaded to free the shared machine. Press Start, or upload and it starts by itself.",
  low_memory: "The shared machine does not have enough free memory to load the model right now.",
  unreachable: "The server is up but cannot reach the grading service.",
  offline: "The RetinaX server is not answering.",
};

const fmt = (s) => (s >= 90 ? `~${Math.ceil(s / 60)} min` : `~${s} s`);

export const pokeModelStatus = () => window.dispatchEvent(new Event("retinax:model-poke"));

export default function ModelStatus() {
  const [state, setState] = useState(null);
  const [eta, setEta] = useState(null);
  const [note, setNote] = useState(null);
  const [pending, setPending] = useState(false);
  const timer = useRef(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const refresh = useCallback(async () => {
    try {
      const s = await api.modelStatus();
      setState(s.model);
      setEta(s.etaSeconds);
    } catch (err) {
      if (err.status !== 401 && err.status !== 429) setState("offline");
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const loop = async () => {
      if (!alive) return;
      if (document.visibilityState === "visible") await refresh();
      if (!alive) return;
      timer.current = setTimeout(loop, stateRef.current === "starting" ? 5000 : 20000);
    };
    loop();
    const poke = () => { clearTimeout(timer.current); loop(); };
    window.addEventListener("retinax:model-poke", poke);
    document.addEventListener("visibilitychange", poke);
    return () => {
      alive = false;
      clearTimeout(timer.current);
      window.removeEventListener("retinax:model-poke", poke);
      document.removeEventListener("visibilitychange", poke);
    };
  }, [refresh]);

  async function start() {
    setPending(true);
    setNote(null);
    try {
      const s = await api.startModel();
      setState(s.model);
      setEta(s.etaSeconds);
    } catch (err) {
      setNote(err.message);
      if (err.status === 503) setState("low_memory");
    } finally {
      setPending(false);
      pokeModelStatus();
    }
  }

  if (!state) return null;
  const canStart = state === "standby" || state === "low_memory";
  return (
    <div className="model-status" title={note || HINT[state]} role="status" aria-live="polite">
      <span className={`dot status-${state}`} aria-hidden="true" />
      <span className="model-status-text">
        {LABEL[state]}
        {state === "starting" && eta ? ` · ${fmt(eta)}` : ""}
      </span>
      {canStart && (
        <button type="button" className="linkish" onClick={start} disabled={pending}>
          {pending ? "Starting…" : state === "low_memory" ? "Retry" : "Start"}
        </button>
      )}
    </div>
  );
}
