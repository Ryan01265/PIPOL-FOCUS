import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import { db } from "./db.ts";

export const SESSION_COOKIE_NAME = "pipol_session";
const SESSION_DURATION_DAYS = 30;
const BCRYPT_ROUNDS = 10;

export interface AuthUser {
  id: string;
  username: string;
  usernameLower: string;
  isAdmin: boolean;
  legacyImported: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

/**
 * Esegue l'hash sicuro della password tramite bcryptjs.
 * La password in chiaro non viene mai salvata né restituita al client.
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Confronto a tempo costante tra due stringhe di token SHA-256.
 */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

/**
 * Crea una nuova sessione persistente nel database e imposta il cookie HttpOnly.
 */
export function createUserSession(
  userId: string,
  req: Request,
  res: Response
): void {
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(
    now.getTime() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000
  );

  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());

  // Rimuove eventuali sessioni scadute di questo utente
  db.prepare(
    "DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?"
  ).run(userId, now.toISOString());

  setSessionCookie(rawToken, expires, req, res);
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.split(",")[0].trim() === "https") {
    return true;
  }
  return false;
}

function setSessionCookie(
  rawToken: string,
  expires: Date,
  req: Request,
  res: Response
): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    `Expires=${expires.toUTCString()}`,
    `Max-Age=${SESSION_DURATION_DAYS * 24 * 60 * 60}`,
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function parseCookieHeader(
  cookieHeader: string | undefined
): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(value);
    }
  }
  return cookies;
}

export function getUserFromRequest(req: Request): AuthUser | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT u.id, u.username, u.username_lower, u.is_admin, u.legacy_imported
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, nowIso) as
    | {
        id: string;
        username: string;
        username_lower: string;
        is_admin: number;
        legacy_imported: number;
      }
    | undefined;

  if (!row) return null;

  return {
    id: row.id,
    username: row.username,
    usernameLower: row.username_lower,
    isAdmin: row.is_admin === 1 || row.username_lower === "ryan",
    legacyImported: row.legacy_imported === 1,
  };
}

/**
 * Verifica CSRF per richieste cookie-authenticated che modificano stato.
 */
function verifyCsrfHeaderOrOrigin(req: Request): boolean {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return true;
  }
  if (req.headers["x-requested-with"] === "PipolFocus") {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "")
    .toString()
    .split(",")[0]
    .trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Middleware obbligatorio su tutte le route protette dell'app.
 * Blocca qualsiasi accesso non autenticato e associa req.user.
 */
export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!verifyCsrfHeaderOrOrigin(req)) {
    res.status(403).json({ error: "Richiesta non autorizzata." });
    return;
  }
  const user = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: "Sessione non valida o scaduta. Accedi di nuovo." });
    return;
  }
  req.user = user;
  next();
}

export function requireOwnerRyan(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user || req.user.usernameLower !== "ryan") {
    res.status(403).json({
      error: "Sezione riservata esclusivamente all'account proprietario Ryan.",
    });
    return;
  }
  next();
}
