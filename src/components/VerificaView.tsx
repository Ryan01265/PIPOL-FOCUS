import React, { useEffect, useRef, useState } from "react";
import { apiFetch, ApiError, formatItalianDate } from "../lib/api";
import type { ExamItem, TaskItem } from "../types";

function ExamCountdown({ initialSeconds }: { initialSeconds: number }) {
  const [left, setLeft] = useState(initialSeconds);
  useEffect(() => {
    const end = Date.now() + initialSeconds * 1000;
    const t = window.setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(t);
  }, [initialSeconds]);
  return <>{String(Math.floor(left/60)).padStart(2,"0")}:{String(left%60).padStart(2,"0")}</>;
}
interface VerificaViewProps {
  tasks: TaskItem[];
  exams: ExamItem[];
  mondayResetNotice: boolean;
  onGoToCompiti: () => void;
  onRefresh: () => Promise<void>;
}

/**
 * Sezione Verifica:
 * - Nessuna icona decorativa
 * - Nessun pallino colorato
 * - Solo etichette testuali
 * - Pulsante "Elimina" scritto per esteso
 */
export function VerificaView({
  tasks,
  exams,
  mondayResetNotice,
  onGoToCompiti,
  onRefresh,
}: VerificaViewProps) {
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [promptText, setPromptText] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Stato simulazione attiva
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [initialSeconds, setInitialSeconds] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const startedAtRef = useRef<number>(0);

  const activeExam = exams.find((ex) => ex.id === activeExamId) ?? null;


  function startSimulation(exam: ExamItem) {
    setError(null);
    setActiveExamId(exam.id);
    setAnswers(exam.answers ?? {});
    setInitialSeconds(exam.durationSeconds || 900);
    startedAtRef.current = Date.now();
  }

  async function handleGenerateExam(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedTaskId) {
      setError("Tocca uno dei compiti creati in Compiti prima di continuare.");
      return;
    }
    if (promptText.trim().length < 20) {
      setError(
        "Scrivi giorno della verifica, argomento, formato delle domande e incolla il materiale di studio."
      );
      return;
    }

    setGenerating(true);
    try {
      const res = await apiFetch<{ exam: ExamItem }>("/api/exams/generate", {
        method: "POST",
        body: JSON.stringify({
          taskId: selectedTaskId,
          promptText: promptText.trim(),
        }),
      });
      setPromptText("");
      await onRefresh();
      startSimulation(res.exam);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Errore nella generazione della verifica."
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleSubmitExam() {
    if (!activeExam) return;
    setError(null);
    setSubmitting(true);
    try {
      const elapsedSeconds = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );
      await apiFetch(`/api/exams/${activeExam.id}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers, elapsedSeconds }),
      });
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Errore durante la correzione della verifica."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteExam(examId: string) {
    setConfirmDeleteId(null);
    if (activeExamId === examId) {
      setActiveExamId(null);
    }
    await apiFetch(`/api/exams/${examId}`, { method: "DELETE" });
    await onRefresh();
  }


  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
          Verifica
        </h2>
        <p className="text-base text-slate-600 mt-1">
          Simulazione di verifica dal tuo materiale di studio. Seleziona
          il compito tra i Compiti: i voti restano salvati.
        </p>
      </div>

      {mondayResetNotice && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-base font-medium text-sky-900">
          Nuova settimana: i compiti e i voti delle verifiche restano
          salvati nel tuo account.
        </div>
      )}

      {activeExam ? (
        <section className="bg-white rounded-3xl border border-sky-200 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-sky-100">
            <div>
              <p className="text-sm font-semibold text-sky-800">
                {activeExam.subjectName} · Data verifica:{" "}
                {formatItalianDate(activeExam.examDate)}
              </p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">
                {activeExam.topic}
              </h3>
              <p className="text-sm text-slate-600 mt-1">
                {activeExam.formatDesc}
              </p>
            </div>

            <div className="flex items-center gap-3 self-start sm:self-auto">
              {activeExam.status === "programmata" ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-right">
                  <p className="text-xs font-semibold text-slate-600">
                    Tempo rimasto
                  </p>
                  <p className="font-mono-num text-xl font-bold text-slate-900">
                    <ExamCountdown key={activeExam.id} initialSeconds={initialSeconds} />
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-sky-300 bg-sky-50 px-5 py-2.5 text-right">
                  <p className="text-xs font-semibold text-slate-600">
                    Voto finale
                  </p>
                  <p className="font-mono-num text-2xl font-bold text-sky-800">
                    {activeExam.scoreTenths} / 10
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setActiveExamId(null)}
                className="min-h-[44px] px-4 rounded-xl border border-sky-200 bg-white hover:bg-sky-50 text-sm font-semibold text-slate-800 cursor-pointer"
              >
                Torna alla lista
              </button>
            </div>
          </div>

          {activeExam.status === "programmata" ? (
            <div className="space-y-6">
              {activeExam.questions.map((q, index) => (
                <div
                  key={q.id}
                  className="rounded-2xl border border-sky-100 bg-sky-50/40 p-5 space-y-4"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-sky-800">
                      Domanda {index + 1} di {activeExam.questions.length}
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      {q.type === "scelta_multipla"
                        ? "Scelta multipla"
                        : q.type === "vero_falso"
                        ? "Vero o falso"
                        : "Risposta aperta"}
                    </span>
                  </div>
                  <p className="text-lg font-semibold text-slate-900 leading-relaxed">
                    {q.prompt}
                  </p>

                  {q.type === "aperta" ? (
                    <textarea
                      rows={3}
                      value={answers[q.id] || ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder="Scrivi qui la tua risposta..."
                      className="w-full p-4 rounded-xl border border-sky-200 bg-white text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5">
                      {q.options.map((opt) => {
                        const selected = answers[q.id] === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                            }
                            className={`min-h-[48px] px-4 py-3 rounded-xl border text-left text-base font-medium transition-colors cursor-pointer ${
                              selected
                                ? "bg-sky-600 border-sky-600 text-white font-semibold"
                                : "bg-white border-sky-200 text-slate-800 hover:bg-sky-50"
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-base font-medium text-red-800"
                >
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitExam}
                  className="min-h-[52px] px-8 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-bold cursor-pointer"
                >
                  {submitting
                    ? "Correzione in corso..."
                    : "Consegna verifica e correggi"}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-5">
                <p className="text-lg font-bold text-slate-900">
                  Correzione completa · Voto salvato per{" "}
                  {activeExam.subjectName}: {activeExam.scoreTenths} / 10
                </p>
                <p className="text-sm text-slate-600 mt-1">
                  Tempo impiegato:{" "}
                  <span className="font-mono-num">
                    {Math.floor(activeExam.elapsedSeconds / 60)} min{" "}
                    {activeExam.elapsedSeconds % 60} sec
                  </span>
                </p>
              </div>

              {activeExam.questions.map((q, index) => {
                const corr = activeExam.corrections?.find(
                  (c) => c.questionId === q.id
                );
                return (
                  <div
                    key={q.id}
                    className={`rounded-2xl border p-5 space-y-2.5 ${
                      corr?.isCorrect
                        ? "border-emerald-200 bg-emerald-50/40"
                        : "border-red-200 bg-red-50/40"
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold text-slate-800">
                        Domanda {index + 1}
                      </span>
                      <span
                        className={`text-sm font-bold ${
                          corr?.isCorrect ? "text-emerald-800" : "text-red-800"
                        }`}
                      >
                        {corr?.isCorrect ? "Corretta" : "Da rivedere"}
                      </span>
                    </div>
                    <p className="text-base font-semibold text-slate-900">
                      {q.prompt}
                    </p>
                    <p className="text-base text-slate-800">
                      La tua risposta: <strong>{corr?.userAnswer}</strong>
                    </p>
                    <p className="text-base text-slate-800">
                      Risposta corretta: <strong>{corr?.correctAnswer}</strong>
                    </p>
                    <p className="text-sm text-slate-700 leading-relaxed pt-1">
                      Spiegazione: {corr?.feedback || q.explanation}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="bg-white rounded-3xl border border-sky-100 p-6 sm:p-8 space-y-5">
            <h3 className="text-xl font-bold text-slate-900">
              Prepara una nuova verifica
            </h3>

            {tasks.length === 0 ? (
              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-6 space-y-4">
                <p className="text-base font-semibold text-slate-900">
                  Non hai ancora nessun compito in Compiti.
                </p>
                <p className="text-base text-slate-700">
                  Per preparare una verifica, crea prima almeno un compito
                  nella sezione Compiti, poi torna qui per selezionarlo.
                </p>
                <button
                  type="button"
                  onClick={onGoToCompiti}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-base font-semibold cursor-pointer"
                >
                  Vai a Compiti
                </button>
              </div>
            ) : (
              <form onSubmit={handleGenerateExam} className="space-y-5">
                <div>
                  <p className="text-base font-semibold text-slate-800 mb-3">
                    1. Tocca il compito della verifica, selezionandolo tra i Compiti
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {tasks.map((task) => {
                      const selected = selectedTaskId === task.id;
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => setSelectedTaskId(task.id)}
                          className={`min-h-[46px] px-5 py-2.5 rounded-xl border text-base font-semibold transition-colors cursor-pointer ${
                            selected
                              ? "bg-sky-600 border-sky-600 text-white"
                              : "bg-sky-50/60 border-sky-200 text-slate-900 hover:bg-sky-100"
                          }`}
                        >
                          {task.title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="verifica-prompt"
                    className="block text-base font-semibold text-slate-800 mb-2"
                  >
                    2. Scrivi giorno della verifica, argomento, formato e incolla
                    il materiale di studio
                  </label>
                  <textarea
                    id="verifica-prompt"
                    rows={7}
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    placeholder="Esempio: Verifica venerdì 18 dicembre sulla Rivoluzione francese. Formato: 10 domande, 6 a scelta multipla + 4 vero/falso. Materiale di studio: [incolla qui appunti, riassunti o testo del libro]..."
                    className="w-full p-4 rounded-2xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-base font-medium text-red-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={generating}
                  className="min-h-[52px] px-7 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-bold cursor-pointer"
                >
                  {generating
                    ? "Creazione simulazione in corso..."
                    : "Registra nel calendario e crea simulazione"}
                </button>
              </form>
            )}
          </section>

          <section className="space-y-4">
            <h3 className="text-xl font-bold text-slate-900">
              Verifiche e simulazioni salvate
            </h3>

            {exams.length === 0 ? (
              <div className="bg-white rounded-3xl border border-sky-100 p-6 text-base text-slate-600">
                Nessuna verifica ancora generata. Quando crei una simulazione,
                viene registrata nel calendario settimanale e salvata qui.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {exams.map((exam) => (
                  <article
                    key={exam.id}
                    className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <p className="text-sm font-semibold text-slate-600">
                        {exam.subjectName} · {formatItalianDate(exam.examDate)}{" "}
                        ·{" "}
                        {exam.status === "completata"
                          ? "Completata"
                          : "Da svolgere"}
                      </p>
                      <h4 className="text-xl font-bold text-slate-900">
                        {exam.topic}
                      </h4>
                      <p className="text-sm text-slate-600">
                        {exam.formatDesc}
                      </p>
                      {exam.status === "completata" &&
                        exam.scoreTenths !== null && (
                          <p className="text-lg font-bold text-sky-800 font-mono-num pt-1">
                            Voto: {exam.scoreTenths} / 10
                          </p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => startSimulation(exam)}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        {exam.status === "completata"
                          ? "Rivedi correzione"
                          : "Avvia simulazione"}
                      </button>
                      {confirmDeleteId === exam.id ? (
                        <>
                          <span className="text-sm font-semibold text-red-800">Eliminare verifica e voto?</span>
                          <button type="button" onClick={() => handleDeleteExam(exam.id)} className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer">Sì, elimina</button>
                          <button type="button" onClick={() => setConfirmDeleteId(null)} className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold cursor-pointer">Annulla</button>
                        </>
                      ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(exam.id)}
                        className="min-h-[44px] px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-sm font-semibold cursor-pointer"
                      >
                        Elimina
                      </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
