import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Circle, Pause, Play, RotateCcw } from "lucide-react";
import { apiFetch, getTodayRomeISO } from "../lib/api";
import type { PlannerSession, TaskItem } from "../types";

type TimerMode = "pomodoro" | "pausa_breve" | "pausa_lunga";

const MODE_CONFIG: Record<
  TimerMode,
  { label: string; minutes: number; subtitle: string }
> = {
  pomodoro: {
    label: "Studio 25",
    minutes: 25,
    subtitle: "Sessione di concentrazione",
  },
  pausa_breve: {
    label: "Pausa 5",
    minutes: 5,
    subtitle: "Pausa breve di riposo",
  },
  pausa_lunga: {
    label: "Pausa 15",
    minutes: 15,
    subtitle: "Pausa lunga rigenerante",
  },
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

interface TimerViewProps {
  tasks: TaskItem[];
  plannerSessions: PlannerSession[];
  onTogglePlannerSession: (session: PlannerSession) => Promise<void>;
  onSessionCompleted: () => Promise<void>;
}

export function TimerView({
  tasks,
  plannerSessions,
  onTogglePlannerSession,
  onSessionCompleted,
}: TimerViewProps) {
  const [mode, setMode] = useState<TimerMode>("pomodoro");
  const [secondsLeft, setSecondsLeft] = useState(
    MODE_CONFIG.pomodoro.minutes * 60
  );
  const [running, setRunning] = useState(false);
  const [selectedTask, setSelectedTask] = useState("");
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const totalSeconds = MODE_CONFIG[mode].minutes * 60;
  const endTimestampRef = useRef<number | null>(null);

  const todayISO = getTodayRomeISO();
  const todaySessions = plannerSessions.filter(
    (s) => s.sessionDate === todayISO
  );

  function switchMode(nextMode: TimerMode) {
    setRunning(false);
    endTimestampRef.current = null;
    setMode(nextMode);
    setSecondsLeft(MODE_CONFIG[nextMode].minutes * 60);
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

  function handleReset() {
    setRunning(false);
    endTimestampRef.current = null;
    setSecondsLeft(totalSeconds);
    setStatusBanner(null);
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
        const durationMinutes = MODE_CONFIG[completedMode].minutes;
        setStatusBanner(
          completedMode === "pomodoro"
            ? "Sessione completata! Ottimo lavoro, prenditi una pausa."
            : "Pausa terminata! Sei pronto per ripartire."
        );

        apiFetch("/api/study-sessions", {
          method: "POST",
          body: JSON.stringify({
            mode: completedMode,
            durationMinutes,
            subjectName: selectedTask,
          }),
        })
          .then(() => onSessionCompleted())
          .catch(() => {});
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [running, mode, selectedTask, onSessionCompleted]);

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

  const taskMap = new Map(tasks.map((t) => [t.id, t.title]));
  const dueTodayTasks = tasks.filter((t) => t.dueDate === todayISO && t.status !== "fatto");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
          Timer di studio
        </h2>
        <p className="text-base text-slate-600">
          Metodo Pomodoro 25 / 5 / 15 con segnale acustico a fine sessione.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white rounded-3xl border border-sky-100 p-6 sm:p-8 flex flex-col items-center">
          <div
            className="grid grid-cols-3 gap-1.5 p-1.5 bg-sky-50 rounded-2xl w-full max-w-md mb-8"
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
                {MODE_CONFIG[key].label}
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
              <span className="font-mono-num text-5xl sm:text-6xl font-semibold text-slate-900 tracking-tight">
                {formattedTime}
              </span>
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
            <button
              type="button"
              onClick={handleReset}
              className="min-h-[52px] px-5 py-3 rounded-2xl border border-sky-200 bg-white hover:bg-sky-50 text-slate-800 text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <div className="w-full max-w-md">
            <label
              htmlFor="timer-subject"
              className="block text-sm font-semibold text-slate-700 mb-2"
            >
              Compito della sessione (facoltativo)
            </label>
            <select
              id="timer-subject"
              value={selectedTask}
              onChange={(e) => setSelectedTask(e.target.value)}
              className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="">Studio generale</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.title}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white rounded-3xl border border-sky-100 p-6">
          <div className="flex items-baseline justify-between gap-3 mb-4">
            <h3 className="text-xl font-bold text-slate-900">
              Attività di oggi
            </h3>
            <span className="text-sm font-medium text-slate-500 font-mono-num">
              {todaySessions.length}{" "}
              {todaySessions.length === 1 ? "sessione" : "sessioni"}
            </span>
          </div>

          {todaySessions.length === 0 ? (
            <div className="rounded-2xl bg-sky-50/60 border border-sky-100 p-5 text-base text-slate-600 leading-relaxed">
              Non hai ancora pianificato sessioni per oggi nel calendario
              dei Compiti.
              {dueTodayTasks.length > 0 && (
                <> Compiti in scadenza oggi: {dueTodayTasks.map((t) => t.title).join(", ")}.</>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-sky-100">
              {todaySessions.map((session) => {
                const subjLabels = session.taskIds
                  .map((id) => taskMap.get(id))
                  .filter(Boolean);
                return (
                  <li key={session.id} className="py-3 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => onTogglePlannerSession(session)}
                      className="w-full min-h-[48px] flex items-start gap-3 text-left rounded-xl p-2 hover:bg-sky-50/70 transition-colors cursor-pointer"
                    >
                      {session.completed ? (
                        <CheckCircle2
                          className="w-6 h-6 text-sky-600 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="w-6 h-6 text-slate-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-base font-semibold ${
                            session.completed
                              ? "line-through text-slate-400"
                              : "text-slate-900"
                          }`}
                        >
                          {session.title}
                        </p>
                        <p className="text-sm text-slate-500 mt-0.5">
                          <span className="font-mono-num">
                            {session.durationMinutes} min
                          </span>
                          {subjLabels.length > 0 && (
                            <> · {subjLabels.join(", ")}</>
                          )}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
