import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";

export type TimerMode = "pomodoro" | "pausa";
export const TIMER_MODE_CONFIG: Record<TimerMode, { label: string; defaultMinutes: number; subtitle: string }> = {
  pomodoro: { label: "Studio", defaultMinutes: 25, subtitle: "Sessione di concentrazione" },
  pausa: { label: "Pausa", defaultMinutes: 10, subtitle: "Pausa di riposo" },
};
const KEY = "pipol-focus-timer-v1";
interface Persisted { mode: TimerMode; durations: Record<TimerMode, number>; secondsLeft: number; running: boolean; endAt: number | null; selectedTask: string; breakType: string; }
const DEFAULTS: Persisted = { mode: "pomodoro", durations: { pomodoro: 25, pausa: 10 }, secondsLeft: 25 * 60, running: false, endAt: null, selectedTask: "", breakType: "Riposo" };
function load(): Persisted {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const p = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Persisted>) };
    p.durations = { ...DEFAULTS.durations, ...p.durations };
    if (p.running && p.endAt) p.secondsLeft = Math.max(0, Math.ceil((p.endAt - Date.now()) / 1000));
    return p;
  } catch { return DEFAULTS; }
}
function chime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return; const ctx = new AC();
    [587.33, 880, 1174.66].forEach((f, i) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = "sine"; o.frequency.value = f; const s = ctx.currentTime + i * 0.16; g.gain.setValueAtTime(0.001, s); g.gain.exponentialRampToValueAtTime(0.22, s + 0.03); g.gain.exponentialRampToValueAtTime(0.001, s + 0.65); o.connect(g); g.connect(ctx.destination); o.start(s); o.stop(s + 0.7); });
  } catch { /* audio non disponibile */ }
}
async function postSession(durationMinutes: number, subjectName: string) {
  let err: unknown = null;
  for (let a = 0; a < 3; a++) { try { await apiFetch("/api/study-sessions", { method: "POST", body: JSON.stringify({ mode: "pomodoro", durationMinutes, subjectName }) }); return; } catch (e) { err = e; if (a < 2) await new Promise(r => window.setTimeout(r, 700 * (a + 1))); } }
  throw err;
}
export function usePersistentTimer(enabled: boolean, onSessionCompleted: () => Promise<void>) {
  const [state, setState] = useState<Persisted>(load);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const completedEndRef = useRef<number | null>(null);
  const totalSeconds = state.durations[state.mode] * 60;

  // Persist only on meaningful changes (endAt anchors a running timer); never per-second, never to DB.
  useEffect(() => { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage pieno */ } }, [state.mode, state.durations, state.running, state.endAt, state.selectedTask, state.breakType, state.running ? null : state.secondsLeft]); // eslint-disable-line

  const complete = useCallback((s: Persisted) => {
    chime();
    setStatusBanner(s.mode === "pomodoro" ? "Sessione completata! Ottimo lavoro, prenditi una pausa." : "Pausa terminata! Sei pronto per ripartire.");
    if (s.mode === "pomodoro") postSession(s.durations.pomodoro, s.selectedTask).then(() => onSessionCompleted()).catch(() => {
      try { const k = "pipol-focus-pending-sessions"; const p = JSON.parse(window.localStorage.getItem(k) || "[]"); p.push({ durationMinutes: s.durations.pomodoro, subjectName: s.selectedTask, queuedAt: new Date().toISOString() }); window.localStorage.setItem(k, JSON.stringify(p)); } catch { /* */ }
    });
  }, [onSessionCompleted]);

  useEffect(() => {
    if (!enabled || !state.running || !state.endAt) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil(((state.endAt as number) - Date.now()) / 1000));
      if (remaining > 0) { setState(prev => prev.secondsLeft === remaining ? prev : { ...prev, secondsLeft: remaining }); return; }
      if (completedEndRef.current === state.endAt) return;
      completedEndRef.current = state.endAt;
      const done = state;
      setState(prev => ({ ...prev, running: false, endAt: null, secondsLeft: prev.durations[prev.mode] * 60 }));
      complete(done);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [enabled, state.running, state.endAt, state.mode, state.durations, state.selectedTask, complete]); // eslint-disable-line

  // Recover pending sessions once enabled.
  useEffect(() => {
    if (!enabled) return; let cancelled = false;
    (async () => { try { const k = "pipol-focus-pending-sessions"; const pending = JSON.parse(window.localStorage.getItem(k) || "[]") as Array<{durationMinutes:number;subjectName:string}>; if (!pending.length) return; const rem: typeof pending = []; for (const i of pending) { try { await postSession(i.durationMinutes, i.subjectName || ""); } catch { rem.push(i); } } if (cancelled) return; if (rem.length) window.localStorage.setItem(k, JSON.stringify(rem)); else window.localStorage.removeItem(k); if (rem.length < pending.length) onSessionCompleted().catch(() => {}); } catch { /* */ } })();
    return () => { cancelled = true; };
  }, [enabled]); // eslint-disable-line

  const start = useCallback(() => setState(prev => { const secs = prev.secondsLeft <= 0 ? prev.durations[prev.mode] * 60 : prev.secondsLeft; setStatusBanner(null); return { ...prev, secondsLeft: secs, running: true, endAt: Date.now() + secs * 1000 }; }), []);
  const pause = useCallback(() => setState(prev => ({ ...prev, running: false, endAt: null, secondsLeft: prev.endAt ? Math.max(0, Math.ceil((prev.endAt - Date.now()) / 1000)) : prev.secondsLeft })), []);
  const switchMode = useCallback((mode: TimerMode) => { setStatusBanner(null); setState(prev => ({ ...prev, mode, running: false, endAt: null, secondsLeft: prev.durations[mode] * 60 })); }, []);
  const changeDuration = useCallback((next: number) => setState(prev => { const m = Math.max(1, Math.min(180, Math.round(next) || TIMER_MODE_CONFIG[prev.mode].defaultMinutes)); return { ...prev, durations: { ...prev.durations, [prev.mode]: m }, secondsLeft: prev.running ? prev.secondsLeft : m * 60 }; }), []);
  const setSelectedTask = useCallback((v: string) => setState(p => ({ ...p, selectedTask: v })), []);
  const setBreakType = useCallback((v: string) => setState(p => ({ ...p, breakType: v })), []);
  const saveNow = useCallback(async () => {
    if (savingRef.current || state.mode !== "pomodoro") return;
    const remaining = state.running && state.endAt ? Math.max(0, Math.ceil((state.endAt - Date.now()) / 1000)) : state.secondsLeft;
    const elapsed = Math.max(0, totalSeconds - remaining);
    if (elapsed <= 0) { setStatusBanner("Avvia prima il timer: non c'è ancora una sessione da salvare."); return; }
    const durationMinutes = Math.max(1, Math.round(elapsed / 60)); const subjectName = state.selectedTask;
    savingRef.current = true; setSaving(true);
    setState(p => ({ ...p, running: false, endAt: null, secondsLeft: p.durations.pomodoro * 60 }));
    setStatusBanner(`Sessione finita: salvo ${durationMinutes} minuti...`);
    try { await postSession(durationMinutes, subjectName); setStatusBanner(`Sessione salvata: ${durationMinutes} minuti registrati.`); onSessionCompleted().catch(() => {}); }
    catch { try { const k = "pipol-focus-pending-sessions"; const p = JSON.parse(window.localStorage.getItem(k) || "[]"); p.push({ durationMinutes, subjectName, queuedAt: new Date().toISOString() }); window.localStorage.setItem(k, JSON.stringify(p)); } catch { /* */ } setStatusBanner(`Sessione finita (${durationMinutes} minuti): salvataggio in attesa, riprovo automaticamente.`); }
    finally { savingRef.current = false; setSaving(false); }
  }, [state, totalSeconds, onSessionCompleted]);

  return { ...state, totalSeconds, statusBanner, saving, start, pause, switchMode, changeDuration, setSelectedTask, setBreakType, saveNow };
}
export type PersistentTimer = ReturnType<typeof usePersistentTimer>;
