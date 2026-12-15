import { useEffect, useRef, useState } from "react";
import { Pause, Play, Save } from "lucide-react";
import { addDaysISO, apiFetch, getTodayRomeISO } from "../lib/api";
import type { TaskItem } from "../types";

type TimerMode = "pomodoro" | "pausa";
const MODE_CONFIG: Record<TimerMode, { label: string; defaultMinutes: number; subtitle: string }> = {
  pomodoro: { label: "Studio", defaultMinutes: 25, subtitle: "Sessione di concentrazione" },
  pausa: { label: "Pausa", defaultMinutes: 10, subtitle: "Pausa di riposo" },
};

/**
 * Suono di fine sessione sempre attivo (nessun interruttore suono).
 * Genera due toni armonici tramite Web Audio API.
 */
function playCompletionChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 880, 1174.66]; // Re5, La5, Re6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  } catch {
    // Audio non supportato dal contesto corrente
  }
}

interface TimerViewProps { tasks: TaskItem[]; onSessionCompleted: () => Promise<void>; }
export function TimerView({ tasks, onSessionCompleted }: TimerViewProps) {
  const [mode, setMode] = useState<TimerMode>("pomodoro");
  const [durations, setDurations] = useState<Record<TimerMode, number>>({ pomodoro: 25, pausa: 10 });
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [selectedTask, setSelectedTask] = useState("");
  const [breakType, setBreakType] = useState("Riposo");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const totalSeconds = durations[mode] * 60;
  const endTimestampRef = useRef<number | null>(null);
  const savingRef = useRef(false);

  const todayISO = getTodayRomeISO();

  function switchMode(nextMode: TimerMode) {
    setRunning(false);
    endTimestampRef.current = null;
    setMode(nextMode);
    setSecondsLeft(durations[nextMode] * 60);
    setStatusBanner(null);
  }

  function handleStart() {
    if (secondsLeft <= 0) {
      setSecondsLeft(totalSeconds);
    }
    endTimestampRef.current = Date.now() + secondsLeft * 1000;
    setStatusBanner(null);
    setRunning(true);
  }

  function handlePause() {
    if (endTimestampRef.current) {
      const remaining = Math.max(
        0,
        Math.ceil((endTimestampRef.current - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);
    }
    endTimestampRef.current = null;
    setRunning(false);
  }

  async function postSession(durationMinutes: number, subjectName: string) {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await apiFetch("/api/study-sessions", { method: "POST", body: JSON.stringify({ mode: "pomodoro", durationMinutes, subjectName }) });
        return;
      } catch (error) {
        lastError = error;
        if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 700 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  async function handleSaveNow() {
    if (savingRef.current || mode !== "pomodoro") return;
    const remaining = running && endTimestampRef.current
      ? Math.max(0, Math.ceil((endTimestampRef.current - Date.now()) / 1000))
      : secondsLeft;
    const elapsedSeconds = Math.max(0, totalSeconds - remaining);
    if (elapsedSeconds <= 0) { setStatusBanner("Avvia prima il timer: non c'è ancora una sessione da salvare."); return; }
    const durationMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
    const subjectName = selectedTask;
    // Fine sessione subito: mai lasciarla in pausa se il salvataggio fallisce.
    savingRef.current = true; setSaving(true);
    setRunning(false); endTimestampRef.current = null; setSecondsLeft(totalSeconds);
    setStatusBanner(`Sessione finita: salvo ${durationMinutes} minuti...`);
    try {
      await postSession(durationMinutes, subjectName);
      setStatusBanner(`Sessione salvata: ${durationMinutes} minuti registrati.`);
      // Il refresh dati non deve trasformare un salvataggio riuscito in errore.
      onSessionCompleted().catch(() => {});
    } catch {
      // Conserva la sessione sul dispositivo e riprova alla prossima apertura del Timer.
      try {
        const key = "pipol-focus-pending-sessions";
        const pending = JSON.parse(window.localStorage.getItem(key) || "[]") as unknown[];
        pending.push({ durationMinutes, subjectName, queuedAt: new Date().toISOString() });
        window.localStorage.setItem(key, JSON.stringify(pending));
      } catch { /* storage non disponibile */ }
      setStatusBanner(`Sessione finita (${durationMinutes} minuti): salvataggio in attesa, riprovo automaticamente.`);
    } finally {
      savingRef.current = false; setSaving(false);
    }
  }

  // Recupera eventuali sessioni finite ma non salvate (rete/account) senza duplicarle a ogni render.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const key = "pipol-focus-pending-sessions";
        const pending = JSON.parse(window.localStorage.getItem(key) || "[]") as Array<{ durationMinutes: number; subjectName: string }>;
        if (!pending.length) return;
        const remaining: typeof pending = [];
        for (const item of pending) {
          try { await postSession(item.durationMinutes, item.subjectName || ""); }
          catch { remaining.push(item); }
        }
        if (cancelled) return;
        if (remaining.length) window.localStorage.setItem(key, JSON.stringify(remaining));
        else window.localStorage.removeItem(key);
        if (remaining.length < pending.length) onSessionCompleted().catch(() => {});
      } catch { /* nessuna sessione in attesa valida */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function changeDuration(next: number) {
    const minutes = Math.max(1, Math.min(180, Math.round(next) || MODE_CONFIG[mode].defaultMinutes));
    setDurations((prev) => ({ ...prev, [mode]: minutes }));
    if (!running) setSecondsLeft(minutes * 60);
  }

  useEffect(() => {
    if (!running) return;

    const timer = window.setInterval(() => {
      if (!endTimestampRef.current) return;
      const remaining = Math.max(
        0,
        Math.ceil((endTimestampRef.current - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);

      if (remaining === 0) {
        window.clearInterval(timer);
        setRunning(false);
        endTimestampRef.current = null;
        playCompletionChime();

        const completedMode = mode;
        const durationMinutes = durations[completedMode];
        setStatusBanner(
          completedMode === "pomodoro"
            ? "Sessione completata! Ottimo lavoro, prenditi una pausa."
            : "Pausa terminata! Sei pronto per ripartire."
        );

        if (completedMode === "pomodoro") {
          apiFetch("/api/study-sessions", { method: "POST", body: JSON.stringify({ mode: "pomodoro", durationMinutes, subjectName: selectedTask }) }).then(() => onSessionCompleted()).catch(() => {});
        }
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [running, mode, selectedTask, onSessionCompleted, durations]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedTime = `${String(mins).padStart(2, "0")}:${String(
    secs
  ).padStart(2, "0")}`;

  const progressRatio =
    totalSeconds > 0 ? (totalSeconds - secondsLeft) / totalSeconds : 0;
  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);

  const dueTomorrowTasks = tasks.filter((t) => t.dueDate === addDaysISO(todayISO, 1) && t.status !== "fatto");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
          Timer di studio
        </h2>
        <p className="text-base text-slate-600">
          Studio e Pausa 10, durate modificabili, segnale acustico a fine sessione.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white rounded-3xl border border-sky-100 p-6 sm:p-8 flex flex-col items-center">
          <div
            className="grid grid-cols-2 gap-1.5 p-1.5 bg-sky-50 rounded-2xl w-full max-w-md mb-8"
            role="tablist"
            aria-label="Modalità timer"
          >
            {(Object.keys(MODE_CONFIG) as TimerMode[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                onClick={() => switchMode(key)}
                className={`min-h-[44px] px-3 rounded-xl text-sm sm:text-base font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  mode === key
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {MODE_CONFIG[key].label} {durations[key]}
              </button>
            ))}
          </div>

          <div className="relative flex items-center justify-center w-60 h-60 sm:w-64 sm:h-64 mb-6">
            <svg
              className="w-full h-full -rotate-90"
              viewBox="0 0 240 240"
              aria-hidden="true"
            >
              <circle
                cx="120"
                cy="120"
                r={radius}
                fill="none"
                stroke="#E0F2FE"
                strokeWidth="12"
              />
              <circle
                cx="120"
                cy="120"
                r={radius}
                fill="none"
                stroke="#0284C7"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              {running || secondsLeft !== totalSeconds ? (
                <span className="font-mono-num text-5xl sm:text-6xl font-semibold text-slate-900 tracking-tight">{formattedTime}</span>
              ) : (
                <span className="flex items-center gap-1 font-mono-num text-5xl sm:text-6xl font-semibold text-slate-900 tracking-tight">
                  <input aria-label={`Durata ${mode === "pomodoro" ? "studio" : "pausa"} in minuti`} type="number" min={1} max={180} step={1} value={durations[mode]} onChange={(e) => changeDuration(Number(e.target.value))} className="w-24 bg-transparent text-center outline-none border-b-2 border-dashed border-sky-300 focus:border-sky-600" />
                  <span>:00</span>
                </span>
              )}
              <span className="mt-2 text-sm sm:text-base font-medium text-slate-600">
                {MODE_CONFIG[mode].subtitle}
              </span>
            </div>
          </div>

          {statusBanner && (
            <div
              role="status"
              className="mb-5 w-full max-w-md rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-center text-base font-semibold text-sky-900"
            >
              {statusBanner}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 w-full max-w-md mb-6">
            {!running ? (
              <button
                type="button"
                onClick={handleStart}
                className="flex-1 min-w-[150px] min-h-[52px] px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-5 h-5" aria-hidden="true" />
                <span>Avvia</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePause}
                className="flex-1 min-w-[150px] min-h-[52px] px-6 py-3 rounded-2xl bg-sky-800 hover:bg-sky-900 text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Pause className="w-5 h-5" aria-hidden="true" />
                <span>Pausa</span>
              </button>
            )}
            {mode === "pomodoro" && (running || secondsLeft < totalSeconds) && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveNow}
              className="min-h-[52px] px-5 py-3 rounded-2xl border border-sky-200 bg-white hover:bg-sky-50 text-slate-800 text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Save className="w-5 h-5" aria-hidden="true" />
              <span>{saving ? "Salvo..." : "Salva sessione ora"}</span>
            </button>
            )}
          </div>

          {mode === "pomodoro" ? (
          <div className="w-full max-w-md">
            <label htmlFor="timer-subject" className="block text-sm font-semibold text-slate-700 mb-2">Compito della sessione (facoltativo)</label>
            <select id="timer-subject" value={selectedTask} onChange={(e) => setSelectedTask(e.target.value)} className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600">
              <option value="">Studio generale</option>
              {tasks.map((t) => (<option key={t.id} value={t.title}>{t.title}</option>))}
            </select>
          </div>
          ) : (
          <div className="w-full max-w-md">
            <label htmlFor="break-type" className="block text-sm font-semibold text-slate-700 mb-2">Tipo di pausa</label>
            <select id="break-type" value={breakType} onChange={(e) => setBreakType(e.target.value)} className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600">
              <option>Riposo</option><option>Acqua e movimento</option><option>Respiro lento</option><option>Occhi lontano dallo schermo</option><option>Stretching leggero</option>
            </select>
            <p className="mt-2 text-sm text-slate-600">{breakType === "Acqua e movimento" ? "Bevi un po' d'acqua e fai due passi." : breakType === "Respiro lento" ? "Respira piano: inspira, trattieni, espira." : breakType === "Occhi lontano dallo schermo" ? "Guarda lontano per far riposare gli occhi." : breakType === "Stretching leggero" ? "Allunga collo, spalle e schiena con calma." : "Stacca davvero: niente studio per questi minuti."}</p>
          </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white rounded-3xl border border-sky-100 p-6">
          <h3 className="text-xl font-bold text-slate-900 mb-4">Compiti in scadenza domani</h3>
          {dueTomorrowTasks.length === 0 ? <p className="rounded-2xl bg-sky-50/60 border border-sky-100 p-5 text-base text-slate-600">Nessun compito in scadenza domani.</p> : <ul className="space-y-2">{dueTomorrowTasks.map((t) => <li key={t.id} className="rounded-xl bg-sky-50 px-4 py-3 font-semibold text-slate-900">{t.title} · {t.progress}%</li>)}</ul>}
        </section>
      </div>
    </div>
  );
}
