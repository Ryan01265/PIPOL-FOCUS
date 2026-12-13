import { formatItalianDate } from "../lib/api";
import type { StatsData, TaskItem } from "../types";

interface StatisticheViewProps {
  stats: StatsData | null;
  tasks: TaskItem[];
}

export function StatisticheView({ stats, tasks }: StatisticheViewProps) {
  if (!stats) {
    return (
      <div className="bg-white rounded-3xl border border-sky-100 p-8 text-base text-slate-600">
        Caricamento statistiche...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
          Statistiche
        </h2>
        <p className="text-base text-slate-600 mt-1">
          Riepilogo delle sessioni Pomodoro, dei minuti studiati, della serie
          giornaliera e dei voti salvati.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-3xl border border-sky-100 p-6">
          <p className="text-sm font-semibold text-slate-600">
            Sessioni completate
          </p>
          <p className="font-mono-num text-4xl font-bold text-slate-900 mt-2">
            {stats.totalSessions}
          </p>
        </div>

        <div className="bg-white rounded-3xl border border-sky-100 p-6">
          <p className="text-sm font-semibold text-slate-600">
            Minuti di studio
          </p>
          <p className="font-mono-num text-4xl font-bold text-sky-700 mt-2">
            {stats.totalMinutes}
          </p>
        </div>

        <div className="bg-white rounded-3xl border border-sky-100 p-6">
          <p className="text-sm font-semibold text-slate-600">
            Streak attuale
          </p>
          <p className="font-mono-num text-4xl font-bold text-slate-900 mt-2">
            {stats.streakDays}{" "}
            <span className="text-lg font-semibold text-slate-600">
              {stats.streakDays === 1 ? "giorno" : "giorni"}
            </span>
          </p>
        </div>
      </div>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-3">
        <h3 className="text-xl font-bold text-slate-900">Compiti</h3>
        <p className="text-base text-slate-600">
          {tasks.filter((t) => t.status === "fatto").length} fatti su {tasks.length} ·{" "}
          {tasks.filter((t) => t.type === "verifica" && t.status !== "fatto").length} verifiche da fare
        </p>
        {tasks.length > 0 && (
          <ul className="divide-y divide-sky-100">
            {[...tasks].sort((a,b)=>a.dueDate.localeCompare(b.dueDate)).slice(0,8).map((t)=>(
              <li key={t.id} className="py-2 flex justify-between gap-3 text-base">
                <span className={t.status==="fatto"?"line-through text-slate-400":"font-semibold text-slate-900"}>{t.title}</span>
                <span className="text-slate-600 shrink-0">{t.progress}% · {formatItalianDate(t.dueDate)}</span>
              </li>))}
          </ul>
        )}
      </section>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-4">
        <h3 className="text-xl font-bold text-slate-900">
          Compiti e voti delle simulazioni
        </h3>
        {stats.subjectGrades.length === 0 ? (
          <p className="text-base text-slate-600">
            Nessuna simulazione completata finora. I voti in decimi salvati
            nelle verifiche appariranno qui, collegati ai compiti.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {stats.subjectGrades.map((sg) => (
              <div
                key={sg.subjectName}
                className="rounded-2xl bg-sky-50/70 border border-sky-100 p-4 space-y-1"
              >
                <p className="text-base font-bold text-slate-900">
                  {sg.subjectName}
                </p>
                <p className="font-mono-num text-2xl font-bold text-sky-700">
                  Media {sg.average} / 10
                </p>
                <p className="text-sm text-slate-600 font-mono-num">
                  {sg.count} {sg.count === 1 ? "verifica" : "verifiche"} ·
                  Ultimo voto: {sg.latestScore}
                </p>
              </div>
            ))}
          </div>
        )}

        {stats.gradeHistory.length > 0 && (
          <div className="pt-3 border-t border-sky-100">
            <h4 className="text-base font-bold text-slate-800 mb-3">
              Storico voti salvati
            </h4>
            <ul className="divide-y divide-sky-100">
              {stats.gradeHistory.map((g) => (
                <li
                  key={g.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-base font-semibold text-slate-900">
                      {g.subjectName} — {g.topic}
                    </p>
                    <p className="text-sm text-slate-500">
                      {formatItalianDate(g.examDate)}
                    </p>
                  </div>
                  <span className="font-mono-num text-lg font-bold text-sky-800 shrink-0">
                    {g.scoreTenths} / 10
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-3">
        <h3 className="text-xl font-bold text-slate-900">
          Ultime sessioni registrate
        </h3>
        {stats.recentSessions.length === 0 ? (
          <p className="text-base text-slate-600">
            Completa una sessione del Timer per vederla registrata qui.
          </p>
        ) : (
          <ul className="divide-y divide-sky-100">
            {stats.recentSessions.map((s) => (
              <li
                key={s.id}
                className="py-2.5 flex items-center justify-between gap-3 text-base"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {s.mode === "pomodoro"
                      ? "Studio Pomodoro"
                      : s.mode === "pausa_breve"
                      ? "Pausa breve"
                      : "Pausa lunga"}
                  </span>
                  {s.subjectName && (
                    <span className="text-slate-600"> · {s.subjectName}</span>
                  )}
                  <span className="text-sm text-slate-500 block">
                    {formatItalianDate(s.studyDate)}
                  </span>
                </div>
                <span className="font-mono-num font-semibold text-sky-700 shrink-0">
                  {s.durationMinutes} min
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
