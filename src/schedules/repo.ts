import db, { randomUUID, nowIso } from "../db.js";
import { parseAmount } from "../utils/bengaliDigits.js";

export interface Schedule {
  id: string;
  owner: string;
  title: string;
  month: string | null;
  officer: string | null;
  branch: string | null;
  area: string | null;
  region: string | null;
  paper: string;
  rows_per_page: number;
  source: string;
  created_at: string;
  updated_at: string;
  version: number;
  deleted_at: string | null;
}

export interface ScheduleRow {
  id: string;
  schedule_id: string;
  position: number;
  name: string;
  member_no: string;
  prev_date: string;
  kisti_no: string;
  scheduled_date: string;
  amount: string;
  actual_date: string;
  actual_amount: string;
  savings: string;
  comment: string;
  red: string;
  updated_at: string;
}

export interface RowInput {
  name?: string;
  member_no?: string;
  prev_date?: string;
  kisti_no?: string;
  scheduled_date?: string;
  amount?: string;
  actual_date?: string;
  actual_amount?: string;
  savings?: string;
  comment?: string;
  red?: Record<string, boolean>;
}

export interface ScheduleWithRows extends Schedule {
  rows: ScheduleRow[];
}

function rowToSchedule(r: any): Schedule {
  return {
    id: r.id,
    owner: r.owner,
    title: r.title,
    month: r.month,
    officer: r.officer,
    branch: r.branch,
    area: r.area,
    region: r.region,
    paper: r.paper,
    rows_per_page: r.rows_per_page,
    source: r.source,
    created_at: r.created_at,
    updated_at: r.updated_at,
    version: r.version,
    deleted_at: r.deleted_at,
  };
}

function rowToScheduleRow(r: any): ScheduleRow {
  return {
    id: r.id,
    schedule_id: r.schedule_id,
    position: r.position,
    name: r.name,
    member_no: r.member_no,
    prev_date: r.prev_date,
    kisti_no: r.kisti_no,
    scheduled_date: r.scheduled_date,
    amount: r.amount,
    actual_date: r.actual_date,
    actual_amount: r.actual_amount,
    savings: r.savings,
    comment: r.comment,
    red: r.red,
    updated_at: r.updated_at,
  };
}

export function listSchedules(owner: string, includeDeleted = false): Schedule[] {
  const sql = includeDeleted
    ? "SELECT * FROM schedules WHERE owner = ? ORDER BY updated_at DESC"
    : "SELECT * FROM schedules WHERE owner = ? AND deleted_at IS NULL ORDER BY updated_at DESC";
  return db.prepare(sql).all(owner).map(rowToSchedule);
}

export function getSchedule(owner: string, id: string): ScheduleWithRows | null {
  const schedule = db.prepare("SELECT * FROM schedules WHERE id = ? AND owner = ? AND deleted_at IS NULL").get(id, owner) as any;
  if (!schedule) return null;
  const rows = db.prepare("SELECT * FROM schedule_rows WHERE schedule_id = ? ORDER BY position").all(id).map(rowToScheduleRow);
  return { ...rowToSchedule(schedule), rows };
}

export function createSchedule(owner: string, data: {
  title: string;
  month?: string;
  officer?: string;
  branch?: string;
  area?: string;
  region?: string;
  paper?: string;
  rows_per_page?: number;
  source?: string;
}): Schedule {
  const now = nowIso();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO schedules (id, owner, title, month, officer, branch, area, region, paper, rows_per_page, source, created_at, updated_at, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    id, owner, data.title, data.month || null, data.officer || null, data.branch || null,
    data.area || null, data.region || null, data.paper || "A4", data.rows_per_page || 30,
    data.source || "manual", now, now
  );
  return rowToSchedule(db.prepare("SELECT * FROM schedules WHERE id = ?").get(id));
}

export function updateScheduleMeta(owner: string, id: string, patch: Partial<Omit<Schedule, "id" | "owner" | "created_at" | "version">> & { version: number }): Schedule | null {
  const existing = db.prepare("SELECT * FROM schedules WHERE id = ? AND owner = ? AND deleted_at IS NULL").get(id, owner) as any;
  if (!existing) return null;
  if (existing.version !== patch.version) {
    const err = new Error("VERSION_MISMATCH");
    (err as any).status = 409;
    throw err;
  }
  const now = nowIso();
  const fields: string[] = [];
  const values: any[] = [];
  for (const [key, val] of Object.entries(patch)) {
    if (key === "version") continue;
    const col = key.replace(/([A-Z])/g, "_$1").toLowerCase();
    fields.push(`${col} = ?`);
    values.push(val ?? null);
  }
  fields.push("updated_at = ?", "version = version + 1");
  values.push(now);
  values.push(id, owner);
  db.prepare(`UPDATE schedules SET ${fields.join(", ")} WHERE id = ? AND owner = ?`).run(...values);
  return rowToSchedule(db.prepare("SELECT * FROM schedules WHERE id = ?").get(id));
}

