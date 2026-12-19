import Database from "libsql";
import fs from "node:fs";
import path from "node:path";

/**
 * Database Pipol Focus.
 * - Produzione Render: replica embedded locale sincronizzata con Turso/libSQL
 *   quando TURSO_DATABASE_URL e TURSO_AUTH_TOKEN sono presenti. Il disco
 *   effimero di Render e solo una cache: la copia persistente sta su Turso.
 * - Sviluppo/test: stesso motore libSQL su file SQLite locale, senza rete.
 */
const dbPath =
  process.env.DATABASE_PATH && process.env.DATABASE_PATH.trim() !== ""
    ? path.resolve(process.env.DATABASE_PATH.trim())
    : path.resolve(process.cwd(), "data", "pipol-focus.db");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const tursoUrl = process.env.TURSO_DATABASE_URL?.trim() || "";
const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim() || "";
if (Boolean(tursoUrl) !== Boolean(tursoAuthToken)) {
  throw new Error(
    "Configurazione Turso incompleta: imposta sia TURSO_DATABASE_URL sia TURSO_AUTH_TOKEN, oppure nessuna delle due per il test locale."
  );
}
export const DATABASE_MODE = tursoUrl ? "turso" : "locale";

const rawDb: any = tursoUrl
  ? new (Database as any)(dbPath, {
      syncUrl: tursoUrl,
      authToken: tursoAuthToken,
    })
  : new (Database as any)(dbPath);

function syncReplica(): void {
  if (!tursoUrl) return;
  rawDb.sync();
}

// Allinea subito la cache locale con la copia persistente Turso.
syncReplica();

let transactionDepth = 0;
const MUTATING_SQL = /^\s*(insert|update|delete|replace|create|alter|drop)\b/i;

function maybeSyncAfterWrite(sql: string): void {
  if (!tursoUrl || transactionDepth > 0) return;
  if (MUTATING_SQL.test(sql)) syncReplica();
}

/**
 * Facciata sincrona compatibile con le route esistenti (prepare/get/all/run/exec).
 * Dopo ogni scrittura fuori transazione sincronizza con Turso prima di rispondere;
 * a COMMIT sincronizza l'intera transazione.
 */
export const db: any = {
  prepare(sql: string) {
    const stmt = rawDb.prepare(sql);
    return {
      get: (...params: unknown[]) => stmt.get(...params),
      all: (...params: unknown[]) => stmt.all(...params),
      run: (...params: unknown[]) => {
        const result = stmt.run(...params);
        maybeSyncAfterWrite(sql);
        return result;
      },
    };
  },
  exec(sql: string) {
    const normalized = sql.trim().toUpperCase();
    const result = rawDb.exec(sql);
    if (normalized === "BEGIN") {
      transactionDepth++;
    } else if (normalized === "COMMIT") {
      transactionDepth = Math.max(0, transactionDepth - 1);
      syncReplica();
    } else if (normalized === "ROLLBACK") {
      transactionDepth = Math.max(0, transactionDepth - 1);
    } else {
      maybeSyncAfterWrite(sql);
    }
    return result;
  },
  sync: syncReplica,
};

export const DATABASE_FILE_PATH = dbPath;

// Integrita referenziale. In replica embedded il journal e gestito da libSQL:
// non forzare WAL, che non e necessario e puo non essere supportato in replica.
db.exec("PRAGMA foreign_keys = ON;");

// Sincronizzazione periodica in background per recepire eventuali scritture remote.
if (tursoUrl) {
  const timer = setInterval(() => {
    try {
      syncReplica();
    } catch (err) {
      console.error("Sincronizzazione periodica Turso fallita:", err);
    }
  }, 60_000);
  timer.unref();
}

