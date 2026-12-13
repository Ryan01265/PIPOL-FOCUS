import React, { useEffect, useRef, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  addDaysISO,
  apiFetch,
  ApiError,
  formatItalianDate,
  getTodayRomeISO,
} from "../lib/api";
import type { ExamItem, PlannerSession, TaskItem } from "../types";
import { CalendarioCompiti } from "./CalendarioCompiti";

interface CompitiViewProps {
  tasks: TaskItem[];
  plannerSessions: PlannerSession[];
  exams: ExamItem[];
  mondayResetNotice?: boolean;
  onRefresh: () => Promise<void>;
}

/**
 * Sezione Compiti: le materie e gli argomenti SONO i compiti.
 * Una sola lista di compiti, ognuno con titolo, scadenza, tipo,
 * progresso e stato. Nessuna materia o argomento separato da creare.
 */
export function CompitiView({ tasks, plannerSessions, exams, onRefresh }: CompitiViewProps) {
  const todayISO = getTodayRomeISO();
  const tomorrowISO = addDaysISO(todayISO, 1);

  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState(tomorrowISO);
  const [type, setType] = useState<"compito" | "verifica">("compito");
  const [filter, setFilter] = useState<"tutti" | "da_fare" | "fatto">("tutti");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Progresso in trascinamento: anteprima locale immediata, salvataggio debounced.
  const [draftProgress, setDraftProgress] = useState<Record<string, number>>({});
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingProgress = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = saveTimers.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editType, setEditType] = useState<"compito" | "verifica">("compito");

  async function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !dueDate) {
      setError("Scrivi il compito e scegli la scadenza.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ title: title.trim(), dueDate, type }),
      });
      setTitle("");
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore salvataggio compito."
      );
    } finally {
      setBusy(false);
    }
  }

  function startEdit(task: TaskItem) {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditDueDate(task.dueDate);
    setEditType(task.type);
  }

  async function handleSaveEdit(taskId: string) {
    setError(null);
    if (!editTitle.trim() || !editDueDate) {
      setError("Titolo e scadenza non possono essere vuoti.");
      return;
    }
    try {
      await apiFetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editTitle.trim(),
          dueDate: editDueDate,
          type: editType,
        }),
      });
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore modifica compito."
      );
    }
  }

  async function saveProgress(taskId: string, progress: number) {
    try {
      await apiFetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ progress }),
      });
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore salvataggio progresso."
      );
    } finally {
      setDraftProgress((prev) => {
        if (prev[taskId] !== progress) return prev;
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  }

  function handleProgressInput(task: TaskItem, progress: number) {
    const value = Math.min(100, Math.max(0, Math.round(progress)));
    setDraftProgress((prev) => ({ ...prev, [task.id]: value }));
    pendingProgress.current[task.id] = value;
    clearTimeout(saveTimers.current[task.id]);
    saveTimers.current[task.id] = setTimeout(() => {
      const pending = pendingProgress.current[task.id];
      delete pendingProgress.current[task.id];
      if (pending !== undefined) void saveProgress(task.id, pending);
    }, 450);
  }

  function flushProgress(task: TaskItem) {
    clearTimeout(saveTimers.current[task.id]);
    const pending = pendingProgress.current[task.id];
    delete pendingProgress.current[task.id];
    if (pending !== undefined && pending !== task.progress) {
      void saveProgress(task.id, pending);
    }
  }

  async function handleToggleStatus(task: TaskItem) {
    await apiFetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: task.status === "fatto" ? "da_fare" : "fatto",
      }),
    });
    await onRefresh();
  }

  async function handleDeleteTask(taskId: string) {
    await apiFetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    await onRefresh();
  }

  const visibleTasks = [...tasks]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .filter((t) => filter === "tutti" || t.status === filter);

  function urgency(due: string) {
    if (due === todayISO) return { label: "Oggi", tone: "today" as const };
    if (due === tomorrowISO)
      return { label: "Domani", tone: "tomorrow" as const };
    if (due < todayISO) return { label: "Scaduto", tone: "overdue" as const };
    return { label: formatItalianDate(due), tone: "normal" as const };
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Compiti
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Le materie e gli argomenti sono i compiti: una sola lista, con
            scadenza, progresso e stato. Privati nel tuo account. I compiti
            fatti si cancellano automaticamente dopo una settimana.
          </p>
        </div>
        <div
          className="grid grid-cols-3 gap-1 p-1 bg-sky-100/70 rounded-xl self-start sm:self-auto"
          role="tablist"
          aria-label="Filtra compiti"
        >
          {(
            [
              { id: "tutti", label: "Tutti" },
              { id: "da_fare", label: "Da fare" },
              { id: "fatto", label: "Fatti" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[40px] px-3.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleAddTask}
        className="bg-white rounded-3xl border border-sky-100 p-5 space-y-4"
      >
        <p className="text-base font-bold text-slate-900">
          Aggiungi un compito
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Compito (es. Storia: Rivoluzione francese)"
            className="min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            aria-label="Data di scadenza"
            className="min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 font-mono-num focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
          />
          <div className="flex gap-2">
            <select
              value={type}
              onChange={(e) =>
                setType(e.target.value as "compito" | "verifica")
              }
              aria-label="Tipo"
              className="flex-1 min-h-[46px] px-3 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="compito">Compito</option>
              <option value="verifica">Verifica</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] px-5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-5 h-5" aria-hidden="true" />
              <span>Aggiungi</span>
            </button>
          </div>
        </div>
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800"
          >
            {error}
          </div>
        )}
      </form>

      {visibleTasks.length === 0 ? (
        <div className="bg-white rounded-3xl border border-sky-100 p-8 text-center">
          <p className="text-lg font-semibold text-slate-800">
            Nessun compito in questa vista
          </p>
          <p className="text-base text-slate-600 mt-2">
            Aggiungi il primo compito qui sopra: sarà anche la materia e
            l'argomento da usare in Verifica e Flashcard, con il calendario qui sotto.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {visibleTasks.map((task) => {
            const u = urgency(task.dueDate);
            const isVerifica = task.type === "verifica";
            const isDone = task.status === "fatto";
            const progress = draftProgress[task.id] ?? task.progress;
            const highlight =
              !isDone && u.tone === "today"
                ? "border-sky-400 bg-sky-50/60"
                : !isDone && u.tone === "tomorrow"
                ? "border-amber-300 bg-amber-50/40"
                : !isDone && isVerifica
                ? "border-indigo-300 bg-indigo-50/40"
                : "border-sky-100 bg-white";
            return (
              <article
                key={task.id}
                className={`rounded-3xl border p-5 sm:p-6 flex flex-col gap-4 ${highlight}`}
              >
                {editingId === task.id ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      aria-label="Titolo compito"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-sky-300 bg-white text-base font-semibold"
                    />
                    <div className="flex gap-2">
                      <input
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        aria-label="Scadenza compito"
                        className="flex-1 min-h-[42px] px-3 rounded-xl border border-sky-200 bg-white text-base font-mono-num"
                      />
                      <select
                        value={editType}
                        onChange={(e) =>
                          setEditType(
                            e.target.value as "compito" | "verifica"
                          )
                        }
                        aria-label="Tipo compito"
                        className="min-h-[42px] px-3 rounded-xl border border-sky-200 bg-white text-base"
                      >
                        <option value="compito">Compito</option>
                        <option value="verifica">Verifica</option>
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(task.id)}
                        className="min-h-[42px] px-4 rounded-xl bg-sky-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" /> Salva
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[42px] px-4 rounded-xl border border-sky-200 bg-white text-slate-700 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-4 h-4" /> Annulla
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={
                            u.tone === "today"
                              ? "text-sky-800 font-bold"
                              : u.tone === "tomorrow"
                              ? "text-amber-800 font-bold"
                              : u.tone === "overdue"
                              ? "text-red-700 font-bold"
                              : "text-slate-600"
                          }
                        >
                          {u.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num text-xs text-slate-500">
                          {task.dueDate}
                        </span>
                        {isVerifica && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-indigo-800 font-bold">
                              Verifica
                            </span>
                          </>
                        )}
                      </div>
                      <h3
                        className={`text-xl font-bold mt-1.5 ${
                          isDone
                            ? "line-through text-slate-400"
                            : "text-slate-900"
                        }`}
                      >
                        {task.title}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(task)}
                        className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-sky-700 hover:bg-sky-50 inline-flex items-center justify-center cursor-pointer"
                        aria-label={`Modifica ${task.title}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(task.id)}
                        className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 inline-flex items-center justify-center cursor-pointer"
                        aria-label={`Elimina ${task.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="w-full h-3 bg-sky-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 rounded-full transition-[width] duration-100 ease-out will-change-[width]"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={progress}
                    aria-label={`Progresso per ${task.title}`}
                    aria-valuetext={`${progress}%`}
                    onInput={(e) =>
                      handleProgressInput(task, Number(e.currentTarget.value))
                    }
                    onPointerUp={() => flushProgress(task)}
                    onTouchEnd={() => flushProgress(task)}
                    onBlur={() => flushProgress(task)}
                    onKeyUp={() => flushProgress(task)}
                    className="progress-slider flex-1 accent-sky-600 cursor-pointer touch-pan-y"
                  />
                  <span className="font-mono-num text-sm font-semibold text-slate-700 w-10 text-right">
                    {progress}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(task)}
                    className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      isDone
                        ? "bg-sky-600 text-white"
                        : "bg-white border border-sky-200 text-slate-800 hover:bg-sky-50"
                    }`}
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    <span>{isDone ? "Fatto" : "Da fare"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CalendarioCompiti
        plannerSessions={plannerSessions}
        exams={exams}
        tasks={tasks}
        onRefresh={onRefresh}
      />
    </div>
  );
}