export function duplicateSchedule(owner: string, id: string, options: { title: string; month?: string; clearRows?: boolean }): ScheduleWithRows | null {
  const src = getSchedule(owner, id);
  if (!src) return null;
  const now = nowIso();
  const newId = randomUUID();
  db.prepare(`
    INSERT INTO schedules (id, owner, title, month, officer, branch, area, region, paper, rows_per_page, source, created_at, updated_at, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    newId, owner, options.title,
    options.month ?? src.month, src.officer, src.branch, src.area, src.region,
    src.paper, src.rows_per_page, src.source, now, now
  );
  if (!options.clearRows && src.rows.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO schedule_rows (id, schedule_id, position, name, member_no, prev_date, kisti_no, scheduled_date, amount, actual_date, actual_amount, savings, comment, red, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const tx = db.transaction(() => {
      for (const r of src.rows) {
        stmt.run(randomUUID(), newId, r.position, r.name, r.member_no, r.prev_date, r.kisti_no, r.scheduled_date, r.amount, r.actual_date, r.actual_amount, r.savings, r.comment, r.red, now);
      }
    });
    tx();
  }
  return getSchedule(owner, newId);
}

export function softDeleteSchedule(owner: string, id: string): boolean {
  const now = nowIso();
  const res = db.prepare("UPDATE schedules SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND owner = ? AND deleted_at IS NULL").run(now, now, id, owner);
  return res.changes > 0;
}

export function restoreSchedule(owner: string, id: string): Schedule | null {
  const now = nowIso();
  const res = db.prepare("UPDATE schedules SET deleted_at = NULL, updated_at = ?, version = version + 1 WHERE id = ? AND owner = ? AND deleted_at IS NOT NULL").run(now, id, owner);
  if (res.changes === 0) return null;
  return rowToSchedule(db.prepare("SELECT * FROM schedules WHERE id = ?").get(id));
}

function renumberPositions(scheduleId: string) {
  const rows = db.prepare("SELECT id FROM schedule_rows WHERE schedule_id = ? ORDER BY position").all(scheduleId) as { id: string }[];
  const stmt = db.prepare("UPDATE schedule_rows SET position = ?, updated_at = ? WHERE id = ?");
  const now = nowIso();
  for (let i = 0; i < rows.length; i++) {
    stmt.run(i + 1, now, rows[i].id);
  }
}

export function addRow(owner: string, scheduleId: string, data: RowInput & { afterPosition?: number }): ScheduleRow | null {
  const schedule = db.prepare("SELECT id FROM schedules WHERE id = ? AND owner = ? AND deleted_at IS NULL").get(scheduleId, owner) as any;
  if (!schedule) return null;
  const rowCount = db.prepare("SELECT COUNT(*) as c FROM schedule_rows WHERE schedule_id = ?").get(scheduleId) as { c: number };
  if (rowCount.c >= 5000) {
    const err = new Error("MAX_ROWS_EXCEEDED");
    (err as any).status = 400;
    throw err;
  }
  const afterPos = data.afterPosition ?? rowCount.c;
  const now = nowIso();
  const id = randomUUID();
  const tx = db.transaction(() => {
    db.prepare("UPDATE schedule_rows SET position = position + 1, updated_at = ? WHERE schedule_id = ? AND position > ?").run(now, scheduleId, afterPos);
    db.prepare(`
      INSERT INTO schedule_rows (id, schedule_id, position, name, member_no, prev_date, kisti_no, scheduled_date, amount, actual_date, actual_amount, savings, comment, red, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, scheduleId, afterPos + 1,
      data.name || "", data.member_no || "", data.prev_date || "", data.kisti_no || "",
      data.scheduled_date || "", data.amount || "", data.actual_date || "", data.actual_amount || "",
      data.savings || "", data.comment || "", JSON.stringify(data.red || {}), now
    );
    db.prepare("UPDATE schedules SET updated_at = ?, version = version + 1 WHERE id = ?").run(now, scheduleId);
  });
  tx();
  return rowToScheduleRow(db.prepare("SELECT * FROM schedule_rows WHERE id = ?").get(id));
}

/** The editor sends one flag at a time, so merge instead of replacing the other cells' flags. */
function mergeRedFlags(stored: string, patch: Record<string, boolean>): Record<string, boolean> {
  let merged: Record<string, boolean> = {};
  try {
    merged = { ...JSON.parse(stored) };
  } catch {
    // unreadable flags are treated as "nothing is red"
  }
  for (const [key, value] of Object.entries(patch)) {
    delete merged[key.replace(/[A-Z]/g, c => "_" + c.toLowerCase())]; // legacy snake_case spelling
    merged[key] = value;
  }
  return merged;
}