// Schema completo del database con isolamento tramite user_id su ogni tabella utente
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    sync_token_hash TEXT,
    legacy_imported INTEGER NOT NULL DEFAULT 0,
    last_monday_reset TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS subjects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    title TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    due_date TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('compito', 'verifica')),
    status TEXT NOT NULL CHECK(status IN ('da_fare', 'fatto')),
    progress INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL CHECK(source IN ('sync', 'manuale')),
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS planner_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    session_date TEXT NOT NULL,
    title TEXT NOT NULL,
    subject_ids_json TEXT NOT NULL,
    topic_ids_json TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 25,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS flashcards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT,
    subject_name TEXT NOT NULL,
    topic_title TEXT NOT NULL DEFAULT '',
    front TEXT NOT NULL,
    back TEXT NOT NULL,
    known_count INTEGER NOT NULL DEFAULT 0,
    unknown_count INTEGER NOT NULL DEFAULT 0,
    review_choice TEXT CHECK (review_choice IN ('known','unknown')),
    last_reviewed_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject_id TEXT,
    subject_name TEXT NOT NULL,
    exam_date TEXT NOT NULL,
    topic TEXT NOT NULL,
    format_desc TEXT NOT NULL,
    material TEXT NOT NULL,
    questions_json TEXT NOT NULL,
    answers_json TEXT,
    correction_json TEXT,
    score_tenths REAL,
    duration_seconds INTEGER NOT NULL DEFAULT 900,
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('programmata', 'completata')),
    created_at TEXT NOT NULL,
    completed_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    subject_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS study_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('pomodoro', 'pausa_breve', 'pausa_lunga')),
    duration_minutes INTEGER NOT NULL,
    subject_name TEXT NOT NULL DEFAULT '',
    study_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id);
  CREATE INDEX IF NOT EXISTS idx_topics_user_subj ON topics(user_id, subject_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_user_due ON tasks(user_id, due_date);
  CREATE INDEX IF NOT EXISTS idx_planner_user_date ON planner_sessions(user_id, session_date);
  CREATE INDEX IF NOT EXISTS idx_flashcards_user ON flashcards(user_id);
  CREATE INDEX IF NOT EXISTS idx_exams_user_date ON exams(user_id, exam_date);
  CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id);
  CREATE INDEX IF NOT EXISTS idx_study_user_date ON study_sessions(user_id, study_date);
`);

// Compatibilita dati esistenti: eventuali compiti creati in passato dalla
// vecchia funzione esterna diventano compiti normali modificabili, e gli
// eventuali vecchi token vengono azzerati. Le colonne restano solo per non
// rompere database gia esistenti; nessuna logica le usa piu.
try {
  db.exec("UPDATE tasks SET source = 'manuale' WHERE source = 'sync'");
  db.exec("UPDATE users SET sync_token_hash = NULL WHERE sync_token_hash IS NOT NULL");
} catch {
  // Database nuovi senza colonne legacy: nessuna azione necessaria.
}

// Una flashcard vale un solo So oppure un solo Non so: normalizza conteggi vecchi.
const fcColumns = db.prepare("PRAGMA table_info(flashcards)").all() as Array<{name:string}>;
if (!fcColumns.some(c=>c.name==="review_choice")) db.exec("ALTER TABLE flashcards ADD COLUMN review_choice TEXT");
db.exec(`UPDATE flashcards SET review_choice=CASE WHEN known_count>0 AND known_count>=unknown_count THEN 'known' WHEN unknown_count>0 THEN 'unknown' ELSE NULL END,
 known_count=CASE WHEN known_count>0 AND known_count>=unknown_count THEN 1 ELSE 0 END,
 unknown_count=CASE WHEN unknown_count>0 AND unknown_count>known_count THEN 1 ELSE 0 END`);
// Migrazione compiti completati: completed_at registra quando un compito
// diventa fatto (stato "fatto" o progresso 100%). Per i compiti gia fatti
// nei database esistenti usiamo updated_at, l'ultima modifica conosciuta.
const taskColumns = db.prepare("PRAGMA table_info(tasks)").all() as Array<{
  name: string;
}>;
if (!taskColumns.some((column) => column.name === "completed_at")) {
  db.exec("ALTER TABLE tasks ADD COLUMN completed_at TEXT");
}
db.exec(`
  UPDATE tasks
  SET completed_at = updated_at
  WHERE (status = 'fatto' OR progress >= 100)
    AND completed_at IS NULL;
  UPDATE tasks
  SET completed_at = NULL
  WHERE status != 'fatto' AND progress < 100
    AND completed_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_tasks_completed_cleanup
    ON tasks(status, completed_at);
