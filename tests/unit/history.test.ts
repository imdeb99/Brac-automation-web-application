import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";

// Start from a database written by the previous version, whose history table had no owner column.
const old = new Database(`${process.env.DATA_DIR}/app.db`);
old.exec("CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, tab TEXT, file TEXT, created TEXT)");
old.prepare("INSERT INTO history (tab, file, created) VALUES ('Old', '2026-12/old.pdf', '2026-12-05')").run();
old.close();
const { addHistory, findHistoryFile, listHistory } = await import("../../src/history.js");

const admin = { user: "admin", role: "admin" };
const rahim = { user: "rahim", role: "user" };
const karim = { user: "karim", role: "user" };

describe("PDF history", () => {
  it("shows each user only their own PDFs, and ownerless old ones only to admins", () => {
    addHistory("rahim", "R", "2026-12/r.pdf");
    addHistory("admin", "A", "2026-12/a.pdf");
    const files = (viewer: typeof admin) => listHistory(viewer, 50).map(e => e.file);
    expect(files(rahim)).toEqual(["2026-12/r.pdf"]);
    expect(files(karim)).toEqual([]);
    expect(files(admin)).toEqual(["2026-12/a.pdf", "2026-12/old.pdf"]);

    expect(findHistoryFile(rahim, "2026-12/r.pdf")?.owner).toBe("rahim");
    expect(findHistoryFile(karim, "2026-12/r.pdf")).toBeNull();
    expect(findHistoryFile(admin, "2026-12/r.pdf")).toBeNull();
    expect(findHistoryFile(rahim, "2026-12/old.pdf")).toBeNull();
    expect(findHistoryFile(admin, "2026-12/old.pdf")).not.toBeNull();
  });
});