export function updateRow(owner: string, rowId: string, patch: Partial<Omit<ScheduleRow, "id" | "schedule_id" | "position" | "updated_at">> & { red?: Record<string, boolean> }): ScheduleRow | null {
  const row = db.prepare(`
    SELECT sr.* FROM schedule_rows sr
    JOIN schedules s ON sr.schedule_id = s.id
    WHERE sr.id = ? AND s.owner = ? AND s.deleted_at IS NULL
  `).get(rowId, owner) as any;
  if (!row) return null;
  const now = nowIso();
  const fields: string[] = [];
  const values: any[] = [];
  for (const [key, val] of Object.entries(patch)) {
    if (key === "red") {
      if (val === undefined) continue;
      fields.push(`red = ?`);
      values.push(JSON.stringify(mergeRedFlags(row.red, val as Record<string, boolean>)));
    } else {
      const col = key.replace(/([A-Z])/g, "_$1").toLowerCase();
      fields.push(`${col} = ?`);
      values.push(val ?? "");
    }
  }
  if (fields.length === 0) return rowToScheduleRow(row);
  fields.push("updated_at = ?");
  values.push(now);
  values.push(rowId);
  db.prepare(`UPDATE schedule_rows SET ${fields.join(", ")} WHERE id = ?`).run(...values);
  db.prepare("UPDATE schedules SET updated_at = ?, version = version + 1 WHERE id = ?").run(now, row.schedule_id);
  return rowToScheduleRow(db.prepare("SELECT * FROM schedule_rows WHERE id = ?").get(rowId));
}

export function deleteRow(owner: string, rowId: string): boolean {
  const row = db.prepare(`
    SELECT sr.* FROM schedule_rows sr
    JOIN schedules s ON sr.schedule_id = s.id
    WHERE sr.id = ? AND s.owner = ? AND s.deleted_at IS NULL
  `).get(rowId, owner) as any;
  if (!row) return false;
  const scheduleId = row.schedule_id;
  const position = row.position;
  const now = nowIso();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM schedule_rows WHERE id = ?").run(rowId);
    db.prepare("UPDATE schedule_rows SET position = position - 1, updated_at = ? WHERE schedule_id = ? AND position > ?").run(now, scheduleId, position);
    db.prepare("UPDATE schedules SET updated_at = ?, version = version + 1 WHERE id = ?").run(now, scheduleId);
  });
  tx();
  return true;
}

export function moveRow(owner: string, rowId: string, toPosition: number): ScheduleRow | null {
  const row = db.prepare(`
    SELECT sr.* FROM schedule_rows sr
    JOIN schedules s ON sr.schedule_id = s.id
    WHERE sr.id = ? AND s.owner = ? AND s.deleted_at IS NULL
  `).get(rowId, owner) as any;
  if (!row) return null;
  const scheduleId = row.schedule_id;
  const fromPosition = row.position;
  const maxPos = db.prepare("SELECT COUNT(*) as c FROM schedule_rows WHERE schedule_id = ?").get(scheduleId) as { c: number };
  if (toPosition < 1 || toPosition > maxPos.c) {
    const err = new Error("INVALID_POSITION");
    (err as any).status = 400;
    throw err;
  }
  if (fromPosition === toPosition) return rowToScheduleRow(row);
  const now = nowIso();
  const tx = db.transaction(() => {
    if (fromPosition < toPosition) {
      db.prepare("UPDATE schedule_rows SET position = position - 1, updated_at = ? WHERE schedule_id = ? AND position > ? AND position <= ?").run(now, scheduleId, fromPosition, toPosition);
    } else {
      db.prepare("UPDATE schedule_rows SET position = position + 1, updated_at = ? WHERE schedule_id = ? AND position >= ? AND position < ?").run(now, scheduleId, toPosition, fromPosition);
    }
    db.prepare("UPDATE schedule_rows SET position = ?, updated_at = ? WHERE id = ?").run(toPosition, now, rowId);
    db.prepare("UPDATE schedules SET updated_at = ?, version = version + 1 WHERE id = ?").run(now, scheduleId);
  });
  tx();
  return rowToScheduleRow(db.prepare("SELECT * FROM schedule_rows WHERE id = ?").get(rowId));
}

