import crypto from "node:crypto";
import express from "express";
import type { Request, Response } from "express";
import {
  applyWeeklyMondayResetIfNeeded,
  db,
  getCurrentMondayISO,
  getRomeDateISO,
} from "./db.ts";
import {
  clearSessionCookie,
  createUserSession,
  generateOpaqueToken,
  getUserFromRequest,
  hashPassword,
  hashToken,
  parseCookieHeader,
  requireAuth,
  requireOwnerRyan,
  safeEqualHex,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "./auth.ts";
import type { AuthenticatedRequest } from "./auth.ts";
import {
  evaluateExamSubmission,
  generateExamFromPrompt,
  generateFlashcardsWithGemini,
} from "./gemini.ts";
import type { GeneratedQuestion } from "./gemini.ts";

interface IncomingSyncTask {
  titolo?: unknown;
  materia?: unknown;
  scadenza?: unknown;
  tipo?: unknown;
}

function normalizeDueDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const slashMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (slashMatch) {
    return `${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}`;
  }
  return null;
}

/**
 * Esegue l'importazione / sincronizzazione in blocco dei compiti con origine "sync".
 * Aggiorna i compiti "sync" esistenti con stessa scadenza + titolo, aggiunge i nuovi
 * e rimuove i compiti "sync" non più presenti, senza mai toccare i compiti "manuale".
 */
function performBulkTaskSync(userId: string, rawItems: IncomingSyncTask[]) {
  const validItems: Array<{
    title: string;
    subjectName: string;
    dueDate: string;
    type: "compito" | "verifica";
  }> = [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    if (!item || typeof item !== "object") {
      throw new Error(`Elemento #${i + 1} non valido.`);
    }
    const title = typeof item.titolo === "string" ? item.titolo.trim() : "";
    const subjectName =
      typeof item.materia === "string" ? item.materia.trim() : "";
    const dueDate = normalizeDueDate(item.scadenza);
    const rawType =
      typeof item.tipo === "string" ? item.tipo.trim().toLowerCase() : "compito";
    const type: "compito" | "verifica" =
      rawType === "verifica" ? "verifica" : "compito";

    if (!title) {
      throw new Error(`Elemento #${i + 1}: campo "titolo" obbligatorio.`);
    }
    if (!subjectName) {
      throw new Error(`Elemento #${i + 1}: campo "materia" obbligatorio.`);
    }
    if (!dueDate) {
      throw new Error(
        `Elemento #${i + 1}: campo "scadenza" deve essere YYYY-MM-DD (o GG/MM/AAAA).`
      );
    }
    if (
      typeof item.tipo === "string" &&
      rawType !== "compito" &&
      rawType !== "verifica"
    ) {
      throw new Error(
        `Elemento #${i + 1}: campo "tipo" deve essere "compito" o "verifica".`
      );
    }

    validItems.push({ title, subjectName, dueDate, type });
  }

  const nowIso = new Date().toISOString();
  let added = 0;
  let updated = 0;
  let removed = 0;

  db.exec("BEGIN");
  try {
    const existingSyncRows = db
      .prepare(
        "SELECT id, title, subject_name, due_date, type FROM tasks WHERE user_id = ? AND source = 'sync'"
      )
      .all(userId) as Array<{
      id: string;
      title: string;
      subject_name: string;
      due_date: string;
      type: string;
    }>;

    const existingByKey = new Map<
      string,
      {
        id: string;
        title: string;
        subject_name: string;
        due_date: string;
        type: string;
      }
    >();
    for (const row of existingSyncRows) {
      const key = `${row.due_date}::${row.title.trim().toLowerCase()}`;
      existingByKey.set(key, row);
    }

    const seenIds = new Set<string>();
    const updateStmt = db.prepare(
      "UPDATE tasks SET title = ?, subject_name = ?, type = ?, updated_at = ? WHERE id = ? AND user_id = ? AND source = 'sync'"
    );
    const insertStmt = db.prepare(
      "INSERT INTO tasks (id, user_id, title, subject_name, due_date, type, status, progress, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'da_fare', 0, 'sync', ?, ?)"
    );

    for (const item of validItems) {
      const key = `${item.dueDate}::${item.title.toLowerCase()}`;
      const match = existingByKey.get(key);
      if (match) {
        seenIds.add(match.id);
        updateStmt.run(
          item.title,
          item.subjectName,
          item.type,
          nowIso,
          match.id,
          userId
        );
        updated++;
      } else {
        const id = crypto.randomUUID();
        seenIds.add(id);
        insertStmt.run(
          id,
          userId,
          item.title,
          item.subjectName,
          item.dueDate,
          item.type,
          nowIso,
          nowIso
        );
        added++;
      }
    }

    const deleteStmt = db.prepare(
      "DELETE FROM tasks WHERE id = ? AND user_id = ? AND source = 'sync'"
    );
    for (const row of existingSyncRows) {
      if (!seenIds.has(row.id)) {
        deleteStmt.run(row.id, userId);
        removed++;
      }
    }

    db.prepare(
      "INSERT INTO sync_logs (id, user_id, added, updated, removed, total_received, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(
      crypto.randomUUID(),
      userId,
      added,
      updated,
      removed,
      validItems.length,
      nowIso
    );

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    added,
    updated,
    removed,
    totalReceived: validItems.length,
  };
}

function getSubjectsWithTopics(userId: string) {
  const subjects = db
    .prepare(
      "SELECT id, name, created_at FROM subjects WHERE user_id = ? ORDER BY created_at ASC"
    )
    .all(userId) as Array<{ id: string; name: string; created_at: string }>;

  const topics = db
    .prepare(
      "SELECT id, subject_id, title, progress, completed, position, created_at FROM topics WHERE user_id = ? ORDER BY position ASC, created_at ASC"
    )
    .all(userId) as Array<{
    id: string;
    subject_id: string;
    title: string;
    progress: number;
    completed: number;
    position: number;
    created_at: string;
  }>;

  const topicsBySubject = new Map<
    string,
    Array<{
      id: string;
      subjectId: string;
      title: string;
      progress: number;
      completed: boolean;
      position: number;
    }>
  >();

  for (const t of topics) {
    const arr = topicsBySubject.get(t.subject_id) ?? [];
    arr.push({
      id: t.id,
      subjectId: t.subject_id,
      title: t.title,
      progress: t.progress,
      completed: t.completed === 1,
      position: t.position,
    });
    topicsBySubject.set(t.subject_id, arr);
  }

  return subjects.map((s) => {
    const list = topicsBySubject.get(s.id) ?? [];
    const avgProgress =
      list.length > 0
        ? Math.round(list.reduce((acc, t) => acc + t.progress, 0) / list.length)
        : 0;
    return {
      id: s.id,
      name: s.name,
      progress: avgProgress,
      topics: list,
      createdAt: s.created_at,
    };
  });
}

