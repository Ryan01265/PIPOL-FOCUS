import React, { useRef, useState } from "react";
import { RotateCw, Sparkles, Trash2 } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import type { Flashcard, TaskItem } from "../types";

interface FlashcardViewProps {
  tasks: TaskItem[];
  flashcards: Flashcard[];
  onRefresh: () => Promise<void>;
}

export function FlashcardView({
  tasks,
  flashcards,
  onRefresh,
}: FlashcardViewProps) {
  const [filterSubject, setFilterSubject] = useState<string>("tutte");
  const [filterStatus, setFilterStatus] = useState<"tutte"|"da-ripassare"|"known"|"unknown">("tutte");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Creazione manuale o dai Compiti
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [material, setMaterial] = useState("");
  const [manualFront, setManualFront] = useState("");
  const [manualBack, setManualBack] = useState("");
  const [creationTab, setCreationTab] = useState<"ai" | "manuale">("ai");
  const [loadingGen, setLoadingGen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Scelte ottimistiche: la UI avanza subito, il salvataggio va in background.
  const [optimistic, setOptimistic] = useState<
    Record<string, "known" | "unknown">
  >({});
  const saveChains = useRef<Record<string, Promise<void>>>({});

  const withOptimistic = flashcards.map((c) => {
    const choice = optimistic[c.id];
    if (!choice || choice === c.reviewChoice) return c;
    return {
      ...c,
      reviewChoice: choice,
      knownCount: choice === "known" ? 1 : 0,
      unknownCount: choice === "unknown" ? 1 : 0,
    };
  });

  const subjectCards =
    filterSubject === "tutte"
      ? withOptimistic
      : withOptimistic.filter((c) => c.subjectName === filterSubject);
  const knownCards = subjectCards.filter((c) => c.reviewChoice === "known");
  const unknownCards = subjectCards.filter((c) => c.reviewChoice === "unknown");
  const todoCards = subjectCards.filter((c) => !c.reviewChoice);
  const visibleCards =
    filterStatus === "known" ? knownCards :
    filterStatus === "unknown" ? unknownCards :
    filterStatus === "da-ripassare" ? todoCards : subjectCards;

  const safeIndex =
    visibleCards.length > 0 ? currentIndex % visibleCards.length : 0;
  const activeCard = visibleCards[safeIndex] ?? null;

  const chosenTask = tasks.find((t) => t.id === selectedTaskId);

  function handleReview(known: boolean) {
    if (!activeCard) return;
    const card = activeCard;
    const choice = known ? "known" : "unknown";
    // Avanza subito, anche se la carta era già segnata così.
    setFlipped(false);
    const leavesList = (filterStatus === "known" && !known) || (filterStatus === "unknown" && known) || filterStatus === "da-ripassare";
    setCurrentIndex((prev) =>
      leavesList ? Math.min(prev, Math.max(visibleCards.length - 2, 0)) :
      visibleCards.length > 1 ? (prev + 1) % visibleCards.length : 0
    );
    if (card.reviewChoice === choice) return;
    setOptimistic((prev) => ({ ...prev, [card.id]: choice }));
    // Salva con calma in background, in serie per carta, con retry.
    const previous = saveChains.current[card.id] ?? Promise.resolve();
    saveChains.current[card.id] = previous.then(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await apiFetch(`/api/flashcards/${card.id}/review`, {
            method: "POST",
            body: JSON.stringify({ known }),
          });
          return;
        } catch {
          if (attempt < 2)
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      }
      // Fallito dopo i retry: rollback discreto, senza fermare l'utente.
      setOptimistic((prev) => {
        const next = { ...prev };
        if (next[card.id] === choice) delete next[card.id];
        return next;
      });
      setInfoMsg("Una risposta non si è salvata, riprova quando ripassi la carta.");
    });
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);

    if (!selectedTaskId) {
      setError("Seleziona prima un compito dai tuoi Compiti.");
      return;
    }

    setLoadingGen(true);
    try {
      const res = await apiFetch<{ flashcards: Flashcard[] }>(
        "/api/flashcards/generate",
        {
          method: "POST",
          body: JSON.stringify({
            taskId: selectedTaskId,
            material: material.trim(),
          }),
        }
      );
      setInfoMsg(
        `Create ${res.flashcards.length} flashcard per ${
          chosenTask?.title ?? "il compito"
        }.`
      );
      setMaterial("");
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Errore nella generazione delle flashcard."
      );
    } finally {
      setLoadingGen(false);
    }
  }

  async function handleManualAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    if (!manualFront.trim() || !manualBack.trim()) {
      setError("Inserisci sia la domanda (fronte) che la risposta (retro).");
      return;
    }

    await apiFetch("/api/flashcards", {
      method: "POST",
      body: JSON.stringify({
        taskId: selectedTaskId || null,
        subjectName: chosenTask?.title || "Generale",
        front: manualFront.trim(),
        back: manualBack.trim(),
      }),
    });
    setManualFront("");
    setManualBack("");
    setInfoMsg("Flashcard salvata nel tuo mazzo.");
    await onRefresh();
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/flashcards/${id}`, { method: "DELETE" });
    setConfirmDeleteId(null);
    setFlipped(false);
    await onRefresh();
  }

  const subjectNames = Array.from(
    new Set(flashcards.map((f) => f.subjectName))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Flashcard
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Ripassa i concetti chiave dei compiti girando le carte e segnando
            cosa sai già.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="fc-filter" className="text-sm font-semibold text-slate-700">
            Compito:
          </label>
          <select
            id="fc-filter"
            value={filterSubject}
            onChange={(e) => {
              setFilterSubject(e.target.value);
              setCurrentIndex(0);
              setFlipped(false);
            }}
            className="min-h-[42px] px-3.5 rounded-xl border border-sky-200 bg-white text-base text-slate-900"
          >
            <option value="tutte">Tutte ({flashcards.length})</option>
            {subjectNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="tablist" aria-label="Liste flashcard">
        {([
          ["tutte", `Tutte (${subjectCards.length})`],
          ["da-ripassare", `Da ripassare (${todoCards.length})`],
          ["known", `So (${knownCards.length})`],
          ["unknown", `Non so (${unknownCards.length})`],
        ] as const).map(([value,label]) => (
          <button key={value} type="button" role="tab" aria-selected={filterStatus===value}
            onClick={() => { setFilterStatus(value); setCurrentIndex(0); setFlipped(false); }}
            className={`min-h-[46px] px-3 rounded-2xl border text-base font-bold cursor-pointer ${filterStatus===value ? "bg-sky-600 border-sky-600 text-white" : "bg-white border-sky-200 text-slate-800"}`}>
            {label}
          </button>
        ))}
      </div>

      {activeCard ? (
        <section className="bg-white rounded-3xl border border-sky-100 p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>
              {activeCard.subjectName}
              {activeCard.topicTitle ? ` · ${activeCard.topicTitle}` : ""}
            </span>
            <span className="font-mono-num">
              Carta {safeIndex + 1} di {visibleCards.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="fc-scene w-full text-center cursor-pointer"
            aria-label="Gira la carta"
          >
            <span key={activeCard.id} className={`fc-inner block min-h-[220px] ${flipped ? "flipped" : ""}`}>
              <span className="fc-face min-h-[220px] rounded-2xl border border-sky-200 bg-sky-50/50 p-6 sm:p-8 flex flex-col items-center justify-center">
                <span className="text-xs font-bold tracking-wide text-sky-700 mb-3">Domanda</span>
                <span className="text-xl sm:text-2xl font-bold text-slate-900 leading-relaxed max-w-2xl">{activeCard.front}</span>
                <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700">
                  <RotateCw className="w-4 h-4" aria-hidden="true" />
                  <span>Tocca per girare la carta</span>
                </span>
              </span>
              <span className="fc-face fc-back min-h-[220px] rounded-2xl border border-sky-300 bg-sky-100/70 p-6 sm:p-8 flex flex-col items-center justify-center">
                <span className="text-xs font-bold tracking-wide text-sky-700 mb-3">Risposta</span>
                <span className="text-xl sm:text-2xl font-bold text-slate-900 leading-relaxed max-w-2xl">{activeCard.back}</span>
                <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700">
                  <RotateCw className="w-4 h-4" aria-hidden="true" />
                  <span>Tocca per girare la carta</span>
                </span>
              </span>
            </span>
          </button>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleReview(false)}
              className="min-h-[50px] px-5 py-3 rounded-2xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-base font-bold transition-colors cursor-pointer"
            >
              {`Non so (${unknownCards.length})${activeCard.reviewChoice==="unknown" ? " ✓" : ""}`}
            </button>
            <button
              type="button"
              onClick={() => handleReview(true)}
              className="min-h-[50px] px-5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-base font-bold transition-colors cursor-pointer"
            >
              {`So (${knownCards.length})${activeCard.reviewChoice==="known" ? " ✓" : ""}`}
            </button>
          </div>
        </section>
      ) : (
        <div className="bg-white rounded-3xl border border-sky-100 p-8 text-center">
          <p className="text-lg font-semibold text-slate-800">
            {filterStatus==="known" ? "Nessuna carta nella lista So" : filterStatus==="unknown" ? "Nessuna carta nella lista Non so" : filterStatus==="da-ripassare" ? "Nessuna carta da ripassare" : "Nessuna flashcard disponibile"}
          </p>
          <p className="text-base text-slate-600 mt-1">
            Genera carte automaticamente dai tuoi Compiti o creane una a mano
            qui sotto.
          </p>
        </div>
      )}

      <section className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-900">
            Crea nuove flashcard
          </h3>
          <div className="grid grid-cols-2 gap-1 p-1 bg-sky-50 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setCreationTab("ai")}
              className={`min-h-[38px] px-4 rounded-lg text-sm font-semibold cursor-pointer ${
                creationTab === "ai"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600"
              }`}
            >
              Dai Compiti
            </button>
            <button
              type="button"
              onClick={() => setCreationTab("manuale")}
              className={`min-h-[38px] px-4 rounded-lg text-sm font-semibold cursor-pointer ${
                creationTab === "manuale"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600"
              }`}
            >
              Manuale
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3">
          <div>
            <label
              htmlFor="fc-subject"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Compito (dai Compiti)
            </label>
            <select
              id="fc-subject"
              value={selectedTaskId}
              onChange={(e) => {
                setSelectedTaskId(e.target.value);
                              }}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900"
            >
              <option value="">Scegli un compito...</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

        </div>

        {creationTab === "ai" ? (
          <form onSubmit={handleGenerate} className="space-y-4">
            <textarea
              rows={3}
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              placeholder="Facoltativo: incolla qui appunti o definizioni specifiche da trasformare in flashcard..."
              className="w-full p-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
            />
            <button
              type="submit"
              disabled={loadingGen}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-5 h-5" aria-hidden="true" />
              <span>
                {loadingGen
                  ? "Generazione in corso..."
                  : "Genera flashcard dal compito"}
              </span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleManualAdd} className="space-y-3">
            <input
              type="text"
              value={manualFront}
              onChange={(e) => setManualFront(e.target.value)}
              placeholder="Fronte (domanda o termine)"
              className="w-full min-h-[46px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900"
            />
            <textarea
              rows={2}
              value={manualBack}
              onChange={(e) => setManualBack(e.target.value)}
              placeholder="Retro (risposta o spiegazione)"
              className="w-full p-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900"
            />
            <button
              type="submit"
              className="min-h-[46px] px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-base font-semibold cursor-pointer"
            >
              Salva flashcard
            </button>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            {error}
          </div>
        )}
        {infoMsg && (
          <div
            role="status"
            className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-900"
          >
            {infoMsg}
          </div>
        )}
      </section>

      {visibleCards.length > 0 && (
        <section className="bg-white rounded-3xl border border-sky-100 p-5 sm:p-6 space-y-3">
          <h3 className="text-lg font-bold text-slate-900">
            {filterStatus==="known" ? "Lista So" : filterStatus==="unknown" ? "Lista Non so" : filterStatus==="da-ripassare" ? "Lista da ripassare" : "Elenco carte"} ({visibleCards.length})
          </h3>
          <ul className="divide-y divide-sky-100">
            {visibleCards.map((card, idx) => (
              <li
                key={card.id}
                className="py-3 flex items-start justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => {
                    setCurrentIndex(idx);
                    setFlipped(false);
                    window.scrollTo({ top: 0 });
                  }}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <p className="text-base font-semibold text-slate-900">
                    {card.front}
                  </p>
                  <p className="text-sm text-slate-600 mt-0.5">{card.back}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {card.subjectName}
                    {card.topicTitle ? ` · ${card.topicTitle}` : ""} · {card.reviewChoice==="known" ? "So ✓" : card.reviewChoice==="unknown" ? "Non so ✓" : "Da ripassare"}
                  </p>
                </button>
                {confirmDeleteId === card.id ? (
                  <span className="flex flex-col sm:flex-row gap-1 shrink-0">
                    <button type="button" onClick={() => handleDelete(card.id)} className="min-h-[40px] px-3 rounded-lg bg-red-600 text-white text-sm font-bold cursor-pointer">Sì, elimina</button>
                    <button type="button" onClick={() => setConfirmDeleteId(null)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold cursor-pointer">Annulla</button>
                  </span>
                ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(card.id)}
                  className="min-h-[40px] px-2 rounded-lg text-red-700 text-sm font-semibold inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                  aria-label="Elimina flashcard"
                >
                  <Trash2 className="w-4 h-4" /> Elimina
                </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
