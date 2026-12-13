import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Plus,
  Trash2,
} from "lucide-react";
import {
  addDaysISO,
  apiFetch,
  ApiError,
  formatItalianDate,
  getTodayRomeISO,
} from "../lib/api";
import type { ExamItem, PlannerSession, Subject, TaskItem } from "../types";

function getMondayOfWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

interface SettimanaViewProps {
  subjects: Subject[];
  plannerSessions: PlannerSession[];
  exams: ExamItem[];
  tasks: TaskItem[];
  onRefresh: () => Promise<void>;
}

export function SettimanaView({
  subjects,
  plannerSessions,
  exams,
  tasks,
  onRefresh,
}: SettimanaViewProps) {
  const todayISO = getTodayRomeISO();
  const [weekMonday, setWeekMonday] = useState(() => getMondayOfWeek(todayISO));
  const [selectedDay, setSelectedDay] = useState(todayISO);
  const [title, setTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const weekDays = Array.from({ length: 7 }, (_, idx) =>
    addDaysISO(weekMonday, idx)
  );

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const topicMap = new Map(
    subjects.flatMap((s) => s.topics.map((t) => [t.id, t]))
  );

  function toggleSubjectId(id: string) {
    setSelectedSubjectIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id];
      // Rimuove argomenti appartenenti a materie deselezionate
      if (!next.includes(id)) {
        const subj = subjectMap.get(id);
        const subjTopicIds = new Set(subj?.topics.map((t) => t.id) ?? []);
        setSelectedTopicIds((tPrev) =>
          tPrev.filter((tid) => !subjTopicIds.has(tid))
        );
      }
      return next;
    });
  }

  function toggleTopicId(topicId: string) {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((x) => x !== topicId)
        : [...prev, topicId]
    );
  }

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim() && selectedSubjectIds.length === 0) {
      setError("Scrivi un'attività o seleziona almeno una materia.");
      return;
    }

    const derivedTitle =
      title.trim() ||
      selectedSubjectIds
        .map((id) => subjectMap.get(id)?.name)
        .filter(Boolean)
        .join(" + ");

    setBusy(true);
    try {
      await apiFetch("/api/planner", {
        method: "POST",
        body: JSON.stringify({
          sessionDate: selectedDay,
          title: derivedTitle,
          subjectIds: selectedSubjectIds,
          topicIds: selectedTopicIds,
          durationMinutes,
        }),
      });
      setTitle("");
      setSelectedSubjectIds([]);
      setSelectedTopicIds([]);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore creazione sessione."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleComplete(session: PlannerSession) {
    await apiFetch(`/api/planner/${session.id}`, {
      method: "PATCH",
      body: JSON.stringify({ completed: !session.completed }),
    });
    await onRefresh();
  }

  async function handleDeleteSession(id: string) {
    await apiFetch(`/api/planner/${id}`, { method: "DELETE" });
    await onRefresh();
  }

  const availableTopics = subjects
    .filter((s) => selectedSubjectIds.includes(s.id))
    .flatMap((s) => s.topics.map((t) => ({ ...t, subjectName: s.name })));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Settimana
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Pianifica le sessioni dalle materie dei Programmi. Le verifiche
            appaiono sopra le sessioni del giorno.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setWeekMonday(addDaysISO(weekMonday, -7))}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-200 bg-white hover:bg-sky-50 inline-flex items-center justify-center cursor-pointer"
            aria-label="Settimana precedente"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setWeekMonday(getMondayOfWeek(todayISO));
              setSelectedDay(todayISO);
            }}
            className="min-h-[44px] px-4 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-sm font-semibold text-slate-800 whitespace-nowrap cursor-pointer"
          >
            Questa settimana
          </button>
          <button
            type="button"
            onClick={() => setWeekMonday(addDaysISO(weekMonday, 7))}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-200 bg-white hover:bg-sky-50 inline-flex items-center justify-center cursor-pointer"
            aria-label="Settimana successiva"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      <form
        onSubmit={handleCreateSession}
        className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 space-y-5"
      >
        <h3 className="text-lg font-bold text-slate-900">
          Nuova sessione di studio
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="planner-day"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Giorno
            </label>
            <select
              id="planner-day"
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900"
            >
              {weekDays.map((day) => (
                <option key={day} value={day}>
                  {formatItalianDate(day)}
                  {day === todayISO ? " (Oggi)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="planner-title"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Attività (facoltativa)
            </label>
            <input
              id="planner-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Es. Ripasso capitolo 3"
              className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <div>
            <label
              htmlFor="planner-duration"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Durata (minuti)
            </label>
            <input
              id="planner-duration"
              type="number"
              min={5}
              max={240}
              step={5}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 25)}
              className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base font-mono-num text-slate-900"
            />
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-slate-700 mb-2">
            Seleziona una o più materie dai Programmi
          </p>
          {subjects.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nessuna materia in Programmi: puoi comunque scrivere un'attività
              sopra.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {subjects.map((subj) => {
                const active = selectedSubjectIds.includes(subj.id);
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => toggleSubjectId(subj.id)}
                    className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${
                      active
                        ? "bg-sky-600 border-sky-600 text-white"
                        : "bg-sky-50/60 border-sky-200 text-slate-800 hover:bg-sky-100/70"
                    }`}
                  >
                    {subj.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {availableTopics.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-slate-700 mb-2">
              Seleziona uno o più argomenti
            </p>
            <div className="flex flex-wrap gap-2">
              {availableTopics.map((topic) => {
                const active = selectedTopicIds.includes(topic.id);
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => toggleTopicId(topic.id)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                      active
                        ? "bg-sky-800 border-sky-800 text-white"
                        : "bg-white border-sky-200 text-slate-700 hover:bg-sky-50"
                    }`}
                  >
                    {topic.subjectName}: {topic.title}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="min-h-[48px] px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          <span>Salva nella settimana</span>
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {weekDays.map((day) => {
          const daySessions = plannerSessions.filter(
            (s) => s.sessionDate === day
          );
          const dayExams = exams.filter((ex) => ex.examDate === day);
          const dayTaskVerifiche = tasks.filter(
            (t) => t.dueDate === day && t.type === "verifica"
          );
          const isToday = day === todayISO;

          return (
            <section
              key={day}
              className={`rounded-3xl border p-5 flex flex-col gap-3 ${
                isToday
                  ? "bg-white border-sky-400"
                  : "bg-white border-sky-100"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-sky-100">
                <h3 className="text-lg font-bold text-slate-900 capitalize">
                  {formatItalianDate(day)}
                </h3>
                {isToday && (
                  <span className="text-sm font-bold text-sky-700">Oggi</span>
                )}
              </div>

              {(dayExams.length > 0 || dayTaskVerifiche.length > 0) && (
                <div className="space-y-2">
                  {dayExams.map((ex) => (
                    <div
                      key={ex.id}
                      className="rounded-2xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5"
                    >
                      <p className="text-xs font-bold text-indigo-800">
                        Verifica registrata · {ex.subjectName}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5">
                        {ex.topic}
                      </p>
                    </div>
                  ))}
                  {dayTaskVerifiche.map((vt) => (
                    <div
                      key={vt.id}
                      className="rounded-2xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5"
                    >
                      <p className="text-xs font-bold text-indigo-800">
                        Verifica in agenda · {vt.subjectName}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 mt-0.5">
                        {vt.title}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {daySessions.length === 0 ? (
                <p className="text-sm text-slate-500 py-2">
                  Nessuna sessione pianificata.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {daySessions.map((session) => {
                    const subjNames = session.subjectIds
                      .map((id) => subjectMap.get(id)?.name)
                      .filter(Boolean);
                    const topicNames = session.topicIds
                      .map((id) => topicMap.get(id)?.title)
                      .filter(Boolean);

                    return (
                      <li
                        key={session.id}
                        className="rounded-2xl bg-sky-50/60 border border-sky-100 p-3 flex items-start gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleComplete(session)}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center shrink-0 cursor-pointer"
                          aria-label={`Segna ${session.title}`}
                        >
                          {session.completed ? (
                            <CheckCircle2 className="w-5 h-5 text-sky-600" />
                          ) : (
                            <Circle className="w-5 h-5 text-slate-400" />
                          )}
                        </button>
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
                          <p className="text-xs text-slate-600 mt-0.5">
                            <span className="font-mono-num">
                              {session.durationMinutes} min
                            </span>
                            {subjNames.length > 0 && (
                              <> · {subjNames.join(", ")}</>
                            )}
                            {topicNames.length > 0 && (
                              <> · {topicNames.join(", ")}</>
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSession(session.id)}
                          className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-red-700 inline-flex items-center justify-center shrink-0 cursor-pointer"
                          aria-label={`Elimina ${session.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