function computeStreakDays(dates: string[], todayISO: string): number {
  if (dates.length === 0) return 0;
  const uniqueDesc = Array.from(new Set(dates)).sort().reverse();
  const [ty, tm, td] = todayISO.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const yesterdayUtc = todayUtc - 86400000;
  const yesterdayISO = new Date(yesterdayUtc).toISOString().slice(0, 10);

  if (uniqueDesc[0] !== todayISO && uniqueDesc[0] !== yesterdayISO) {
    return 0;
  }

  let streak = 1;
  let expectedMs =
    uniqueDesc[0] === todayISO ? todayUtc - 86400000 : yesterdayUtc - 86400000;
  for (let i = 1; i < uniqueDesc.length; i++) {
    const expectedISO = new Date(expectedMs).toISOString().slice(0, 10);
    if (uniqueDesc[i] === expectedISO) {
      streak++;
      expectedMs -= 86400000;
    } else {
      break;
    }
  }
  return streak;
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Rate limit semplice in memoria per auth/sync: frena tentativi ripetuti
  // senza introdurre servizi esterni. Finestra 15 minuti per IP+endpoint.
  const attempts = new Map<string, { count: number; resetAt: number }>();
  function rateLimited(req: Request, bucket: string, limit: number): boolean {
    const now = Date.now();
    const key = `${bucket}:${req.ip || req.socket.remoteAddress || "unknown"}`;
    const current = attempts.get(key);
    if (!current || current.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
      return false;
    }
    current.count++;
    return current.count > limit;
  }

  // ---------------- AUTHENTICATION ----------------

  router.get("/auth/me", (req: Request, res: Response) => {
    const user = getUserFromRequest(req);
    if (!user) {
      res.json({ user: null, mondayResetOccurred: false });
      return;
    }
    const mondayResetOccurred = applyWeeklyMondayResetIfNeeded(user.id);
    res.json({
      user: {
        id: user.id,
        username: user.username,
        isOwner: user.usernameLower === "ryan",
        legacyImported: user.legacyImported,
      },
      mondayResetOccurred,
    });
  });

  router.post("/auth/register", async (req: Request, res: Response) => {
    if (rateLimited(req, "register", 20)) {
      res.status(429).json({ error: "Troppi tentativi. Riprova tra qualche minuto." });
      return;
    }
    try {
      const usernameRaw =
        typeof req.body?.username === "string" ? req.body.username.trim() : "";
      const passwordRaw =
        typeof req.body?.password === "string" ? req.body.password : "";

      if (!usernameRaw || !passwordRaw) {
        res.status(400).json({
          error: "Inserisci sia il nome utente che la password.",
        });
        return;
      }
      if (usernameRaw.length < 2 || usernameRaw.length > 40) {
        res.status(400).json({
          error: "Il nome utente deve avere tra 2 e 40 caratteri.",
        });
        return;
      }
      if (passwordRaw.length < 8) {
        res.status(400).json({
          error: "La password deve contenere almeno 8 caratteri.",
        });
        return;
      }

      const usernameLower = usernameRaw.toLowerCase();
      // Protezione account proprietario: "Ryan" si puo registrare solo con il
      // codice impostato dal proprietario in OWNER_CLAIM_CODE su Render.
      // Cosi nessuno puo occupare l'account admin/sync prima di Ryan.
      if (usernameLower === "ryan") {
        const expected = process.env.OWNER_CLAIM_CODE?.trim() || "";
        const provided =
          typeof req.body?.ownerClaimCode === "string"
            ? req.body.ownerClaimCode.trim()
            : "";
        if (!expected || !provided || !safeEqualHex(hashToken(provided), hashToken(expected))) {
          res.status(403).json({
            error: "Nome riservato al proprietario: serve il codice proprietario corretto.",
          });
          return;
        }
      }
      const existing = db
        .prepare("SELECT id FROM users WHERE username_lower = ?")
        .get(usernameLower);
      if (existing) {
        res.status(409).json({
          error: "Questo nome utente è già usato. Scegli un altro nome.",
        });
        return;
      }

      const userId = crypto.randomUUID();
      const passwordHash = await hashPassword(passwordRaw);
      const nowIso = new Date().toISOString();
      const isAdmin = usernameLower === "ryan" ? 1 : 0;
      const currentMonday = getCurrentMondayISO();

      db.prepare(
        `INSERT INTO users (id, username, username_lower, password_hash, is_admin, legacy_imported, last_monday_reset, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
      ).run(
        userId,
        usernameRaw,
        usernameLower,
        passwordHash,
        isAdmin,
        currentMonday,
        nowIso
      );

      createUserSession(userId, req, res);

      res.status(201).json({
        user: {
          id: userId,
          username: usernameRaw,
          isOwner: isAdmin === 1,
          legacyImported: false,
        },
        mondayResetOccurred: false,
      });
    } catch (err) {
      console.error("Errore registrazione:", err);
      res.status(500).json({
        error: "Errore interno durante la registrazione.",
      });
    }
  });

  router.post("/auth/login", async (req: Request, res: Response) => {
    if (rateLimited(req, "login", 30)) {
      res.status(429).json({ error: "Troppi tentativi. Riprova tra qualche minuto." });
      return;
    }
    try {
      const usernameRaw =
        typeof req.body?.username === "string" ? req.body.username.trim() : "";
      const passwordRaw =
        typeof req.body?.password === "string" ? req.body.password : "";

      if (!usernameRaw || !passwordRaw) {
        res.status(400).json({
          error: "Compila nome utente e password per accedere.",
        });
        return;
      }

      const usernameLower = usernameRaw.toLowerCase();
      const userRow = db
        .prepare(
          "SELECT id, username, username_lower, password_hash, is_admin, legacy_imported FROM users WHERE username_lower = ?"
        )
        .get(usernameLower) as
        | {
            id: string;
            username: string;
            username_lower: string;
            password_hash: string;
            is_admin: number;
            legacy_imported: number;
          }
        | undefined;

      if (!userRow) {
        res.status(401).json({
          error: "Nome utente o password non corretti.",
        });
        return;
      }

      const valid = await verifyPassword(passwordRaw, userRow.password_hash);
      if (!valid) {
        res.status(401).json({
          error: "Nome utente o password non corretti.",
        });
        return;
      }

      createUserSession(userRow.id, req, res);
      const mondayResetOccurred = applyWeeklyMondayResetIfNeeded(userRow.id);

      res.json({
        user: {
          id: userRow.id,
          username: userRow.username,
          isOwner: userRow.is_admin === 1 || userRow.username_lower === "ryan",
          legacyImported: userRow.legacy_imported === 1,
        },
        mondayResetOccurred,
      });
    } catch (err) {
      console.error("Errore login:", err);
      res.status(500).json({
        error: "Errore interno durante l'accesso.",
      });
    }
  });

  router.post("/auth/logout", (req: Request, res: Response) => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (rawToken) {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(
        hashToken(rawToken)
      );
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---------------- MIGRAZIONE DATI LOCALI (LOCALSTORAGE -> DB) ----------------

  router.post(
    "/account/import-legacy",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const userRow = db
        .prepare("SELECT legacy_imported FROM users WHERE id = ?")
        .get(userId) as { legacy_imported: number } | undefined;

      if (userRow?.legacy_imported === 1) {
        res.json({ imported: false, reason: "already_imported" });
        return;
      }

      const payload = req.body ?? {};
      const subjectsIn = Array.isArray(payload.subjects)
        ? payload.subjects
        : [];
      const tasksIn = Array.isArray(payload.tasks) ? payload.tasks : [];
      const notesIn = Array.isArray(payload.notes) ? payload.notes : [];
      const flashcardsIn = Array.isArray(payload.flashcards)
        ? payload.flashcards
        : [];
      const plannerIn = Array.isArray(payload.plannerSessions)
        ? payload.plannerSessions
        : [];
      const studyIn = Array.isArray(payload.studySessions)
        ? payload.studySessions
        : [];

      const nowIso = new Date().toISOString();
      const todayISO = getRomeDateISO();
      let importedCount = 0;

      db.exec("BEGIN");
      try {
        // 1. Materie e argomenti (sezione Compiti)
        const subjectNameToId = new Map<string, string>();
        const existingSubjs = db
          .prepare("SELECT id, name FROM subjects WHERE user_id = ?")
          .all(userId) as Array<{ id: string; name: string }>;
        for (const s of existingSubjs) {
          subjectNameToId.set(s.name.trim().toLowerCase(), s.id);
        }

        for (const s of subjectsIn) {
          const name =
            typeof s?.name === "string"
              ? s.name.trim()
              : typeof s?.nome === "string"
              ? s.nome.trim()
              : "";
          if (!name) continue;
          let subjId = subjectNameToId.get(name.toLowerCase());
          if (!subjId) {
            subjId = crypto.randomUUID();
            db.prepare(
              "INSERT INTO subjects (id, user_id, name, created_at) VALUES (?, ?, ?, ?)"
            ).run(subjId, userId, name, nowIso);
            subjectNameToId.set(name.toLowerCase(), subjId);
            importedCount++;
          }
          const topicsList = Array.isArray(s?.topics)
            ? s.topics
            : Array.isArray(s?.argomenti)
            ? s.argomenti
            : [];
          for (let idx = 0; idx < topicsList.length; idx++) {
            const t = topicsList[idx];
            const tTitle =
              typeof t === "string"
                ? t.trim()
                : typeof t?.title === "string"
                ? t.title.trim()
                : typeof t?.titolo === "string"
                ? t.titolo.trim()
                : "";
            if (!tTitle) continue;
            const prog = Math.max(
              0,
              Math.min(
                100,
                Number(t?.progress ?? t?.progresso ?? (t?.completed ? 100 : 0)) ||
                  0
              )
            );
            const comp = prog >= 100 || Boolean(t?.completed) ? 1 : 0;
            db.prepare(
              "INSERT INTO topics (id, user_id, subject_id, title, progress, completed, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            ).run(
              crypto.randomUUID(),
              userId,
              subjId,
              tTitle,
              prog,
              comp,
              idx,
              nowIso
            );
            importedCount++;
          }
        }

        // 2. Compiti
        for (const t of tasksIn) {
          const title = String(t?.title ?? t?.titolo ?? "").trim();
          if (!title) continue;
          const subjectName = String(
            t?.subjectName ?? t?.subject ?? t?.materia ?? "Generale"
          ).trim();
          const dueDate =
            normalizeDueDate(t?.dueDate ?? t?.scadenza) ?? todayISO;
          const type =
            String(t?.type ?? t?.tipo ?? "").toLowerCase() === "verifica"
              ? "verifica"
              : "compito";
          const status =
            t?.status === "fatto" || t?.done === true || t?.completed === true
              ? "fatto"
              : "da_fare";
          const progress =
            status === "fatto"
              ? 100
              : Math.max(0, Math.min(100, Number(t?.progress) || 0));
          db.prepare(
            "INSERT INTO tasks (id, user_id, title, subject_name, due_date, type, status, progress, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manuale', ?, ?)"
          ).run(
            crypto.randomUUID(),
            userId,
            title,
            subjectName,
            dueDate,
            type,
            status,
            progress,
            nowIso,
            nowIso
          );
          importedCount++;
        }

        // 3. Note
        for (const n of notesIn) {
          const content = String(n?.content ?? n?.testo ?? n?.body ?? "").trim();
          const title = String(n?.title ?? n?.titolo ?? "Nota importata").trim();
          if (!content && !title) continue;
          db.prepare(
            "INSERT INTO notes (id, user_id, title, content, subject_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
          ).run(
            crypto.randomUUID(),
            userId,
            title || "Nota",
            content,
            String(n?.subjectName ?? n?.materia ?? "").trim(),
            nowIso,
            nowIso
          );
          importedCount++;
        }

        // 4. Flashcard
        for (const f of flashcardsIn) {
          const front = String(f?.front ?? f?.domanda ?? "").trim();
          const back = String(f?.back ?? f?.risposta ?? "").trim();
          if (!front || !back) continue;
          const subjName = String(
            f?.subjectName ?? f?.materia ?? "Generale"
          ).trim();
          db.prepare(
            "INSERT INTO flashcards (id, user_id, subject_id, subject_name, topic_title, front, back, known_count, unknown_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          ).run(
            crypto.randomUUID(),
            userId,
            subjectNameToId.get(subjName.toLowerCase()) ?? null,
            subjName,
            String(f?.topicTitle ?? f?.argomento ?? "").trim(),
            front,
            back,
            Number(f?.knownCount ?? 0) || 0,
            Number(f?.unknownCount ?? 0) || 0,
            nowIso
          );
          importedCount++;
        }

        // 5. Planner
        for (const p of plannerIn) {
          const title = String(p?.title ?? p?.titolo ?? "").trim();
          if (!title) continue;
          const sessionDate =
            normalizeDueDate(p?.sessionDate ?? p?.date ?? p?.giorno) ?? todayISO;
          db.prepare(
            "INSERT INTO planner_sessions (id, user_id, session_date, title, subject_ids_json, topic_ids_json, duration_minutes, completed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
          ).run(
            crypto.randomUUID(),
            userId,
            sessionDate,
            title,
            JSON.stringify(Array.isArray(p?.subjectIds) ? p.subjectIds : []),
            JSON.stringify(Array.isArray(p?.topicIds) ? p.topicIds : []),
            Math.max(5, Number(p?.durationMinutes) || 25),
            p?.completed ? 1 : 0,
            nowIso
          );
          importedCount++;
        }

        // 6. Sessioni di studio
        for (const st of studyIn) {
          const duration = Number(st?.durationMinutes ?? st?.minutes ?? 0);
          if (!duration || duration <= 0) continue;
          db.prepare(
            "INSERT INTO study_sessions (id, user_id, mode, duration_minutes, subject_name, study_date, completed_at) VALUES (?, ?, 'pomodoro', ?, ?, ?, ?)"
          ).run(
            crypto.randomUUID(),
            userId,
            Math.round(duration),
            String(st?.subjectName ?? "").trim(),
            normalizeDueDate(st?.studyDate ?? st?.date) ?? todayISO,
            nowIso
          );
          importedCount++;
        }

        db.prepare("UPDATE users SET legacy_imported = 1 WHERE id = ?").run(
          userId
        );
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        console.error("Errore importazione legacy:", err);
        res.status(500).json({
          error: "Errore durante l'importazione dei dati locali.",
        });
        return;
      }

      res.json({ imported: importedCount > 0, importedCount });
    }
  );

  // ---------------- COMPITI: MATERIE E ARGOMENTI ----------------

  router.get(
    "/subjects",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const mondayResetOccurred = applyWeeklyMondayResetIfNeeded(req.user!.id);
      const subjects = getSubjectsWithTopics(req.user!.id);
      res.json({ subjects, mondayResetOccurred });
    }
  );

  router.post(
    "/subjects",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const name =
        typeof req.body?.name === "string" ? req.body.name.trim() : "";
      if (!name) {
        res.status(400).json({ error: "Inserisci il nome della materia." });
        return;
      }
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      db.prepare(
        "INSERT INTO subjects (id, user_id, name, created_at) VALUES (?, ?, ?, ?)"
      ).run(id, req.user!.id, name, nowIso);

      res.status(201).json({
        subject: { id, name, progress: 0, topics: [], createdAt: nowIso },
      });
    }
  );

  router.patch(
    "/subjects/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const name =
        typeof req.body?.name === "string" ? req.body.name.trim() : "";
      if (!name) {
        res.status(400).json({ error: "Il nome della materia non può essere vuoto." });
        return;
      }
      const info = db
        .prepare("UPDATE subjects SET name = ? WHERE id = ? AND user_id = ?")
        .run(name, req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Materia non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.delete(
    "/subjects/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM subjects WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Materia non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.post(
    "/subjects/:id/topics",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const subj = db
        .prepare("SELECT id FROM subjects WHERE id = ? AND user_id = ?")
        .get(req.params.id, req.user!.id);
      if (!subj) {
        res.status(404).json({ error: "Materia non trovata." });
        return;
      }
      const title =
        typeof req.body?.title === "string" ? req.body.title.trim() : "";
      if (!title) {
        res.status(400).json({ error: "Inserisci il titolo dell'argomento." });
        return;
      }
      const countRow = db
        .prepare(
          "SELECT COUNT(*) as cnt FROM topics WHERE subject_id = ? AND user_id = ?"
        )
        .get(req.params.id, req.user!.id) as { cnt: number };

      const id = crypto.randomUUID();
      const progress = Math.max(
        0,
        Math.min(100, Number(req.body?.progress) || 0)
      );
      const completed = progress >= 100 ? 1 : 0;
      db.prepare(
        "INSERT INTO topics (id, user_id, subject_id, title, progress, completed, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(
        id,
        req.user!.id,
        req.params.id,
        title,
        progress,
        completed,
        countRow.cnt,
        new Date().toISOString()
      );

      res.status(201).json({
        topic: {
          id,
          subjectId: req.params.id,
          title,
          progress,
          completed: completed === 1,
          position: countRow.cnt,
        },
      });
    }
  );

  router.patch(
    "/topics/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const existing = db
        .prepare(
          "SELECT id, title, progress, completed FROM topics WHERE id = ? AND user_id = ?"
        )
        .get(req.params.id, req.user!.id) as
        | { id: string; title: string; progress: number; completed: number }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Argomento non trovato." });
        return;
      }

      const title =
        typeof req.body?.title === "string" && req.body.title.trim() !== ""
          ? req.body.title.trim()
          : existing.title;

      let progress = existing.progress;
      let completed = existing.completed;

      if (typeof req.body?.progress === "number") {
        progress = Math.max(0, Math.min(100, Math.round(req.body.progress)));
        completed = progress >= 100 ? 1 : 0;
      } else if (typeof req.body?.completed === "boolean") {
        completed = req.body.completed ? 1 : 0;
        progress = req.body.completed ? 100 : 0;
      }

      db.prepare(
        "UPDATE topics SET title = ?, progress = ?, completed = ? WHERE id = ? AND user_id = ?"
      ).run(title, progress, completed, req.params.id, req.user!.id);

      res.json({ ok: true, progress, completed: completed === 1, title });
    }
  );

  router.delete(
    "/topics/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM topics WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Argomento non trovato." });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------------- COMPITI ----------------

  router.get(
    "/tasks",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const rows = db
        .prepare(
          `SELECT id, title, subject_name, due_date, type, status, progress, source, created_at, updated_at
           FROM tasks
           WHERE user_id = ?
           ORDER BY due_date ASC, created_at ASC`
        )
        .all(req.user!.id) as Array<{
        id: string;
        title: string;
        subject_name: string;
        due_date: string;
        type: "compito" | "verifica";
        status: "da_fare" | "fatto";
        progress: number;
        source: "sync" | "manuale";
        created_at: string;
        updated_at: string;
      }>;

      res.json({
        tasks: rows.map((r) => ({
          id: r.id,
          title: r.title,
          subjectName: r.subject_name,
          dueDate: r.due_date,
          type: r.type,
          status: r.status,
          progress: r.progress,
          source: r.source,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })),
      });
    }
  );

  router.post(
    "/tasks",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const title =
        typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const subjectName =
        typeof req.body?.subjectName === "string"
          ? req.body.subjectName.trim()
          : "";
      const dueDate = normalizeDueDate(req.body?.dueDate);
      const type = req.body?.type === "verifica" ? "verifica" : "compito";
      const progress = Math.max(
        0,
        Math.min(100, Number(req.body?.progress) || 0)
      );
      const status = progress >= 100 ? "fatto" : "da_fare";

      if (!title) {
        res.status(400).json({ error: "Inserisci il titolo del compito." });
        return;
      }
      if (!subjectName) {
        res.status(400).json({ error: "Inserisci la materia." });
        return;
      }
      if (!dueDate) {
        res.status(400).json({ error: "Inserisci una data di scadenza valida." });
        return;
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO tasks (id, user_id, title, subject_name, due_date, type, status, progress, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manuale', ?, ?)`
      ).run(
        id,
        req.user!.id,
        title,
        subjectName,
        dueDate,
        type,
        status,
        progress,
        nowIso,
        nowIso
      );

      res.status(201).json({
        task: {
          id,
          title,
          subjectName,
          dueDate,
          type,
          status,
          progress,
          source: "manuale",
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      });
    }
  );

  router.patch(
    "/tasks/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const existing = db
        .prepare(
          "SELECT id, title, subject_name, due_date, type, status, progress FROM tasks WHERE id = ? AND user_id = ?"
        )
        .get(req.params.id, req.user!.id) as
        | {
            id: string;
            title: string;
            subject_name: string;
            due_date: string;
            type: "compito" | "verifica";
            status: "da_fare" | "fatto";
            progress: number;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: "Compito non trovato." });
        return;
      }

      const title =
        typeof req.body?.title === "string" && req.body.title.trim()
          ? req.body.title.trim()
          : existing.title;
      const subjectName =
        typeof req.body?.subjectName === "string" && req.body.subjectName.trim()
          ? req.body.subjectName.trim()
          : existing.subject_name;
      const dueDate = normalizeDueDate(req.body?.dueDate) ?? existing.due_date;
      const type =
        req.body?.type === "verifica"
          ? "verifica"
          : req.body?.type === "compito"
          ? "compito"
          : existing.type;

      let status = existing.status;
      let progress = existing.progress;

      if (typeof req.body?.progress === "number") {
        progress = Math.max(0, Math.min(100, Math.round(req.body.progress)));
        status = progress >= 100 ? "fatto" : "da_fare";
      } else if (req.body?.status === "fatto" || req.body?.status === "da_fare") {
        status = req.body.status;
        progress = status === "fatto" ? 100 : Math.min(progress, 90);
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        "UPDATE tasks SET title = ?, subject_name = ?, due_date = ?, type = ?, status = ?, progress = ?, updated_at = ? WHERE id = ? AND user_id = ?"
      ).run(
        title,
        subjectName,
        dueDate,
        type,
        status,
        progress,
        nowIso,
        req.params.id,
        req.user!.id
      );

      res.json({ ok: true, status, progress });
    }
  );

  router.delete(
    "/tasks/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Compito non trovato." });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------------- SYNC ESTERNA GIORNALIERA 14:00 (SOLO RYAN, VIA TOKEN) ----------------

  /**
   * Endpoint privato per l'importazione / sincronizzazione automatica alle 14:00.
   * Si autorizza con Bearer Token o header X-Sync-Token (senza conoscere la password utente).
   * Isola i dati esclusivamente sull'account proprietario "Ryan" e non restituisce alcun dato sensibile.
   */
  router.post("/sync/tasks", (req: Request, res: Response) => {
    if (rateLimited(req, "sync", 60)) {
      res.status(429).json({ error: "Troppi tentativi di sincronizzazione." });
      return;
    }
    const authHeader = req.headers.authorization;
    const xSyncToken = req.headers["x-sync-token"];
    let rawToken = "";
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      rawToken = authHeader.slice(7).trim();
    } else if (typeof xSyncToken === "string") {
      rawToken = xSyncToken.trim();
    }

    if (!rawToken) {
      res.status(401).json({
        error: "Token di sincronizzazione mancante. Invia Authorization: Bearer <token>.",
      });
      return;
    }

    const ryanRow = db
      .prepare(
        "SELECT id, sync_token_hash FROM users WHERE username_lower = 'ryan'"
      )
      .get() as { id: string; sync_token_hash: string | null } | undefined;

    if (!ryanRow) {
      res.status(404).json({
        error: "Account proprietario Ryan non ancora registrato.",
      });
      return;
    }

    const providedHash = hashToken(rawToken);
    const envToken = process.env.SYNC_API_TOKEN?.trim() || "";
    const envMatches =
      envToken.length > 0 && safeEqualHex(providedHash, hashToken(envToken));
    const dbMatches =
      Boolean(ryanRow.sync_token_hash) &&
      safeEqualHex(providedHash, ryanRow.sync_token_hash!);

    if (!envMatches && !dbMatches) {
      res.status(401).json({ error: "Token di sincronizzazione non valido." });
      return;
    }

    const rawList = Array.isArray(req.body)
      ? req.body
      : Array.isArray(req.body?.tasks)
      ? req.body.tasks
      : Array.isArray(req.body?.compiti)
      ? req.body.compiti
      : null;

    if (!rawList) {
      res.status(400).json({
        error:
          'Formato JSON non valido. Invia un array JSON o un oggetto { "tasks": [...] }.',
      });
      return;
    }

    try {
      const result = performBulkTaskSync(
        ryanRow.id,
        rawList as IncomingSyncTask[]
      );
      res.json({
        ok: true,
        ...result,
        syncedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : "Errore nei dati JSON da importare.",
      });
    }
  });

  // ---------------- ADMIN SYNC PAGE (SOLO PROPRIETARIO RYAN) ----------------

  router.get(
    "/admin/sync-info",
    requireAuth,
    requireOwnerRyan,
    (req: AuthenticatedRequest, res: Response) => {
      const row = db
        .prepare("SELECT sync_token_hash FROM users WHERE id = ?")
        .get(req.user!.id) as { sync_token_hash: string | null } | undefined;

      const logs = db
        .prepare(
          "SELECT id, added, updated, removed, total_received, synced_at FROM sync_logs WHERE user_id = ? ORDER BY synced_at DESC LIMIT 15"
        )
        .all(req.user!.id) as Array<{
        id: string;
        added: number;
        updated: number;
        removed: number;
        total_received: number;
        synced_at: string;
      }>;

      res.json({
        hasToken: Boolean(row?.sync_token_hash),
        envTokenConfigured: Boolean(process.env.SYNC_API_TOKEN?.trim()),
        endpointPath: "/api/sync/tasks",
        logs: logs.map((l) => ({
          id: l.id,
          added: l.added,
          updated: l.updated,
          removed: l.removed,
          totalReceived: l.total_received,
          syncedAt: l.synced_at,
        })),
      });
    }
  );

  router.post(
    "/admin/sync-token/rotate",
    requireAuth,
    requireOwnerRyan,
    (req: AuthenticatedRequest, res: Response) => {
      const rawToken = `pipol_sync_${generateOpaqueToken()}`;
      const tokenHash = hashToken(rawToken);
      db.prepare("UPDATE users SET sync_token_hash = ? WHERE id = ?").run(
        tokenHash,
        req.user!.id
      );
      res.json({ token: rawToken });
    }
  );

  router.post(
    "/admin/sync-test",
    requireAuth,
    requireOwnerRyan,
    (req: AuthenticatedRequest, res: Response) => {
      const rawList = Array.isArray(req.body)
        ? req.body
        : Array.isArray(req.body?.tasks)
        ? req.body.tasks
        : Array.isArray(req.body?.compiti)
        ? req.body.compiti
        : null;

      if (!rawList) {
        res.status(400).json({
          error:
            'Incolla un array JSON valido oppure { "tasks": [ ... ] }.',
        });
        return;
      }

      try {
        const result = performBulkTaskSync(
          req.user!.id,
          rawList as IncomingSyncTask[]
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : "Errore nei dati JSON da importare.",
        });
      }
    }
  );

  // ---------------- SETTIMANA (PLANNER) ----------------

  router.get(
    "/planner",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const rows = db
        .prepare(
          "SELECT id, session_date, title, subject_ids_json, topic_ids_json, duration_minutes, completed, created_at FROM planner_sessions WHERE user_id = ? ORDER BY session_date ASC, created_at ASC"
        )
        .all(req.user!.id) as Array<{
        id: string;
        session_date: string;
        title: string;
        subject_ids_json: string;
        topic_ids_json: string;
        duration_minutes: number;
        completed: number;
        created_at: string;
      }>;

      res.json({
        sessions: rows.map((r) => ({
          id: r.id,
          sessionDate: r.session_date,
          title: r.title,
          subjectIds: JSON.parse(r.subject_ids_json || "[]") as string[],
          topicIds: JSON.parse(r.topic_ids_json || "[]") as string[],
          durationMinutes: r.duration_minutes,
          completed: r.completed === 1,
          createdAt: r.created_at,
        })),
      });
    }
  );

  router.post(
    "/planner",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const sessionDate = normalizeDueDate(req.body?.sessionDate);
      const title =
        typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const subjectIds = Array.isArray(req.body?.subjectIds)
        ? req.body.subjectIds.map(String)
        : [];
      const topicIds = Array.isArray(req.body?.topicIds)
        ? req.body.topicIds.map(String)
        : [];
      const durationMinutes = Math.max(
        5,
        Math.min(240, Number(req.body?.durationMinutes) || 25)
      );

      if (!sessionDate) {
        res.status(400).json({ error: "Scegli una data valida per la sessione." });
        return;
      }
      if (!title && subjectIds.length === 0) {
        res.status(400).json({
          error: "Inserisci un'attività o seleziona almeno una materia.",
        });
        return;
      }

      const finalTitle = title || "Sessione di studio";
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();

      db.prepare(
        "INSERT INTO planner_sessions (id, user_id, session_date, title, subject_ids_json, topic_ids_json, duration_minutes, completed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)"
      ).run(
        id,
        req.user!.id,
        sessionDate,
        finalTitle,
        JSON.stringify(subjectIds),
        JSON.stringify(topicIds),
        durationMinutes,
        nowIso
      );

      res.status(201).json({
        session: {
          id,
          sessionDate,
          title: finalTitle,
          subjectIds,
          topicIds,
          durationMinutes,
          completed: false,
          createdAt: nowIso,
        },
      });
    }
  );

  router.patch(
    "/planner/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const existing = db
        .prepare(
          "SELECT id, completed FROM planner_sessions WHERE id = ? AND user_id = ?"
        )
        .get(req.params.id, req.user!.id) as
        | { id: string; completed: number }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Sessione non trovata." });
        return;
      }
      const completed =
        typeof req.body?.completed === "boolean"
          ? req.body.completed
            ? 1
            : 0
          : existing.completed;

      db.prepare(
        "UPDATE planner_sessions SET completed = ? WHERE id = ? AND user_id = ?"
      ).run(completed, req.params.id, req.user!.id);

      res.json({ ok: true, completed: completed === 1 });
    }
  );

  router.delete(
    "/planner/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM planner_sessions WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Sessione non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------------- FLASHCARD ----------------

  router.get(
    "/flashcards",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const rows = db
        .prepare(
          "SELECT id, subject_id, subject_name, topic_title, front, back, known_count, unknown_count, last_reviewed_at, created_at FROM flashcards WHERE user_id = ? ORDER BY created_at DESC"
        )
        .all(req.user!.id) as Array<{
        id: string;
        subject_id: string | null;
        subject_name: string;
        topic_title: string;
        front: string;
        back: string;
        known_count: number;
        unknown_count: number;
        last_reviewed_at: string | null;
        created_at: string;
      }>;

      res.json({
        flashcards: rows.map((r) => ({
          id: r.id,
          subjectId: r.subject_id,
          subjectName: r.subject_name,
          topicTitle: r.topic_title,
          front: r.front,
          back: r.back,
          knownCount: r.known_count,
          unknownCount: r.unknown_count,
          lastReviewedAt: r.last_reviewed_at,
          createdAt: r.created_at,
        })),
      });
    }
  );

  router.post(
    "/flashcards",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const subjectId =
        typeof req.body?.subjectId === "string" && req.body.subjectId.trim()
          ? req.body.subjectId.trim()
          : null;
      let subjectName =
        typeof req.body?.subjectName === "string"
          ? req.body.subjectName.trim()
          : "";
      const topicTitle =
        typeof req.body?.topicTitle === "string"
          ? req.body.topicTitle.trim()
          : "";
      const front =
        typeof req.body?.front === "string" ? req.body.front.trim() : "";
      const back =
        typeof req.body?.back === "string" ? req.body.back.trim() : "";

      if (subjectId) {
        const subj = db
          .prepare("SELECT name FROM subjects WHERE id = ? AND user_id = ?")
          .get(subjectId, req.user!.id) as { name: string } | undefined;
        if (subj) subjectName = subj.name;
      }

      if (!subjectName) subjectName = "Generale";
      if (!front || !back) {
        res.status(400).json({
          error: "Compila sia il fronte (domanda) che il retro (risposta).",
        });
        return;
      }

      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      db.prepare(
        "INSERT INTO flashcards (id, user_id, subject_id, subject_name, topic_title, front, back, known_count, unknown_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)"
      ).run(
        id,
        req.user!.id,
        subjectId,
        subjectName,
        topicTitle,
        front,
        back,
        nowIso
      );

      res.status(201).json({
        flashcard: {
          id,
          subjectId,
          subjectName,
          topicTitle,
          front,
          back,
          knownCount: 0,
          unknownCount: 0,
          lastReviewedAt: null,
          createdAt: nowIso,
        },
      });
    }
  );

  router.post(
    "/flashcards/generate",
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const subjectId =
          typeof req.body?.subjectId === "string"
            ? req.body.subjectId.trim()
            : "";
        const topicTitle =
          typeof req.body?.topicTitle === "string"
            ? req.body.topicTitle.trim()
            : "";
        const material =
          typeof req.body?.material === "string"
            ? req.body.material.trim()
            : "";

        const subj = db
          .prepare("SELECT id, name FROM subjects WHERE id = ? AND user_id = ?")
          .get(subjectId, req.user!.id) as
          | { id: string; name: string }
          | undefined;

        if (!subj) {
          res.status(400).json({
            error: "Seleziona prima una materia dai tuoi Compiti.",
          });
          return;
        }
        if (!topicTitle && !material) {
          res.status(400).json({
            error: "Seleziona un argomento o scrivi del testo da cui generare le flashcard.",
          });
          return;
        }

        const generated = await generateFlashcardsWithGemini({
          subjectName: subj.name,
          topicTitle: topicTitle || subj.name,
          material,
        });

        const nowIso = new Date().toISOString();
        const created = [];
        db.exec("BEGIN");
        try {
          const stmt = db.prepare(
            "INSERT INTO flashcards (id, user_id, subject_id, subject_name, topic_title, front, back, known_count, unknown_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)"
          );
          for (const card of generated) {
            const id = crypto.randomUUID();
            stmt.run(
              id,
              req.user!.id,
              subj.id,
              subj.name,
              topicTitle,
              card.front,
              card.back,
              nowIso
            );
            created.push({
              id,
              subjectId: subj.id,
              subjectName: subj.name,
              topicTitle,
              front: card.front,
              back: card.back,
              knownCount: 0,
              unknownCount: 0,
              lastReviewedAt: null,
              createdAt: nowIso,
            });
          }
          db.exec("COMMIT");
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }

        res.status(201).json({ flashcards: created });
      } catch (err) {
        console.error("Errore generazione flashcard:", err);
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : "Impossibile generare le flashcard in questo momento.",
        });
      }
    }
  );

  router.post(
    "/flashcards/:id/review",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const known = Boolean(req.body?.known);
      const nowIso = new Date().toISOString();
      const col = known ? "known_count" : "unknown_count";
      const info = db
        .prepare(
          `UPDATE flashcards SET ${col} = ${col} + 1, last_reviewed_at = ? WHERE id = ? AND user_id = ?`
        )
        .run(nowIso, req.params.id, req.user!.id);

      if (info.changes === 0) {
        res.status(404).json({ error: "Flashcard non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  router.delete(
    "/flashcards/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM flashcards WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Flashcard non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------------- VERIFICA (SIMULAZIONE) ----------------

  router.get(
    "/exams",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const mondayResetOccurred = applyWeeklyMondayResetIfNeeded(req.user!.id);
      const rows = db
        .prepare(
          `SELECT id, subject_id, subject_name, exam_date, topic, format_desc, material, questions_json, answers_json, correction_json, score_tenths, duration_seconds, elapsed_seconds, status, created_at, completed_at
           FROM exams
           WHERE user_id = ?
           ORDER BY exam_date ASC, created_at DESC`
        )
        .all(req.user!.id) as Array<{
        id: string;
        subject_id: string | null;
        subject_name: string;
        exam_date: string;
        topic: string;
        format_desc: string;
        material: string;
        questions_json: string;
        answers_json: string | null;
        correction_json: string | null;
        score_tenths: number | null;
        duration_seconds: number;
        elapsed_seconds: number;
        status: "programmata" | "completata";
        created_at: string;
        completed_at: string | null;
      }>;

      res.json({
        mondayResetOccurred,
        exams: rows.map((r) => ({
          id: r.id,
          subjectId: r.subject_id,
          subjectName: r.subject_name,
          examDate: r.exam_date,
          topic: r.topic,
          formatDesc: r.format_desc,
          material: r.material,
          questions: JSON.parse(r.questions_json || "[]"),
          answers: r.answers_json ? JSON.parse(r.answers_json) : null,
          corrections: r.correction_json ? JSON.parse(r.correction_json) : null,
          scoreTenths: r.score_tenths,
          durationSeconds: r.duration_seconds,
          elapsedSeconds: r.elapsed_seconds,
          status: r.status,
          createdAt: r.created_at,
          completedAt: r.completed_at,
        })),
      });
    }
  );

  router.post(
    "/exams/generate",
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const subjectId =
          typeof req.body?.subjectId === "string"
            ? req.body.subjectId.trim()
            : "";
        const promptText =
          typeof req.body?.promptText === "string"
            ? req.body.promptText.trim()
            : "";

        if (!subjectId) {
          res.status(400).json({
            error: "Seleziona una materia toccando una delle materie create in Compiti.",
          });
          return;
        }
        const subj = db
          .prepare("SELECT id, name FROM subjects WHERE id = ? AND user_id = ?")
          .get(subjectId, req.user!.id) as
          | { id: string; name: string }
          | undefined;

        if (!subj) {
          res.status(400).json({
            error: "Materia non trovata nei tuoi Compiti.",
          });
          return;
        }
        if (promptText.length < 20) {
          res.status(400).json({
            error:
              "Scrivi giorno, argomento, formato desiderato e incolla il materiale di studio nel campo prompt.",
          });
          return;
        }

        const generated = await generateExamFromPrompt({
          subjectName: subj.name,
          promptText,
          todayISO: getRomeDateISO(),
        });

        const id = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        const durationSeconds = generated.durationMinutes * 60;

        db.prepare(
          `INSERT INTO exams (id, user_id, subject_id, subject_name, exam_date, topic, format_desc, material, questions_json, duration_seconds, elapsed_seconds, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'programmata', ?)`
        ).run(
          id,
          req.user!.id,
          subj.id,
          subj.name,
          generated.examDate,
          generated.topic,
          generated.formatDesc,
          promptText,
          JSON.stringify(generated.questions),
          durationSeconds,
          nowIso
        );

        res.status(201).json({
          exam: {
            id,
            subjectId: subj.id,
            subjectName: subj.name,
            examDate: generated.examDate,
            topic: generated.topic,
            formatDesc: generated.formatDesc,
            material: promptText,
            questions: generated.questions,
            answers: null,
            corrections: null,
            scoreTenths: null,
            durationSeconds,
            elapsedSeconds: 0,
            status: "programmata",
            createdAt: nowIso,
            completedAt: null,
          },
        });
      } catch (err) {
        console.error("Errore generazione verifica:", err);
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : "Errore nella generazione della simulazione di verifica.",
        });
      }
    }
  );

  router.post(
    "/exams/:id/submit",
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const examRow = db
          .prepare(
            "SELECT id, subject_name, topic, questions_json FROM exams WHERE id = ? AND user_id = ?"
          )
          .get(req.params.id, req.user!.id) as
          | {
              id: string;
              subject_name: string;
              topic: string;
              questions_json: string;
            }
          | undefined;

        if (!examRow) {
          res.status(404).json({ error: "Verifica non trovata." });
          return;
        }

        const questions = JSON.parse(
          examRow.questions_json
        ) as GeneratedQuestion[];
        const userAnswers =
          req.body?.answers && typeof req.body.answers === "object"
            ? (req.body.answers as Record<string, string>)
            : {};
        const elapsedSeconds = Math.max(
          0,
          Number(req.body?.elapsedSeconds) || 0
        );

        const { corrections, scoreTenths } = await evaluateExamSubmission({
          subjectName: examRow.subject_name,
          topic: examRow.topic,
          questions,
          userAnswers,
        });

        const completedAt = new Date().toISOString();
        db.prepare(
          `UPDATE exams
           SET answers_json = ?, correction_json = ?, score_tenths = ?, elapsed_seconds = ?, status = 'completata', completed_at = ?
           WHERE id = ? AND user_id = ?`
        ).run(
          JSON.stringify(userAnswers),
          JSON.stringify(corrections),
          scoreTenths,
          elapsedSeconds,
          completedAt,
          req.params.id,
          req.user!.id
        );

        res.json({
          ok: true,
          scoreTenths,
          corrections,
          elapsedSeconds,
          completedAt,
        });
      } catch (err) {
        console.error("Errore correzione verifica:", err);
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : "Errore durante la correzione della verifica.",
        });
      }
    }
  );

  router.delete(
    "/exams/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM exams WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Verifica non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------------- NOTE ----------------

  router.get(
    "/notes",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const rows = db
        .prepare(
          "SELECT id, title, content, subject_name, created_at, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC"
        )
        .all(req.user!.id) as Array<{
        id: string;
        title: string;
        content: string;
        subject_name: string;
        created_at: string;
        updated_at: string;
      }>;
      res.json({
        notes: rows.map((r) => ({
          id: r.id,
          title: r.title,
          content: r.content,
          subjectName: r.subject_name,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })),
      });
    }
  );

  router.post(
    "/notes",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const title =
        typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const content =
        typeof req.body?.content === "string" ? req.body.content.trim() : "";
      const subjectName =
        typeof req.body?.subjectName === "string"
          ? req.body.subjectName.trim()
          : "";

      if (!title && !content) {
        res.status(400).json({ error: "Scrivi almeno un titolo o un testo per la nota." });
        return;
      }
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const finalTitle = title || "Nota rapida";
      db.prepare(
        "INSERT INTO notes (id, user_id, title, content, subject_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(
        id,
        req.user!.id,
        finalTitle,
        content,
        subjectName,
        nowIso,
        nowIso
      );
      res.status(201).json({
        note: {
          id,
          title: finalTitle,
          content,
          subjectName,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      });
    }
  );

  router.patch(
    "/notes/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const existing = db
        .prepare(
          "SELECT id, title, content, subject_name FROM notes WHERE id = ? AND user_id = ?"
        )
        .get(req.params.id, req.user!.id) as
        | { id: string; title: string; content: string; subject_name: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: "Nota non trovata." });
        return;
      }
      const title =
        typeof req.body?.title === "string"
          ? req.body.title.trim() || "Nota rapida"
          : existing.title;
      const content =
        typeof req.body?.content === "string"
          ? req.body.content
          : existing.content;
      const subjectName =
        typeof req.body?.subjectName === "string"
          ? req.body.subjectName.trim()
          : existing.subject_name;
      const nowIso = new Date().toISOString();

      db.prepare(
        "UPDATE notes SET title = ?, content = ?, subject_name = ?, updated_at = ? WHERE id = ? AND user_id = ?"
      ).run(title, content, subjectName, nowIso, req.params.id, req.user!.id);

      res.json({ ok: true, updatedAt: nowIso });
    }
  );

  router.delete(
    "/notes/:id",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const info = db
        .prepare("DELETE FROM notes WHERE id = ? AND user_id = ?")
        .run(req.params.id, req.user!.id);
      if (info.changes === 0) {
        res.status(404).json({ error: "Nota non trovata." });
        return;
      }
      res.json({ ok: true });
    }
  );

  // ---------------- TIMER & STATISTICHE ----------------

  router.get(
    "/stats",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const studyRows = db
        .prepare(
          "SELECT id, mode, duration_minutes, subject_name, study_date, completed_at FROM study_sessions WHERE user_id = ? ORDER BY completed_at DESC"
        )
        .all(req.user!.id) as Array<{
        id: string;
        mode: "pomodoro" | "pausa_breve" | "pausa_lunga";
        duration_minutes: number;
        subject_name: string;
        study_date: string;
        completed_at: string;
      }>;

      const pomodoroSessions = studyRows.filter((s) => s.mode === "pomodoro");
      const totalMinutes = pomodoroSessions.reduce(
        (sum, s) => sum + s.duration_minutes,
        0
      );
      const streakDays = computeStreakDays(
        pomodoroSessions.map((s) => s.study_date),
        getRomeDateISO()
      );

      // Voti delle simulazioni per materia (sempre salvati)
      const gradeRows = db
        .prepare(
          "SELECT id, subject_name, topic, exam_date, score_tenths, completed_at FROM exams WHERE user_id = ? AND status = 'completata' AND score_tenths IS NOT NULL ORDER BY completed_at DESC"
        )
        .all(req.user!.id) as Array<{
        id: string;
        subject_name: string;
        topic: string;
        exam_date: string;
        score_tenths: number;
        completed_at: string;
      }>;

      const bySubjectMap = new Map<
        string,
        { subjectName: string; scores: number[]; count: number }
      >();
      for (const g of gradeRows) {
        const entry = bySubjectMap.get(g.subject_name) ?? {
          subjectName: g.subject_name,
          scores: [],
          count: 0,
        };
        entry.scores.push(g.score_tenths);
        entry.count++;
        bySubjectMap.set(g.subject_name, entry);
      }

      const subjectGrades = Array.from(bySubjectMap.values()).map((entry) => ({
        subjectName: entry.subjectName,
        average:
          Math.round(
            (entry.scores.reduce((a, b) => a + b, 0) / entry.count) * 10
          ) / 10,
        count: entry.count,
        latestScore: entry.scores[0],
      }));

      res.json({
        totalSessions: pomodoroSessions.length,
        totalMinutes,
        streakDays,
        recentSessions: studyRows.slice(0, 20).map((s) => ({
          id: s.id,
          mode: s.mode,
          durationMinutes: s.duration_minutes,
          subjectName: s.subject_name,
          studyDate: s.study_date,
          completedAt: s.completed_at,
        })),
        subjectGrades,
        gradeHistory: gradeRows.map((g) => ({
          id: g.id,
          subjectName: g.subject_name,
          topic: g.topic,
          examDate: g.exam_date,
          scoreTenths: g.score_tenths,
          completedAt: g.completed_at,
        })),
      });
    }
  );

  router.post(
    "/study-sessions",
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const mode =
        req.body?.mode === "pausa_breve" || req.body?.mode === "pausa_lunga"
          ? req.body.mode
          : "pomodoro";
      const durationMinutes = Math.max(
        1,
        Math.min(180, Number(req.body?.durationMinutes) || 25)
      );
      const subjectName =
        typeof req.body?.subjectName === "string"
          ? req.body.subjectName.trim()
          : "";
      const studyDate = getRomeDateISO();
      const completedAt = new Date().toISOString();
      const id = crypto.randomUUID();

      db.prepare(
        "INSERT INTO study_sessions (id, user_id, mode, duration_minutes, subject_name, study_date, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(
        id,
        req.user!.id,
        mode,
        durationMinutes,
        subjectName,
        studyDate,
        completedAt
      );

      res.status(201).json({ ok: true, id });
    }
  );

  return router;
}
