import React, { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import type { NoteItem, TaskItem } from "../types";

interface NoteViewProps {
  notes: NoteItem[];
  tasks: TaskItem[];
  onRefresh: () => Promise<void>;
}

export function NoteView({ notes, tasks, onRefresh }: NoteViewProps) {
  const [title, setTitle] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [editContent, setEditContent] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim() && !content.trim()) {
      setError("Scrivi almeno un titolo o il testo dell'appunto.");
      return;
    }
    try {
      await apiFetch("/api/notes", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          subjectName: subjectName.trim(),
          content: content.trim(),
        }),
      });
      setTitle("");
      setSubjectName("");
      setContent("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Errore salvataggio appunto.");
    }
  }

  async function handleSaveEdit(id: string) {
    await apiFetch(`/api/notes/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: editTitle.trim(),
        subjectName: editSubject.trim(),
        content: editContent,
      }),
    });
    setEditingId(null);
    await onRefresh();
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/notes/${id}`, { method: "DELETE" });
    await onRefresh();
  }

  const filtered = notes.filter((n) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q) ||
      n.subjectName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Appunti
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Appunti rapidi salvati nel tuo account su tutti i dispositivi.
          </p>
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cerca negli appunti..."
          className="min-h-[44px] sm:w-64 px-4 rounded-xl border border-sky-200 bg-white text-base text-slate-900 placeholder:text-slate-400"
        />
      </div>

      <form
        onSubmit={handleCreate}
        className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titolo dell'appunto"
            className="min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900"
          />
          <div>
            <input
              type="text"
              list="notes-subjects-list"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="Compito collegato (facoltativo)"
              className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900"
            />
            <datalist id="notes-subjects-list">
              {tasks.map((t) => (
                <option key={t.id} value={t.title} />
              ))}
            </datalist>
          </div>
        </div>
        <textarea
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Scrivi qui il tuo appunto rapido..."
          className="w-full p-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
        />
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
          className="min-h-[48px] px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-base font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />
          <span>Salva appunto</span>
        </button>
      </form>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-3xl border border-sky-100 p-8 text-center text-base text-slate-600">
          Nessun appunto trovato.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((note) => (
            <article
              key={note.id}
              className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 space-y-3"
            >
              {editingId === note.id ? (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-sky-300 text-base font-bold"
                  />
                  <input
                    type="text"
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    placeholder="Compito collegato"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-sky-200 text-sm"
                  />
                  <textarea
                    rows={4}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="w-full p-3.5 rounded-xl border border-sky-200 text-base"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(note.id)}
                      className="min-h-[42px] px-4 rounded-xl bg-sky-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>Salva</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[42px] px-4 rounded-xl border border-sky-200 text-slate-700 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>Annulla</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {note.subjectName && (
                        <p className="text-xs font-semibold text-sky-700">
                          {note.subjectName}
                        </p>
                      )}
                      <h3 className="text-xl font-bold text-slate-900">
                        {note.title}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(note.id);
                          setEditTitle(note.title);
                          setEditSubject(note.subjectName);
                          setEditContent(note.content);
                        }}
                        className="min-h-[40px] min-w-[40px] rounded-lg text-slate-500 hover:text-sky-700 hover:bg-sky-50 inline-flex items-center justify-center cursor-pointer"
                        aria-label={`Modifica ${note.title}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(note.id)}
                        className="min-h-[40px] min-w-[40px] rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 inline-flex items-center justify-center cursor-pointer"
                        aria-label={`Elimina ${note.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-base text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {note.content}
                  </p>
                </>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
