import { apiFetch } from "./api";

const MIGRATION_DONE_PREFIX = "pipol_focus_migrated_v2_";

function safeParseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Controlla se nel browser esistono dati locali della precedente versione di Pipol Focus
 * in localStorage e li importa una sola volta nell'account sul database server.
 */
export async function migrateLegacyLocalStorageIfPresent(
  userId: string,
  alreadyImportedOnServer: boolean
): Promise<number> {
  if (alreadyImportedOnServer) return 0;

  const markerKey = `${MIGRATION_DONE_PREFIX}${userId}`;
  try {
    if (window.localStorage.getItem(markerKey) === "1") {
      return 0;
    }
  } catch {
    return 0;
  }

  let subjects: unknown[] = [];
  let tasks: unknown[] = [];
  let notes: unknown[] = [];
  let flashcards: unknown[] = [];
  let plannerSessions: unknown[] = [];
  let studySessions: unknown[] = [];

  try {
    // Controlla contenitore unico della vecchia app
    const combinedKeys = ["pipol_focus_data", "pipolFocus", "pipol_data", "pipolFocusData"];
    for (const key of combinedKeys) {
      const parsed = safeParseJson(window.localStorage.getItem(key));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.subjects)) subjects = subjects.concat(obj.subjects);
        if (Array.isArray(obj.programmi)) subjects = subjects.concat(obj.programmi);
        if (Array.isArray(obj.tasks)) tasks = tasks.concat(obj.tasks);
        if (Array.isArray(obj.compiti)) tasks = tasks.concat(obj.compiti);
        if (Array.isArray(obj.notes)) notes = notes.concat(obj.notes);
        if (Array.isArray(obj.note)) notes = notes.concat(obj.note);
        if (Array.isArray(obj.flashcards)) flashcards = flashcards.concat(obj.flashcards);
        if (Array.isArray(obj.planner)) plannerSessions = plannerSessions.concat(obj.planner);
        if (Array.isArray(obj.plannerSessions)) plannerSessions = plannerSessions.concat(obj.plannerSessions);
        if (Array.isArray(obj.studySessions)) studySessions = studySessions.concat(obj.studySessions);
      }
    }

    // Controlla chiavi separate comuni della vecchia versione
    const tryArray = (keys: string[]) => {
      const acc: unknown[] = [];
      for (const k of keys) {
        const parsed = safeParseJson(window.localStorage.getItem(k));
        if (Array.isArray(parsed)) acc.push(...parsed);
      }
      return acc;
    };

    subjects = subjects.concat(
      tryArray(["pipol_subjects", "pipol_programmi", "pipol-subjects", "pipol_focus_subjects"])
    );
    tasks = tasks.concat(
      tryArray(["pipol_tasks", "pipol_compiti", "pipol-tasks", "pipol_focus_tasks"])
    );
    notes = notes.concat(
      tryArray(["pipol_notes", "pipol_note", "pipol-notes", "pipol_focus_notes"])
    );
    flashcards = flashcards.concat(
      tryArray(["pipol_flashcards", "pipol-flashcards", "pipol_focus_flashcards"])
    );
    plannerSessions = plannerSessions.concat(
      tryArray(["pipol_planner", "pipol_settimana", "pipol-planner", "pipol_focus_planner"])
    );
    studySessions = studySessions.concat(
      tryArray(["pipol_stats", "pipol_sessions", "pipol_study_sessions", "pipol_focus_stats"])
    );
  } catch {
    return 0;
  }

  const hasAny =
    subjects.length > 0 ||
    tasks.length > 0 ||
    notes.length > 0 ||
    flashcards.length > 0 ||
    plannerSessions.length > 0 ||
    studySessions.length > 0;

  if (!hasAny) {
    // Segna comunque completato lato server in modo da non bloccare futuri controlli
    try {
      await apiFetch("/api/account/import-legacy", {
        method: "POST",
        body: JSON.stringify({}),
      });
      window.localStorage.setItem(markerKey, "1");
    } catch {
      // Ignora silenziosamente se non ci sono dati da migrare
    }
    return 0;
  }

  const res = await apiFetch<{ imported: boolean; importedCount?: number }>(
    "/api/account/import-legacy",
    {
      method: "POST",
      body: JSON.stringify({
        subjects,
        tasks,
        notes,
        flashcards,
        plannerSessions,
        studySessions,
      }),
    }
  );

  try {
    window.localStorage.setItem(markerKey, "1");
  } catch {
    // Ignora errori quota localStorage
  }

  return res.importedCount ?? 0;
}
