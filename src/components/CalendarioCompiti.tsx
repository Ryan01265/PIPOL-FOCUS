import { useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Trash2,
} from "lucide-react";
import { addDaysISO, apiFetch, formatItalianDate, getTodayRomeISO } from "../lib/api";
import type { ExamItem, PlannerSession, TaskItem } from "../types";

function getMondayOfWeek(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}
function addMonthsISO(isoDate: string, months: number): string {
  const [y, m] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, 1));
  return dt.toISOString().slice(0, 10);
}
function monthLabel(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

interface CalendarioCompitiProps {
  plannerSessions: PlannerSession[];
  exams: ExamItem[];
  tasks: TaskItem[];
  onRefresh: () => Promise<void>;
}

export function CalendarioCompiti({
  plannerSessions,
  exams,
  tasks,
  onRefresh,
}: CalendarioCompitiProps) {
  const todayISO = getTodayRomeISO();
  const [visibleMonth, setVisibleMonth] = useState(() => todayISO.slice(0, 8) + "01");
  const [selectedDay, setSelectedDay] = useState(todayISO);

  const calendarStart = getMondayOfWeek(visibleMonth);
  const calendarDays = Array.from({ length: 42 }, (_, idx) => addDaysISO(calendarStart, idx));

  const taskMap = new Map(tasks.map((t) => [t.id, t]));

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Calendario dei compiti
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Vista a calendario di tutti i compiti: ogni compito compare nel giorno della sua scadenza.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setVisibleMonth(addMonthsISO(visibleMonth, -1))}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-200 bg-white hover:bg-sky-50 inline-flex items-center justify-center cursor-pointer"
            aria-label="Mese precedente"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVisibleMonth(todayISO.slice(0, 8) + "01");
              setSelectedDay(todayISO);
            }}
            className="min-h-[44px] px-4 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-sm font-semibold text-slate-800 whitespace-nowrap cursor-pointer"
          >
            Oggi
          </button>
          <button
            type="button"
            onClick={() => setVisibleMonth(addMonthsISO(visibleMonth, 1))}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-200 bg-white hover:bg-sky-50 inline-flex items-center justify-center cursor-pointer"
            aria-label="Mese successivo"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      <section className="bg-white rounded-3xl border border-sky-100 p-3 sm:p-5" aria-label={`Calendario ${monthLabel(visibleMonth)}`}>
        <h3 className="text-xl font-bold text-slate-900 capitalize mb-3 px-1">{monthLabel(visibleMonth)}</h3>
        <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-[11px] sm:text-sm font-bold text-slate-500 mb-1">
          {["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map((d) => <div key={d} className="py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {calendarDays.map((day) => {
            const dayTasks = tasks.filter((t) => t.dueDate === day);
            const dayExams = exams.filter((ex) => ex.examDate === day);
            const daySessions = plannerSessions.filter((x) => x.sessionDate === day);
            const inMonth = day.slice(0, 7) === visibleMonth.slice(0, 7);
            const isToday = day === todayISO;
            const isSelected = day === selectedDay;
            const items = [
              ...dayTasks.map((t) => ({ key: `task-${t.id}`, label: t.title, kind: t.type === "verifica" ? "verifica" : "compito", done: t.status === "fatto" })),
              ...dayExams.map((ex) => ({ key: `exam-${ex.id}`, label: ex.topic, kind: "verifica", done: false })),
              ...daySessions.map((x) => ({ key: `session-${x.id}`, label: x.title, kind: "sessione", done: x.completed })),
            ];
            return (
              <button key={day} type="button" onClick={() => setSelectedDay(day)} aria-label={`${formatItalianDate(day)}: ${items.length} elementi`} className={`min-h-[76px] sm:min-h-[112px] rounded-xl sm:rounded-2xl border p-1.5 sm:p-2 text-left align-top cursor-pointer overflow-hidden ${isSelected ? "border-sky-600 ring-2 ring-sky-200 bg-sky-50" : isToday ? "border-sky-400 bg-white" : "border-sky-100 bg-white"} ${inMonth ? "" : "opacity-40"}`}>
                <span className={`inline-flex min-w-6 h-6 px-1 items-center justify-center rounded-full text-xs sm:text-sm font-bold ${isToday ? "bg-sky-600 text-white" : "text-slate-800"}`}>{Number(day.slice(8, 10))}</span>
                <span className="mt-1 flex flex-col gap-1">
                  {items.slice(0, 3).map((item) => (
                    <span key={item.key} title={item.label} className={`block truncate rounded-md px-1.5 py-0.5 text-[10px] sm:text-xs font-semibold ${item.kind === "verifica" ? "bg-indigo-100 text-indigo-900" : item.kind === "sessione" ? "bg-emerald-50 text-emerald-900" : "bg-sky-100 text-sky-950"} ${item.done ? "line-through opacity-60" : ""}`}>{item.label}</span>
                  ))}
                  {items.length > 3 && <span className="text-[10px] sm:text-xs font-bold text-sky-700 px-1">+{items.length - 3} altri</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 mt-3 px-1 text-xs font-semibold text-slate-600">
          <span><span className="inline-block w-3 h-3 rounded bg-sky-100 border border-sky-200 mr-1" />Compito</span>
          <span><span className="inline-block w-3 h-3 rounded bg-indigo-100 border border-indigo-200 mr-1" />Verifica</span>
          <span><span className="inline-block w-3 h-3 rounded bg-emerald-50 border border-emerald-200 mr-1" />Sessione</span>
        </div>
      </section>

      <section className="bg-white rounded-3xl border border-sky-100 p-5">
        <h3 className="text-lg font-bold text-slate-900 capitalize">{formatItalianDate(selectedDay)}{selectedDay === todayISO ? " · Oggi" : ""}</h3>
        {(() => {
          const dayTasks = tasks.filter((t) => t.dueDate === selectedDay);
          const dayExams = exams.filter((ex) => ex.examDate === selectedDay);
          const daySessions = plannerSessions.filter((x) => x.sessionDate === selectedDay);
          if (!dayTasks.length && !dayExams.length && !daySessions.length) return <p className="text-sm text-slate-500 mt-2">Nessun compito in questo giorno. Tocca un altro giorno sul calendario.</p>;
          return <div className="mt-3 space-y-2">
            {dayTasks.map((t) => <p key={t.id} className={`rounded-xl px-3 py-2 text-sm font-semibold ${t.type === "verifica" ? "bg-indigo-50 text-indigo-900" : "bg-sky-50 text-slate-900"} ${t.status === "fatto" ? "line-through opacity-60" : ""}`}>{t.type === "verifica" ? "Verifica: " : "Compito: "}{t.title} · {t.progress}%</p>)}
            {dayExams.map((ex) => <p key={ex.id} className="rounded-xl bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-900">Verifica registrata · {ex.subjectName}: {ex.topic}</p>)}
            {daySessions.map((session) => { const taskNames = session.taskIds.map((id) => taskMap.get(id)?.title).filter(Boolean); return (
              <div key={session.id} className="rounded-xl bg-emerald-50/70 border border-emerald-100 p-3 flex items-start gap-2.5">
                <button type="button" onClick={() => handleToggleComplete(session)} className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center shrink-0 cursor-pointer" aria-label={`Segna ${session.title}`}>{session.completed ? <CheckCircle2 className="w-5 h-5 text-sky-600" /> : <Circle className="w-5 h-5 text-slate-400" />}</button>
                <div className="min-w-0 flex-1"><p className={`font-semibold ${session.completed ? "line-through text-slate-400" : "text-slate-900"}`}>{session.title}</p><p className="text-xs text-slate-600">{session.durationMinutes} min{taskNames.length ? ` · ${taskNames.join(", ")}` : ""}</p></div>
                <button type="button" onClick={() => handleDeleteSession(session.id)} className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-red-700 inline-flex items-center justify-center shrink-0 cursor-pointer" aria-label={`Elimina ${session.title}`}><Trash2 className="w-4 h-4" /></button>
              </div>); })}
          </div>;
        })()}
      </section>
    </div>
  );
}