export function bulkInsertRows(owner: string, scheduleId: string, afterPosition: number, rows: RowInput[]): ScheduleRow[] {
  const schedule = db.prepare("SELECT id FROM schedules WHERE id = ? AND owner = ? AND deleted_at IS NULL").get(scheduleId, owner) as any;
  if (!schedule) {
    const err = new Error("NOT_FOUND");
    (err as any).status = 404;
    throw err;
  }
  const rowCount = db.prepare("SELECT COUNT(*) as c FROM schedule_rows WHERE schedule_id = ?").get(scheduleId) as { c: number };
  if (rowCount.c + rows.length >= 5000) {
    const err = new Error("MAX_ROWS_EXCEEDED");
    (err as any).status = 400;
    throw err;
  }
  const now = nowIso();
  const inserted: ScheduleRow[] = [];
  const tx = db.transaction(() => {
    db.prepare("UPDATE schedule_rows SET position = position + ?, updated_at = ? WHERE schedule_id = ? AND position > ?").run(rows.length, now, scheduleId, afterPosition);
    const stmt = db.prepare(`
      INSERT INTO schedule_rows (id, schedule_id, position, name, member_no, prev_date, kisti_no, scheduled_date, amount, actual_date, actual_amount, savings, comment, red, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < rows.length; i++) {
      const id = randomUUID();
      const pos = afterPosition + 1 + i;
      const r = rows[i];
      const values = [
        r.name || "", r.member_no || "", r.prev_date || "", r.kisti_no || "",
        r.scheduled_date || "", r.amount || "", r.actual_date || "", r.actual_amount || "",
        r.savings || "", r.comment || "", JSON.stringify(r.red || {}),
      ] as const;
      stmt.run(id, scheduleId, pos, ...values, now);
      inserted.push({
        id, schedule_id: scheduleId, position: pos,
        name: values[0], member_no: values[1], prev_date: values[2], kisti_no: values[3],
        scheduled_date: values[4], amount: values[5], actual_date: values[6], actual_amount: values[7],
        savings: values[8], comment: values[9], red: values[10], updated_at: now,
      });
    }
    db.prepare("UPDATE schedules SET updated_at = ?, version = version + 1 WHERE id = ?").run(now, scheduleId);
  });
  tx();
  return inserted;
}

export function replaceAllRows(owner: string, scheduleId: string, rows: RowInput[]): ScheduleRow[] {
  const schedule = db.prepare("SELECT id FROM schedules WHERE id = ? AND owner = ? AND deleted_at IS NULL").get(scheduleId, owner) as any;
  if (!schedule) {
    const err = new Error("NOT_FOUND");
    (err as any).status = 404;
    throw err;
  }
  if (rows.length > 5000) {
    const err = new Error("MAX_ROWS_EXCEEDED");
    (err as any).status = 400;
    throw err;
  }
  const now = nowIso();
  const inserted: ScheduleRow[] = [];
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM schedule_rows WHERE schedule_id = ?").run(scheduleId);
    const stmt = db.prepare(`
      INSERT INTO schedule_rows (id, schedule_id, position, name, member_no, prev_date, kisti_no, scheduled_date, amount, actual_date, actual_amount, savings, comment, red, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < rows.length; i++) {
      const id = randomUUID();
      const pos = i + 1;
      const r = rows[i];
      const values = [
        r.name || "", r.member_no || "", r.prev_date || "", r.kisti_no || "",
        r.scheduled_date || "", r.amount || "", r.actual_date || "", r.actual_amount || "",
        r.savings || "", r.comment || "", JSON.stringify(r.red || {}),
      ] as const;
      stmt.run(id, scheduleId, pos, ...values, now);
      inserted.push({
        id, schedule_id: scheduleId, position: pos,
        name: values[0], member_no: values[1], prev_date: values[2], kisti_no: values[3],
        scheduled_date: values[4], amount: values[5], actual_date: values[6], actual_amount: values[7],
        savings: values[8], comment: values[9], red: values[10], updated_at: now,
      });
    }
    db.prepare("UPDATE schedules SET updated_at = ?, version = version + 1 WHERE id = ?").run(now, scheduleId);
  });
  tx();
  return inserted;
}

export function countRows(scheduleId: string): number {
  const res = db.prepare("SELECT COUNT(*) as c FROM schedule_rows WHERE schedule_id = ?").get(scheduleId) as { c: number };
  return res.c;
}

/** Row count and total amount per schedule for one owner. Amounts are free text ("১,৫০০", "1500"). */
export function scheduleTotals(owner: string): Map<string, { rows: number; amount: number }> {
  const totals = new Map<string, { rows: number; amount: number }>();
  const rows = db.prepare(`
    SELECT sr.schedule_id, sr.amount FROM schedule_rows sr
    JOIN schedules s ON sr.schedule_id = s.id
    WHERE s.owner = ? AND s.deleted_at IS NULL
  `).all(owner) as { schedule_id: string; amount: string }[];
  for (const r of rows) {
    const t = totals.get(r.schedule_id) ?? { rows: 0, amount: 0 };
    t.rows++;
    t.amount += parseAmount(r.amount);
    totals.set(r.schedule_id, t);
  }
  return totals;
}

export function countSchedules(owner: string): number {
  const res = db.prepare("SELECT COUNT(*) as c FROM schedules WHERE owner = ? AND deleted_at IS NULL").get(owner) as { c: number };
  return res.c;
}