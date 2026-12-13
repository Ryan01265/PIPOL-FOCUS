import React, { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import type { Subject, Topic } from "../types";

interface ProgrammiViewProps {
  subjects: Subject[];
  mondayResetNotice: boolean;
  onRefresh: () => Promise<void>;
}

export function ProgrammiView({
  subjects,
  mondayResetNotice,
  onRefresh,
}: ProgrammiViewProps) {
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newTopicInputs, setNewTopicInputs] = useState<Record<string, string>>(
    {}
  );
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editingSubjectName, setEditingSubjectName] = useState("");
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editingTopicTitle, setEditingTopicTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const name = newSubjectName.trim();
    if (!name) {
      setError("Scrivi il nome della materia prima di aggiungerla.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/subjects", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      setNewSubjectName("");
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore creazione materia."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSubjectName(subjectId: string) {
    setError(null);
    const name = editingSubjectName.trim();
    if (!name) {
      setError("Il nome della materia non può essere vuoto.");
      return;
    }
    await apiFetch(`/api/subjects/${subjectId}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
    setEditingSubjectId(null);
    await onRefresh();
  }

  async function handleDeleteSubject(subjectId: string) {
    await apiFetch(`/api/subjects/${subjectId}`, { method: "DELETE" });
    await onRefresh();
  }

  async function handleAddTopic(e: React.FormEvent, subjectId: string) {
    e.preventDefault();
    setError(null);
    const title = (newTopicInputs[subjectId] || "").trim();
    if (!title) {
      setError("Scrivi il titolo dell'argomento.");
      return;
    }
    await apiFetch(`/api/subjects/${subjectId}/topics`, {
      method: "POST",
      body: JSON.stringify({ title }),
    });
    setNewTopicInputs((prev) => ({ ...prev, [subjectId]: "" }));
    await onRefresh();
  }

  async function handleUpdateTopicProgress(topic: Topic, progress: number) {
    await apiFetch(`/api/topics/${topic.id}`, {
      method: "PATCH",
      body: JSON.stringify({ progress }),
    });
    await onRefresh();
  }

  async function handleSaveTopicTitle(topicId: string) {
    const title = editingTopicTitle.trim();
    if (!title) return;
    await apiFetch(`/api/topics/${topicId}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
    setEditingTopicId(null);
    await onRefresh();
  }

  async function handleDeleteTopic(topicId: string) {
    await apiFetch(`/api/topics/${topicId}`, { method: "DELETE" });
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
          Programmi
        </h2>
        <p className="text-base text-slate-600 mt-1">
          Organizza le tue materie e gli argomenti da studiare. Il progresso
          settimanale si azzera ogni lunedì.
        </p>
      </div>

      {mondayResetNotice && (
        <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-base text-sky-900 font-medium">
          Buon lunedì! Il progresso settimanale degli argomenti è stato
          azzerato per la nuova settimana (tutti i tuoi voti restano salvati).
        </div>
      )}

      <form
        onSubmit={handleAddSubject}
        className="bg-white rounded-3xl border border-sky-100 p-4 sm:p-5 flex flex-col sm:flex-row gap-3"
      >
        <input
          type="text"
          value={newSubjectName}
          onChange={(e) => setNewSubjectName(e.target.value)}
          placeholder="Nuova materia (es. Storia, Matematica, Inglese)"
          className="flex-1 min-h-[48px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
        />
        <button
          type="submit"
          disabled={busy}
          className="min-h-[48px] px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          <span>Aggiungi materia</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-base text-red-800 font-medium"
        >
          {error}
        </div>
      )}

      {subjects.length === 0 ? (
        <div className="bg-white rounded-3xl border border-sky-100 p-8 text-center">
          <p className="text-lg font-semibold text-slate-800">
            Nessuna materia ancora inserita
          </p>
          <p className="text-base text-slate-600 mt-2">
            Aggiungi la tua prima materia qui sopra per iniziare a tracciare gli
            argomenti, creare flashcard e preparare le verifiche.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {subjects.map((subject) => (
            <article
              key={subject.id}
              className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 flex flex-col gap-5"
            >
              <div className="flex items-start justify-between gap-3">
                {editingSubjectId === subject.id ? (
                  <div className="flex-1 flex items-center gap-2">
                    <input
                      type="text"
                      value={editingSubjectName}
                      onChange={(e) => setEditingSubjectName(e.target.value)}
                      className="flex-1 min-h-[44px] px-3 rounded-xl border border-sky-300 text-base font-semibold text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveSubjectName(subject.id)}
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-sky-600 text-white inline-flex items-center justify-center cursor-pointer"
                      aria-label="Salva nome materia"
                    >
                      <Check className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSubjectId(null)}
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-sky-200 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                      aria-label="Annulla modifica materia"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                ) : (
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xl font-bold text-slate-900 truncate">
                      {subject.name}
                    </h3>
                    <p className="text-sm text-slate-500 mt-0.5 font-mono-num">
                      {subject.topics.length}{" "}
                      {subject.topics.length === 1 ? "argomento" : "argomenti"}{" "}
                      · Progresso {subject.progress}%
                    </p>
                  </div>
                )}

                {editingSubjectId !== subject.id && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubjectId(subject.id);
                        setEditingSubjectName(subject.name);
                      }}
                      className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-sky-700 hover:bg-sky-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                      aria-label={`Modifica ${subject.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSubject(subject.id)}
                      className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 inline-flex items-center justify-center transition-colors cursor-pointer"
                      aria-label={`Elimina ${subject.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="w-full h-3 bg-sky-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-600 rounded-full transition-all duration-200"
                  style={{ width: `${subject.progress}%` }}
                />
              </div>

              <div className="space-y-3">
                {subject.topics.map((topic) => (
                  <div
                    key={topic.id}
                    className="rounded-2xl bg-sky-50/50 border border-sky-100 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      {editingTopicId === topic.id ? (
                        <div className="flex-1 flex items-center gap-2">
                          <input
                            type="text"
                            value={editingTopicTitle}
                            onChange={(e) =>
                              setEditingTopicTitle(e.target.value)
                            }
                            className="flex-1 min-h-[40px] px-3 rounded-lg border border-sky-300 bg-white text-base"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveTopicTitle(topic.id)}
                            className="min-h-[40px] min-w-[40px] rounded-lg bg-sky-600 text-white inline-flex items-center justify-center cursor-pointer"
                            aria-label="Salva argomento"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTopicId(null)}
                            className="min-h-[40px] min-w-[40px] rounded-lg border border-sky-200 bg-white text-slate-600 inline-flex items-center justify-center cursor-pointer"
                            aria-label="Annulla"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span
                            className={`text-base font-semibold flex-1 ${
                              topic.completed
                                ? "line-through text-slate-400"
                                : "text-slate-800"
                            }`}
                          >
                            {topic.title}
                          </span>
                          <span className="font-mono-num text-sm font-semibold text-sky-700 shrink-0">
                            {topic.progress}%
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTopicId(topic.id);
                              setEditingTopicTitle(topic.title);
                            }}
                            className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:text-sky-700 hover:bg-white inline-flex items-center justify-center cursor-pointer"
                            aria-label={`Modifica ${topic.title}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTopic(topic.id)}
                            className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:text-red-700 hover:bg-white inline-flex items-center justify-center cursor-pointer"
                            aria-label={`Elimina ${topic.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={10}
                        value={topic.progress}
                        aria-label={`Progresso per ${topic.title}`}
                        onChange={(e) =>
                          handleUpdateTopicProgress(
                            topic,
                            Number(e.target.value)
                          )
                        }
                        className="flex-1 accent-sky-600 h-2 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateTopicProgress(
                            topic,
                            topic.completed ? 0 : 100
                          )
                        }
                        className={`min-h-[38px] px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          topic.completed
                            ? "bg-sky-600 text-white"
                            : "bg-white border border-sky-200 text-slate-700 hover:bg-sky-50"
                        }`}
                      >
                        {topic.completed ? "Completato" : "Segna 100%"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => handleAddTopic(e, subject.id)}
                className="flex gap-2 pt-1"
              >
                <input
                  type="text"
                  value={newTopicInputs[subject.id] || ""}
                  onChange={(e) =>
                    setNewTopicInputs((prev) => ({
                      ...prev,
                      [subject.id]: e.target.value,
                    }))
                  }
                  placeholder="Aggiungi un argomento..."
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 rounded-xl bg-sky-100 hover:bg-sky-200 text-sky-800 text-sm font-semibold whitespace-nowrap cursor-pointer"
                >
                  Aggiungi
                </button>
              </form>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
