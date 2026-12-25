import Database from "better-sqlite3";
import { mkdirSync } from "fs";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import { DATA_DIR, IS_PRODUCTION } from "./env.js";
mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(`${DATA_DIR}/app.db`);
db.exec(`CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, tab TEXT, file TEXT, created TEXT, owner TEXT);
CREATE TABLE IF NOT EXISTS mappings (sheetId TEXT, tab TEXT, mapping TEXT, header TEXT, PRIMARY KEY(sheetId,tab));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, passwordHash TEXT, role TEXT DEFAULT 'user', created TEXT);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  month TEXT,
  officer TEXT,
  branch TEXT,
  area TEXT,
  region TEXT,
  paper TEXT DEFAULT 'A4',
  rows_per_page INTEGER DEFAULT 30,
  source TEXT DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER DEFAULT 1,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_schedules_owner_updated ON schedules(owner, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_schedules_owner_deleted ON schedules(owner, deleted_at);

CREATE TABLE IF NOT EXISTS schedule_rows (
  id TEXT PRIMARY KEY,
  schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT DEFAULT '',
  member_no TEXT DEFAULT '',
  prev_date TEXT DEFAULT '',
  kisti_no TEXT DEFAULT '',
  scheduled_date TEXT DEFAULT '',
  amount TEXT DEFAULT '',
  actual_date TEXT DEFAULT '',
  actual_amount TEXT DEFAULT '',
  savings TEXT DEFAULT '',
  comment TEXT DEFAULT '',
  red TEXT DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_rows_schedule_pos ON schedule_rows(schedule_id, position);
CREATE INDEX IF NOT EXISTS idx_schedule_rows_schedule_id ON schedule_rows(schedule_id);`);

function nowIso() { return new Date().toISOString(); }

function migrateSchedules() {
  const cols = db.prepare("PRAGMA table_info(schedules)").all() as { name: string }[];
  const colNames = new Set(cols.map(c => c.name));
  if (!colNames.has("paper")) db.exec("ALTER TABLE schedules ADD COLUMN paper TEXT DEFAULT 'A4'");
  if (!colNames.has("rows_per_page")) db.exec("ALTER TABLE schedules ADD COLUMN rows_per_page INTEGER DEFAULT 30");
  if (!colNames.has("source")) db.exec("ALTER TABLE schedules ADD COLUMN source TEXT DEFAULT 'manual'");
  if (!colNames.has("version")) db.exec("ALTER TABLE schedules ADD COLUMN version INTEGER DEFAULT 1");
  if (!colNames.has("deleted_at")) db.exec("ALTER TABLE schedules ADD COLUMN deleted_at TEXT");
}

function migrateScheduleRows() {
  const cols = db.prepare("PRAGMA table_info(schedule_rows)").all() as { name: string }[];
  const colNames = new Set(cols.map(c => c.name));
  if (!colNames.has("red")) db.exec("ALTER TABLE schedule_rows ADD COLUMN red TEXT DEFAULT '{}'");
  if (!colNames.has("scheduled_date")) db.exec("ALTER TABLE schedule_rows ADD COLUMN scheduled_date TEXT DEFAULT ''");
  if (!colNames.has("actual_date")) db.exec("ALTER TABLE schedule_rows ADD COLUMN actual_date TEXT DEFAULT ''");
  if (!colNames.has("actual_amount")) db.exec("ALTER TABLE schedule_rows ADD COLUMN actual_amount TEXT DEFAULT ''");
  if (!colNames.has("savings")) db.exec("ALTER TABLE schedule_rows ADD COLUMN savings TEXT DEFAULT ''");
  if (!colNames.has("comment")) db.exec("ALTER TABLE schedule_rows ADD COLUMN comment TEXT DEFAULT ''");
}

function migrateHistory() {
  const cols = db.prepare("PRAGMA table_info(history)").all() as { name: string }[];
  if (!cols.some(c => c.name === "owner")) db.exec("ALTER TABLE history ADD COLUMN owner TEXT");
}

migrateSchedules();
migrateScheduleRows();
migrateHistory();

// Seed default admin if no users exist
const userCount = db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number };
if (userCount.c === 0) {
  const password = process.env.ADMIN_PASSWORD || (IS_PRODUCTION ? "" : "admin");
  if (IS_PRODUCTION && password.length < 8) {
    throw new Error("No users exist yet. Set ADMIN_PASSWORD (at least 8 characters) to create the first admin account.");
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare("INSERT INTO users (username, passwordHash, role, created) VALUES (?, ?, 'admin', datetime('now'))").run("admin", hash);
}
export default db;
export { randomUUID, nowIso };
