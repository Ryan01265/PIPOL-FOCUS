import React, { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import {
  addDaysISO,
  apiFetch,
  ApiError,
  formatItalianDate,
  getTodayRomeISO,
} from "../lib/api";
import type { Subject, TaskItem } from "../types";

interface CompitiViewProps {
  tasks: TaskItem[];
  subjects: Subject[];
  onRefresh: () => Promise<void>;
}

export function CompitiView({ tasks, subjects, onRefresh }: CompitiViewProps) {
  const todayISO = getTodayRomeISO();
  const tomorrowISO = addDaysISO(todayISO, 1);

  const [title, setTitle] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [dueDate, setDueDate] = useState(tomorrowISO);
  const [type, setType] = useState<"compito" | "verifica">("compito");
  const [filter, setFilter] = useState<"tutti" | "da_fare" | "fatto">("tutti");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !subjectName.trim() || !dueDate) {
      setError("Compila titolo, materia e data di scadenza.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          subjectName: subjectName.trim(),
          dueDate,
          type,
        }),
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

  async function handleProgressChange(task: TaskItem, progress: number) {
    await apiFetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ progress }),
    });
    await onRefresh();
  }

  async function handleToggleStatus(task: TaskItem) {
    const nextStatus = task.status === "fatto" ? "da_fare" : "fatto";
    await apiFetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: nextStatus }),
    });
    await onRefresh();
  }

  async function handleDeleteTask(taskId: string) {
    await apiFetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    await onRefresh();
  }

  const sortedTasks = [...tasks]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .filter((t) => {
      if (filter === "da_fare") return t.status === "da_fare";
      if (filter === "fatto") return t.status === "fatto";
      return true;
    });

  function getUrgencyLabel(due: string): {
    label: string;
    tone: "today" | "tomorrow" | "overdue" | "normal";
  } {
    if (due === todayISO) return { label: "Oggi", tone: "today" };
    if (due === tomorrowISO) return { label: "Domani", tone: "tomorrow" };
    if (due < todayISO) return { label: "Scaduto", tone: "overdue" };
    return { label: formatItalianDate(due), tone: "normal" };
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Compiti
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Ordinati per scadenza, con evidenza su Oggi, Domani e Verifiche.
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
              className={`min-h-[40px] px-3.5 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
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
          Aggiungi compito o verifica manuale
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titolo (es. Esercizi pag. 42)"
            className="min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
          />
          <div>
            <input
              type="text"
              list="compiti-subjects-list"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="Materia (es. Matematica)"
              className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
            />
            <datalist id="compiti-subjects-list">
              {subjects.map((s) => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
          </div>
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

      {sortedTasks.length === 0 ? (
        <div className="bg-white rounded-3xl border border-sky-100 p-8 text-center">
          <p className="text-lg font-semibold text-slate-800">
            Nessun compito in questa vista
          </p>
          <p className="text-base text-slate-600 mt-2">
            I compiti aggiunti a mano o sincronizzati per il tuo account
            compariranno qui ordinati per scadenza.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {sortedTasks.map((task) => {
            const urgency = getUrgencyLabel(task.dueDate);
            const isVerifica = task.type === "verifica";
            const isDone = task.status === "fatto";

            const cardHighlight =
              !isDone && urgency.tone === "today"
                ? "border-sky-400 bg-sky-50/60"
                : !isDone && urgency.tone === "tomorrow"
                ? "border-amber-300 bg-amber-50/40"
                : !isDone && isVerifica
                ? "border-indigo-300 bg-indigo-50/40"
                : "border-sky-100 bg-white";

            return (
              <article
                key={task.id}
                className={`rounded-3xl border p-5 sm:p-6 flex flex-col gap-4 transition-colors ${cardHighlight}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{task.subjectName}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          urgency.tone === "today"
                            ? "text-sky-800 font-bold"
                            : urgency.tone === "tomorrow"
                            ? "text-amber-800 font-bold"
                            : urgency.tone === "overdue"
                            ? "text-red-700 font-bold"
                            : "text-slate-600"
                        }
                      >
                        {urgency.label}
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
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500">
                        {task.source === "sync" ? "Sincronizzato" : "Manuale"}
                      </span>
                    </div>

                    <h3
                      className={`text-xl font-bold mt-1.5 ${
                        isDone ? "line-through text-slate-400" : "text-slate-900"
                      }`}
                    >
                      {task.title}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 inline-flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label={`Elimina ${task.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="w-full h-3 bg-sky-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-600 rounded-full transition-all duration-200"
                    style={{ width: `${task.progress}%` }}
                  />
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={10}
                    value={task.progress}
                    aria-label={`Progresso per ${task.title}`}
                    onChange={(e) =>
                      handleProgressChange(task, Number(e.target.value))
                    }
                    className="flex-1 accent-sky-600 h-2 cursor-pointer"
                  />
                  <span className="font-mono-num text-sm font-semibold text-slate-700 w-10 text-right">
                    {task.progress}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(task)}
                    className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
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
    </div>
  );
}
