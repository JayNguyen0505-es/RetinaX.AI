import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleCheck, CirclePause, LoaderCircle, TriangleAlert, WifiOff } from "lucide-react";
import { api } from "./api.js";

// One poller for the whole app: the header pill and the New case panel read the
// same state. The server decides whether the model may start (it refuses when
// the shared GPU machine is short of memory); this only asks and reports.
let snapshot = { state: null, eta: null, total: null, at: 0, note: null, pending: false };
const subs = new Set();
let timer = null;
let gen = 0;

function emit(patch) {
  snapshot = { ...snapshot, ...patch };
  subs.forEach((f) => f());
}

function apply(s) {
  const starting = s.model === "starting";
  const total = starting ? Math.max(snapshot.state === "starting" ? snapshot.total || 0 : 0, s.etaSeconds || 0) : null;
  emit({ state: s.model, eta: s.etaSeconds, total, at: Date.now() });
}

async function refresh() {
  try {
    apply(await api.modelStatus());
  } catch (err) {
    if (err.status !== 401 && err.status !== 429) emit({ state: "offline", eta: null, total: null });
  }
}

function loop() {
  const mine = ++gen;
  clearTimeout(timer);
  const go = async () => {
    if (mine !== gen || subs.size === 0) return;
    if (document.visibilityState === "visible") await refresh();
    if (mine !== gen || subs.size === 0) return;
    timer = setTimeout(go, snapshot.state === "starting" ? 5000 : 20000);
  };
  go();
}

function subscribe(f) {
  subs.add(f);
  if (subs.size === 1) {
    loop();
    document.addEventListener("visibilitychange", loop);
  }
  return () => {
    subs.delete(f);
    if (subs.size === 0) {
      clearTimeout(timer);
      gen++;
      document.removeEventListener("visibilitychange", loop);
    }
  };
}

export const pokeModelStatus = () => loop();

export async function startModel() {
  emit({ pending: true, note: null });
  try {
    apply(await api.startModel());
  } catch (err) {
    emit({ note: err.message });
    if (err.status === 503) emit({ state: "low_memory", eta: null, total: null });
  } finally {
    emit({ pending: false });
    loop();
  }
}

export function useModelStatus() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

// Counts the ETA down between polls so the number moves every second.
function useEta(s) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (s.state !== "starting") return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [s.state]);
  if (s.state !== "starting" || !s.eta) return null;
  return Math.max(5, Math.round(s.eta - (Date.now() - s.at) / 1000));
}

const fmt = (sec) => (sec >= 90 ? `${Math.ceil(sec / 60)} min` : `${sec} s`);

const ICON = {
  ready: CircleCheck,
  starting: LoaderCircle,
  standby: CirclePause,
  low_memory: TriangleAlert,
  unreachable: TriangleAlert,
  offline: WifiOff,
};

const PILL = {
  ready: "AI model ready",
  starting: "AI model starting",
  standby: "AI model on standby",
  low_memory: "Server busy",
  unreachable: "AI model unreachable",
  offline: "Server offline",
};

const PANEL = {
  ready: ["AI model ready", "Each photograph is graded in a few seconds."],
  starting: ["Starting the AI model…",
    "Fill in the patient details meanwhile. Photographs uploaded before it is ready are saved and can be re-graded."],
  standby: ["AI model on standby",
    "It is unloaded to keep the shared server free. Start it now, or it starts when you upload."],
  low_memory: ["The server is short of memory",
    "The shared server cannot load the AI model right now. Photographs you upload are saved and can be re-graded later."],
  unreachable: ["AI model not reachable",
    "The server is up but the grading service is not answering. Photographs are saved and can be re-graded."],
  offline: ["Server offline", "RetinaX cannot reach its server. Check your connection and reload the page."],
};

const canStart = (state) => state === "standby" || state === "low_memory";

export default function ModelStatusPill() {
  const s = useModelStatus();
  const eta = useEta(s);
  if (!s.state) return null;
  const Icon = ICON[s.state];
  return (
    <div className={`status-pill is-${s.state}`} role="status" aria-live="polite" title={s.note || PANEL[s.state][1]}>
      <Icon size={16} className={s.state === "starting" ? "spin" : undefined} aria-hidden="true" />
      <span className="status-pill-text">
        {PILL[s.state]}
        {eta ? ` · ~${fmt(eta)}` : ""}
      </span>
      {canStart(s.state) && (
        <button type="button" onClick={startModel} disabled={s.pending}>
          {s.pending ? "Starting…" : s.state === "low_memory" ? "Retry" : "Start"}
        </button>
      )}
    </div>
  );
}

export function ModelStatusPanel() {
  const s = useModelStatus();
  const eta = useEta(s);
  if (!s.state) return null;
  const Icon = ICON[s.state];
  const [title, body] = PANEL[s.state];
  const pct = s.state === "starting" && s.total && eta ? Math.min(97, Math.max(3, 100 * (1 - eta / s.total))) : null;
  return (
    <div className={`status-panel is-${s.state}`} role="status" aria-live="polite">
      <Icon size={22} className={`status-panel-icon${s.state === "starting" ? " spin" : ""}`} aria-hidden="true" />
      <div className="status-panel-body">
        <h2>
          {title}
          {eta ? <span className="status-panel-eta"> about {fmt(eta)} left</span> : null}
        </h2>
        <p>{s.note || body}</p>
        {pct !== null && (
          <div className="status-progress" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
        )}
      </div>
      {canStart(s.state) && (
        <button type="button" className="btn btn-ghost status-panel-btn" onClick={startModel} disabled={s.pending}>
          {s.pending ? "Starting…" : s.state === "low_memory" ? "Try again" : "Start AI model"}
        </button>
      )}
    </div>
  );
}
