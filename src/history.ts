import db, { nowIso } from "./db.js";
import { Session } from "./auth/sessions.js";

export interface HistoryEntry {
  id: number;
  tab: string;
  file: string;
  created: string;
  owner: string | null;
}

type Viewer = Pick<Session, "user" | "role">;

// PDFs made before owners were recorded have no owner; only admins can still see those.
const VISIBLE = "(owner = ? OR (owner IS NULL AND ? = 'admin'))";

export function addHistory(owner: string, tab: string, file: string): void {
  db.prepare("INSERT INTO history (owner, tab, file, created) VALUES (?, ?, ?, ?)").run(owner, tab, file, nowIso());
}

export function listHistory(viewer: Viewer, limit: number): HistoryEntry[] {
  return db.prepare(`SELECT * FROM history WHERE ${VISIBLE} ORDER BY id DESC LIMIT ?`)
    .all(viewer.user, viewer.role, limit) as HistoryEntry[];
}

export function findHistoryFile(viewer: Viewer, file: string): HistoryEntry | null {
  const entry = db.prepare(`SELECT * FROM history WHERE file = ? AND ${VISIBLE}`).get(file, viewer.user, viewer.role);
  return (entry as HistoryEntry | undefined) ?? null;
}
