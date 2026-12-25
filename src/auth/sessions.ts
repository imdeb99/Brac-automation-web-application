import { createHash, randomBytes } from "crypto";
import db from "../db.js";
import { SESSION_TTL_MS } from "../env.js";

export interface Session {
  userId: number;
  user: string;
  role: string;
  expiresAt: number;
}

// Only the hash is stored, so a leaked database does not leak usable sessions.
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(userId: number): string {
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  const token = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .run(hashToken(token), userId, now + SESSION_TTL_MS);
  return token;
}

/** Reads the user and role live, so deleting or demoting a user takes effect immediately. */
export function findSession(token: string | undefined): Session | null {
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.id AS userId, u.username AS user, u.role AS role, s.expires_at AS expiresAt
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(hashToken(token), Date.now()) as Session | undefined;
  return row ?? null;
}

export function renewSession(token: string): void {
  db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(Date.now() + SESSION_TTL_MS, hashToken(token));
}

export function destroySession(token: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export function destroyUserSessions(userId: number): void {
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}
