import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { formatDateTime } from "../../src/ui.js";
import { validate } from "../../src/validation/validate.js";

describe("fonts", () => {
  // The first font files in this project were saved "404" web pages; every PDF silently used a system font.
  it("are real font files", () => {
    const files = readdirSync("assets/fonts").filter(f => !f.endsWith(".txt"));
    expect(files).toHaveLength(4);
    for (const file of files) {
      const signature = readFileSync(`assets/fonts/${file}`).subarray(0, 4).toString("latin1");
      expect(signature, file).toBe(file.endsWith(".woff2") ? "wOF2" : "\x00\x01\x00\x00");
    }
  });
});

describe("dates", () => {
  it("are shown in Bangladesh time, for both stored formats", () => {
    expect(formatDateTime("2026-12-25T14:44:00.000Z")).toBe("২৫ ডিসেম্বর ২০২৬, রাত ৮:৪৪");
    expect(formatDateTime("2026-12-31 20:05:00")).toBe("১ জানুয়ারি ২০২৭, রাত ২:০৫".normalize());
    expect(formatDateTime("not a date")).toBe("");
  });
});

describe("sheet checks", () => {
  it("names the sheet row, accepts Bengali numbers, and stops at the total line", () => {
    const rows = [["রহিমা", "1", "১,৫০০", "৩"], ["করিম", "1", "abc", "4"], ["মোট", "", "3000", ""]].map(r => r.map(value => ({ value })));
    const report = validate({ name: 0, memberNo: 1, amount: 2, installmentNo: 3 }, rows, { count: 0, rows: [], cols: [] }, 5);
    expect(report).toMatchObject({ rowCount: 2, sumAmount: 1500 });
    expect(report.errors).toEqual(["সারি ৬: পরিমাণ “abc” সংখ্যা নয়"]);
    expect(report.warnings).toEqual(["সারি ৬: সদস্য নং 1 আগেও এসেছে"]);
  });
});
