import { describe, it, expect, beforeEach, afterEach } from "vitest";
import db, { nowIso } from "../../src/db.js";
import {
  listSchedules, getSchedule, createSchedule, updateScheduleMeta,
  duplicateSchedule, softDeleteSchedule, restoreSchedule,
  addRow, updateRow, deleteRow, moveRow, bulkInsertRows, replaceAllRows,
  countSchedules
} from "../../src/schedules/repo.js";
import { toRenderRows, scheduleToHeaderFields } from "../../src/schedules/render.js";
import { Row } from "../../src/render/template.js";

const TEST_OWNER_A = "test_user_a";
const TEST_OWNER_B = "test_user_b";

function cleanup() {
  db.prepare("DELETE FROM schedule_rows WHERE schedule_id IN (SELECT id FROM schedules WHERE owner IN (?, ?))").run(TEST_OWNER_A, TEST_OWNER_B);
  db.prepare("DELETE FROM schedules WHERE owner IN (?, ?)").run(TEST_OWNER_A, TEST_OWNER_B);
}

beforeEach(() => {
  cleanup();
});

afterEach(() => {
  cleanup();
});

describe("Schedules Repository", () => {
  describe("CRUD", () => {
    it("creates and lists schedules", () => {
      const s1 = createSchedule(TEST_OWNER_A, { title: "Schedule 1", month: "০১/২০২৬" });
      const s2 = createSchedule(TEST_OWNER_A, { title: "Schedule 2" });
      const list = listSchedules(TEST_OWNER_A);
      expect(list.length).toBe(2);
      expect(list[0].title).toBe("Schedule 2"); // newest first
      expect(list[1].title).toBe("Schedule 1");
    });

    it("gets schedule with rows", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      addRow(TEST_OWNER_A, s.id, { name: "Row 1", amount: "100" });
      addRow(TEST_OWNER_A, s.id, { name: "Row 2", amount: "200" });
      const got = getSchedule(TEST_OWNER_A, s.id);
      expect(got).not.toBeNull();
      expect(got!.rows.length).toBe(2);
      expect(got!.rows[0].name).toBe("Row 1");
      expect(got!.rows[1].name).toBe("Row 2");
    });

    it("updates schedule meta", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Original", month: "০১/২০২৬" });
      const updated = updateScheduleMeta(TEST_OWNER_A, s.id, { title: "Updated", month: "০২/২০২৬", version: s.version });
      expect(updated!.title).toBe("Updated");
      expect(updated!.month).toBe("০২/২০২৬");
      expect(updated!.version).toBe(s.version + 1);
    });

    it("optimistic locking returns 409 on version mismatch", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      updateScheduleMeta(TEST_OWNER_A, s.id, { title: "V1", version: s.version });
      expect(() => updateScheduleMeta(TEST_OWNER_A, s.id, { title: "V2", version: s.version })).toThrow("VERSION_MISMATCH");
    });

    it("soft deletes and restores", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      expect(softDeleteSchedule(TEST_OWNER_A, s.id)).toBe(true);
      expect(listSchedules(TEST_OWNER_A).length).toBe(0);
      expect(listSchedules(TEST_OWNER_A, true).length).toBe(1);
      const restored = restoreSchedule(TEST_OWNER_A, s.id);
      expect(restored).not.toBeNull();
      expect(listSchedules(TEST_OWNER_A).length).toBe(1);
    });

    it("duplicate schedule with and without rows", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Original", month: "০১/২০২৬" });
      addRow(TEST_OWNER_A, s.id, { name: "Row 1" });
      addRow(TEST_OWNER_A, s.id, { name: "Row 2" });

      const dupWith = duplicateSchedule(TEST_OWNER_A, s.id, { title: "With Rows" });
      expect(dupWith).not.toBeNull();
      expect(dupWith!.rows.length).toBe(2);
      expect(dupWith!.rows[0].name).toBe("Row 1");

      const dupWithout = duplicateSchedule(TEST_OWNER_A, s.id, { title: "Without Rows", clearRows: true });
      expect(dupWithout).not.toBeNull();
      expect(dupWithout!.rows.length).toBe(0);
    });
  });

  describe("Ownership isolation", () => {
    it("user B cannot read user A's schedule", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "A's Schedule" });
      expect(getSchedule(TEST_OWNER_B, s.id)).toBeNull();
      expect(listSchedules(TEST_OWNER_B).length).toBe(0);
    });

    it("user B cannot modify user A's schedule", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "A's Schedule" });
      expect(updateScheduleMeta(TEST_OWNER_B, s.id, { title: "Hacked", version: s.version })).toBeNull();
      expect(softDeleteSchedule(TEST_OWNER_B, s.id)).toBe(false);
      const row = addRow(TEST_OWNER_A, s.id, { name: "Row 1" });
      expect(updateRow(TEST_OWNER_B, row!.id, { name: "Hacked" })).toBeNull();
      expect(deleteRow(TEST_OWNER_B, row!.id)).toBe(false);
    });
  });

  describe("Dense positions after insert/delete/move", () => {
    it("positions are dense after inserts", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      const r1 = addRow(TEST_OWNER_A, s.id, { name: "1" });
      const r2 = addRow(TEST_OWNER_A, s.id, { name: "2" });
      const r3 = addRow(TEST_OWNER_A, s.id, { name: "3" });
      expect(r1!.position).toBe(1);
      expect(r2!.position).toBe(2);
      expect(r3!.position).toBe(3);
    });

    it("positions are dense after delete", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      const r1 = addRow(TEST_OWNER_A, s.id, { name: "1" });
      const r2 = addRow(TEST_OWNER_A, s.id, { name: "2" });
      const r3 = addRow(TEST_OWNER_A, s.id, { name: "3" });
      deleteRow(TEST_OWNER_A, r2!.id);
      const got = getSchedule(TEST_OWNER_A, s.id);
      expect(got!.rows.map(r => r.position)).toEqual([1, 2]);
    });

    it("positions are dense after move", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      const r1 = addRow(TEST_OWNER_A, s.id, { name: "1" });
      const r2 = addRow(TEST_OWNER_A, s.id, { name: "2" });
      const r3 = addRow(TEST_OWNER_A, s.id, { name: "3" });
      moveRow(TEST_OWNER_A, r1!.id, 3);
      const got = getSchedule(TEST_OWNER_A, s.id);
      expect(got!.rows.map(r => r.name)).toEqual(["2", "3", "1"]);
      expect(got!.rows.map(r => r.position)).toEqual([1, 2, 3]);
    });
  });

  describe("Bulk insert in the middle", () => {
    it("inserts multiple rows at position", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      addRow(TEST_OWNER_A, s.id, { name: "1" });
      addRow(TEST_OWNER_A, s.id, { name: "2" });
      addRow(TEST_OWNER_A, s.id, { name: "3" });
      bulkInsertRows(TEST_OWNER_A, s.id, 1, [{ name: "A" }, { name: "B" }]);
      const got = getSchedule(TEST_OWNER_A, s.id);
      expect(got!.rows.map(r => r.name)).toEqual(["1", "A", "B", "2", "3"]);
      expect(got!.rows.map(r => r.position)).toEqual([1, 2, 3, 4, 5]);
    });

    it("bulk insert respects max rows limit", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      const many = Array.from({ length: 4999 }, (_, i) => ({ name: `Row ${i}` }));
      replaceAllRows(TEST_OWNER_A, s.id, many);
      expect(() => bulkInsertRows(TEST_OWNER_A, s.id, 0, [{ name: "X" }])).toThrow("MAX_ROWS_EXCEEDED");
    });
  });

  describe("Limits", () => {
    it("max 5000 rows per schedule", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      const many = Array.from({ length: 5000 }, (_, i) => ({ name: `Row ${i}` }));
      replaceAllRows(TEST_OWNER_A, s.id, many);
      expect(() => addRow(TEST_OWNER_A, s.id, { name: "Extra" })).toThrow("MAX_ROWS_EXCEEDED");
      expect(() => replaceAllRows(TEST_OWNER_A, s.id, [...many, { name: "Extra" }])).toThrow("MAX_ROWS_EXCEEDED");
      // bulkInsert also respects limit
      const s2 = createSchedule(TEST_OWNER_A, { title: "Test2" });
      replaceAllRows(TEST_OWNER_A, s2.id, many.slice(0, 4999));
      expect(() => bulkInsertRows(TEST_OWNER_A, s2.id, 0, [{ name: "X" }])).toThrow("MAX_ROWS_EXCEEDED");
    });

    it("max 200 schedules per user (enforced at API layer, repo allows more)", () => {
      for (let i = 0; i < 200; i++) {
        createSchedule(TEST_OWNER_A, { title: `Schedule ${i}` });
      }
      // Repo allows creating more, API enforces limit
      const extra = createSchedule(TEST_OWNER_A, { title: "One More" });
      expect(extra).not.toBeNull();
      expect(countSchedules(TEST_OWNER_A)).toBe(201);
    });
  });

  describe("toRenderRows matches Row shape", () => {
    it("produces correct Row objects with red flags", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test", month: "০১/২০২৬", officer: "Officer" });
      addRow(TEST_OWNER_A, s.id, { name: "আব্দুল", member_no: "123", kisti_no: "1", amount: "5000", red: { name: true, amount: true } });
      addRow(TEST_OWNER_A, s.id, { name: "রহিম", member_no: "456", kisti_no: "2", amount: "3000" });

      const got = getSchedule(TEST_OWNER_A, s.id);
      const renderRows = toRenderRows(got!);

      expect(renderRows.length).toBe(2);
      expect(renderRows[0].serial).toBe(1);
      expect(renderRows[0].name.value).toBe("আব্দুল");
      expect(renderRows[0].name.textColor).toEqual({ r: 255, g: 0, b: 0 }); // red
      expect(renderRows[0].amount.textColor).toEqual({ r: 255, g: 0, b: 0 }); // red
      expect(renderRows[1].name.textColor).toEqual({ r: 0, g: 0, b: 0 }); // default
    });

    it("scheduleToHeaderFields extracts meta correctly", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test", month: "০১/২০২৬", officer: "Officer", branch: "Branch", area: "Area", region: "Region" });
      const got = getSchedule(TEST_OWNER_A, s.id);
      const header = scheduleToHeaderFields(got!);
      expect(header.month).toBe("০১/২০২৬");
      expect(header.officer).toBe("Officer");
      expect(header.branch).toBe("Branch");
      expect(header.area).toBe("Area");
      expect(header.region).toBe("Region");
    });

    it("Row shape matches renderer interface", () => {
      const s = createSchedule(TEST_OWNER_A, { title: "Test" });
      addRow(TEST_OWNER_A, s.id, { name: "Test" });
      const got = getSchedule(TEST_OWNER_A, s.id);
      const renderRows = toRenderRows(got!);
      const row: Row = renderRows[0];
      // TypeScript will enforce shape at compile time
      expect(typeof row.serial).toBe("number");
      expect(typeof row.name.value).toBe("string");
      expect(typeof row.name.textColor.r).toBe("number");
      expect(typeof row.memberNo.value).toBe("string");
      expect(typeof row.prevDate.value).toBe("string");
      expect(typeof row.installmentNo.value).toBe("string");
      expect(typeof row.amount.value).toBe("string");
      expect(typeof row.savings.value).toBe("string");
      expect(typeof row.comment.value).toBe("string");
      expect(typeof row.sheetRow).toBe("number");
    });
  });
});