`);

export const COMPLETED_TASK_RETENTION_MS = 1 * 24 * 60 * 60 * 1000;

interface TaskReferenceRow {
  id: string;
  user_id: string;
}

/**
 * Elimina compiti rimuovendo prima i riferimenti tecnici sicuri:
 * - gli ID nel calendario/planner, cosi non restano sessioni con compiti fantasma;
 * - eventuali subject_id legacy uguali all'ID compito in flashcard/verifiche.
 * Flashcard, note, verifiche e voti restano salvati: sono contenuti di studio
 * indipendenti e conservano il titolo copiato, quindi non vengono cancellati.
 */
function deleteTasksWithReferences(rows: TaskReferenceRow[]): number {
  if (rows.length === 0) return 0;

  const idsByUser = new Map<string, Set<string>>();
  for (const row of rows) {
    const ids = idsByUser.get(row.user_id) ?? new Set<string>();
    ids.add(row.id);
    idsByUser.set(row.user_id, ids);
  }

  db.exec("BEGIN");
  try {
    for (const [userId, ids] of idsByUser) {
      const plannerRows = db
        .prepare(
          "SELECT id, subject_ids_json FROM planner_sessions WHERE user_id = ?"
        )
        .all(userId) as Array<{ id: string; subject_ids_json: string }>;

      for (const session of plannerRows) {
        let taskIds: unknown;
        try {
          taskIds = JSON.parse(session.subject_ids_json || "[]");
        } catch {
          continue;
        }
        if (!Array.isArray(taskIds)) continue;
        const filtered = taskIds.filter(
          (taskId) => typeof taskId !== "string" || !ids.has(taskId)
        );
        if (filtered.length !== taskIds.length) {
          db.prepare(
            "UPDATE planner_sessions SET subject_ids_json = ? WHERE id = ? AND user_id = ?"
          ).run(JSON.stringify(filtered), session.id, userId);
        }
      }

      for (const taskId of ids) {
        db.prepare(
          "UPDATE flashcards SET subject_id = NULL WHERE user_id = ? AND subject_id = ?"
        ).run(userId, taskId);
        db.prepare(
          "UPDATE exams SET subject_id = NULL WHERE user_id = ? AND subject_id = ?"
        ).run(userId, taskId);
        db.prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?").run(
          taskId,
          userId
        );
      }
    }
    db.exec("COMMIT");
    return rows.length;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Cancellazione manuale di un singolo compito, con riferimenti ripuliti. */
export function deleteTaskForUser(taskId: string, userId: string): boolean {
  const row = db
    .prepare("SELECT id, user_id FROM tasks WHERE id = ? AND user_id = ?")
    .get(taskId, userId) as TaskReferenceRow | undefined;
  if (!row) return false;
  return deleteTasksWithReferences([row]) === 1;
}

/**
 * Elimina i compiti completati da piu di 1 giorno. Se userId e presente,
 * limita la pulizia a quell'account (usato alle richieste Compiti).
 */
export function cleanupExpiredCompletedTasks(
  userId?: string,
  now: Date = new Date()
): number {
  const cutoffIso = new Date(
    now.getTime() - COMPLETED_TASK_RETENTION_MS
  ).toISOString();
  const rows = (
    userId
      ? db
          .prepare(
            `SELECT id, user_id FROM tasks
             WHERE user_id = ?
               AND (status = 'fatto' OR progress >= 100)
               AND completed_at IS NOT NULL
               AND completed_at <= ?`
          )
          .all(userId, cutoffIso)
      : db
          .prepare(
            `SELECT id, user_id FROM tasks
             WHERE (status = 'fatto' OR progress >= 100)
               AND completed_at IS NOT NULL
               AND completed_at <= ?`
          )
          .all(cutoffIso)
  ) as TaskReferenceRow[];

  return deleteTasksWithReferences(rows);
}

// Pulizia immediata all'avvio e poi periodica: il database non si intasa
// anche se nessuno apre la sezione Compiti per giorni.
try {
  cleanupExpiredCompletedTasks();
} catch (err) {
  console.error("Pulizia compiti completati all'avvio fallita:", err);
}
const completedTasksCleanupTimer = setInterval(() => {
  try {
    cleanupExpiredCompletedTasks();
  } catch (err) {
    console.error("Pulizia periodica compiti completati fallita:", err);
  }
}, 60 * 60 * 1000);
completedTasksCleanupTimer.unref();

/**
 * Calcola la data ISO (YYYY-MM-DD) del lunedì della settimana corrente
 * nel fuso orario italiano (Europe/Rome).
 */
export function getRomeDateISO(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getCurrentMondayISO(date: Date = new Date()): string {
  const todayStr = getRomeDateISO(date);
  const [y, m, d] = todayStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const weekday = utc.getUTCDay(); // 0=Dom, 1=Lun, ...
  const diffToMonday = weekday === 0 ? -6 : 1 - weekday;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  return utc.toISOString().slice(0, 10);
}

/**
 * Nuova settimana: i compiti (materie e argomenti) e i voti restano
 * salvati; nessun azzeramento dei compiti con scadenza.
 */
export function applyWeeklyMondayResetIfNeeded(userId: string): boolean {
  const currentMonday = getCurrentMondayISO();
  const row = db
    .prepare("SELECT last_monday_reset FROM users WHERE id = ?")
    .get(userId) as { last_monday_reset: string | null } | undefined;
  if (!row) return false;
  if (!row.last_monday_reset || row.last_monday_reset < currentMonday) {
    db.prepare("UPDATE users SET last_monday_reset = ? WHERE id = ?").run(
      currentMonday,
      userId
    );
  }
  return false;
}
