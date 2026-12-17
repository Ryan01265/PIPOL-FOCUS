import { Pause, Play, Save } from "lucide-react";
import { addDaysISO, getTodayRomeISO } from "../lib/api";
import { TIMER_MODE_CONFIG as MODE_CONFIG, type PersistentTimer, type TimerMode } from "../lib/usePersistentTimer";
import type { TaskItem } from "../types";

interface TimerViewProps { tasks: TaskItem[]; timer: PersistentTimer; }
export function TimerView({ tasks, timer }: TimerViewProps) {
  const { mode, durations, secondsLeft, running, selectedTask, breakType, statusBanner, saving, totalSeconds } = timer;
  const switchMode = timer.switchMode, handleStart = timer.start, handlePause = timer.pause, handleSaveNow = timer.saveNow, changeDuration = timer.changeDuration;
  const setSelectedTask = timer.setSelectedTask, setBreakType = timer.setBreakType;
  const todayISO = getTodayRomeISO();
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
