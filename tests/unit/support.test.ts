import { describe, it, expect } from "vitest";
import db from "../../src/db.js";
import { createSession, destroyUserSessions, findSession } from "../../src/auth/sessions.js";
import { addRow, createSchedule, scheduleTotals, updateRow } from "../../src/schedules/repo.js";
import { parseAmount } from "../../src/utils/bengaliDigits.js";
import { escapeHtml } from "../../src/utils/html.js";
import { SHEET_ROWS_PER_PAGE, validate } from "../../src/validation/validate.js";

describe("helpers", () => {
  it("escapes quotes so values are safe inside attributes", () => {
    expect(escapeHtml(`<a b="c">'&`)).toBe("&lt;a b=&quot;c&quot;&gt;&#39;&amp;");
    expect(escapeHtml(null)).toBe("");
  });

  it("reads Bengali digits and thousands separators", () => {
    expect(["1500", "1,500", "১,৫০০", "", "abc"].map(parseAmount)).toEqual([1500, 1500, 1500, 0, 0]);
  });

  it("counts pages the same way the sheet PDF does", () => {
    const mapping = { name: 0, memberNo: 1, amount: 2, installmentNo: 3 };
    const pages = (n: number) => validate(mapping, Array.from({ length: n }, (_, i) => ["A", String(i), "1", "1"].map(value => ({ value }))), { count: 0, rows: [], cols: [] }).pageCount;
    expect([0, 1, SHEET_ROWS_PER_PAGE, SHEET_ROWS_PER_PAGE + 1, 68, 69].map(pages)).toEqual([1, 1, 1, 2, 2, 3]);
  });
});

describe("schedule rows", () => {
  it("merges red flags instead of replacing them, and totals amounts per schedule", () => {
    const schedule = createSchedule("owner", { title: "t" });
    const row = addRow("owner", schedule.id, { amount: "১,৫০০", red: { member_no: true } })!;
    addRow("owner", schedule.id, { amount: "500" });
    updateRow("owner", row.id, { red: { amount: true } } as any);
    const updated = updateRow("owner", row.id, { red: { memberNo: false } } as any)!;
    expect(JSON.parse(updated.red)).toEqual({ amount: true, memberNo: false });
    expect(scheduleTotals("owner").get(schedule.id)).toEqual({ rows: 2, amount: 2000 });
    expect(scheduleTotals("someone else").size).toBe(0);
  });
});

describe("sessions", () => {
  const userId = Number(db.prepare("INSERT INTO users (username, passwordHash, role) VALUES ('s', 'x', 'user')").run().lastInsertRowid);

  it("stores only a hash, follows role changes, and ends on expiry, sign-out and user deletion", () => {
    const token = createSession(userId);
    expect(db.prepare("SELECT COUNT(*) c FROM sessions WHERE token_hash = ?").get(token)).toEqual({ c: 0 });
    expect(findSession(token)).toMatchObject({ user: "s", role: "user" });
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(userId);
    expect(findSession(token)?.role).toBe("admin");
    db.prepare("UPDATE sessions SET expires_at = 1").run();
    expect(findSession(token)).toBeNull();

    const second = createSession(userId);
    destroyUserSessions(userId);
    expect(findSession(second)).toBeNull();

    const third = createSession(userId);
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    expect(findSession(third)).toBeNull();
    expect(findSession("forged")).toBeNull();
  });
});
