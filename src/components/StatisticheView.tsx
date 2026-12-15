import { useEffect, useState } from "react";
import { apiFetch, formatItalianDate, getTodayRomeISO } from "../lib/api";
import type { StatsData, TaskItem } from "../types";


function WeekRecap() {
  const [data,setData]=useState<any>(null); const [err,setErr]=useState("");
  const today=getTodayRomeISO(); const isSunday=new Date(today+"T12:00:00Z").getUTCDay()===0;
  useEffect(()=>{ if(isSunday) apiFetch("/api/week-recap").then(setData).catch(()=>setErr("Week Recap non disponibile ora.")); },[isSunday]);
  if(!isSunday) return null;
  const month=Number(today.slice(5,7));
  const season=month===12||month<=2?{e:"❄️",label:"Week Recap invernale",cls:"from-sky-100 to-indigo-100"}:month<=5?{e:"🌸",label:"Week Recap primaverile",cls:"from-pink-100 to-emerald-100"}:month<=8?{e:"☀️",label:"Week Recap estivo",cls:"from-amber-100 to-sky-100"}:{e:"🍂",label:"Week Recap autunnale",cls:"from-orange-100 to-amber-100"};
  return <section className={`relative overflow-hidden rounded-3xl border border-sky-100 bg-gradient-to-br ${season.cls} p-6`}>
    <div aria-hidden className="pointer-events-none absolute inset-0 text-2xl opacity-70"><span className="absolute left-4 top-3 ">{season.e}</span><span className="absolute right-8 top-6 ">{season.e}</span><span className="absolute right-20 bottom-4 ">{season.e}</span></div>
    <div className="relative"><h3 className="text-2xl font-bold text-slate-900">{season.e} {season.label}</h3><p className="text-sm text-slate-600">Solo per oggi, domenica: la tua settimana in breve.</p>
    {err&&<p className="mt-3 text-base">{err}</p>}{!data&&!err&&<p className="mt-3 text-base">Genero il recap della settimana…</p>}
    {data&&<><p className="mt-4 text-base leading-relaxed text-slate-800">{data.text}</p>
    <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[["Sessioni",data.metrics.sessions],["Minuti totali",data.metrics.totalMinutes],["Media al giorno",data.metrics.averageDailyMinutes+" min"],["Giorni attivi",data.metrics.activeDays]].map(([k,v])=><div key={k} className="rounded-2xl bg-white/80 p-3"><p className="text-xs font-semibold text-slate-600">{k}</p><p className="text-xl font-bold">{v}</p></div>)}
    </div>
    {data.metrics.topSubjects.length>0&&<p className="mt-3 text-base"><strong>Più studiate:</strong> {data.metrics.topSubjects.map((x:any)=>`${x.name} (${x.minutes} min)`).join(" · ")}</p>}
    {data.metrics.gradesCount>0&&<p className="mt-1 text-base"><strong>Verifiche:</strong> {data.metrics.gradesCount} · media {data.metrics.averageGrade}/10 · migliore {data.metrics.bestGrade}/10</p>}
    </>}</div></section>;
}

interface StatisticheViewProps {
  stats: StatsData | null;
  tasks: TaskItem[];
}

export function StatisticheView({ stats, tasks, onRefresh }: StatisticheViewProps & { onRefresh?: () => Promise<void> }) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [manualSubject, setManualSubject] = useState("");
  const [manualMinutes, setManualMinutes] = useState("25");
  const [manualSaving, setManualSaving] = useState(false);
  const [manualMessage, setManualMessage] = useState("");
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

      <WeekRecap />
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

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-4">
        <h3 className="text-xl font-bold text-slate-900">Aggiungi sessione manuale</h3>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-3 items-end">
          <label className="text-sm font-semibold text-slate-700">Materia / compito
            <select aria-label="Materia o compito della sessione manuale" value={manualSubject} onChange={(e)=>setManualSubject(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-xl border border-sky-200 bg-sky-50/50 px-3 font-semibold text-slate-900">
              <option value="">Studio generale</option>
              {tasks.map(t=><option key={t.id} value={t.title}>{t.title}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">Minuti
            <input aria-label="Minuti della sessione manuale" type="number" min="1" max="180" inputMode="numeric" value={manualMinutes} onChange={(e)=>setManualMinutes(e.target.value)} className="mt-1 w-full min-h-[44px] rounded-xl border border-sky-200 bg-sky-50/50 px-3 font-semibold text-slate-900" />
          </label>
          <button type="button" disabled={manualSaving} onClick={async()=>{
            const durationMinutes=Math.round(Number(manualMinutes));
            if(!Number.isFinite(durationMinutes)||durationMinutes<1||durationMinutes>180){setManualMessage("Inserisci minuti da 1 a 180.");return;}
            setManualSaving(true); setManualMessage("");
            try{
              await apiFetch("/api/study-sessions",{method:"POST",body:JSON.stringify({mode:"pomodoro",durationMinutes,subjectName:manualSubject})});
              setManualMessage(`Sessione salvata: ${manualSubject||"Studio generale"} · ${durationMinutes} min.`);
              await onRefresh?.();
            }catch{setManualMessage("Salvataggio non riuscito, riprova.");}
            finally{setManualSaving(false);}
          }} className="min-h-[44px] px-5 rounded-xl bg-sky-600 text-white font-bold disabled:opacity-60">{manualSaving?"Salvo…":"Salva sessione"}</button>
        </div>
        {manualMessage&&<p className="text-sm font-semibold text-slate-700">{manualMessage}</p>}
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
                  <span className="font-semibold text-slate-900">Studio</span>
                    <select aria-label="Materia della sessione registrata" value={s.subjectName || ""} onChange={async(e)=>{await apiFetch(`/api/study-sessions/${s.id}`,{method:"PATCH",body:JSON.stringify({subjectName:e.target.value})}); await onRefresh?.();}} className="ml-2 min-h-[40px] max-w-[220px] rounded-xl border border-sky-200 bg-sky-50/50 px-2 font-semibold text-slate-900"><option value="">Studio generale</option>{tasks.map(t=><option key={t.id} value={t.title}>{t.title}</option>)}{s.subjectName && !tasks.some(t=>t.title===s.subjectName) && <option value={s.subjectName}>{s.subjectName}</option>}</select>

                  <span className="text-sm text-slate-500 block">
                    {formatItalianDate(s.studyDate)}
                  </span>
                </div>
                <span className="font-mono-num font-semibold text-sky-700 shrink-0">
                  {s.durationMinutes} min
                </span>
                {confirmDeleteId === s.id ? (
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-semibold text-red-800">Eliminare record?</span>
                    <button type="button" onClick={async()=>{await apiFetch(`/api/study-sessions/${s.id}`,{method:"DELETE"}); setConfirmDeleteId(null); await onRefresh?.();}} className="min-h-[40px] px-3 rounded-xl bg-red-600 text-white font-semibold">Sì, elimina</button>
                    <button type="button" onClick={()=>setConfirmDeleteId(null)} className="min-h-[40px] px-3 rounded-xl border border-slate-200 font-semibold">Annulla</button>
                  </span>
                ) : (
                  <button type="button" onClick={()=>setConfirmDeleteId(s.id)} className="min-h-[40px] px-3 rounded-xl border border-red-200 text-red-700 font-semibold shrink-0">Elimina record</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
