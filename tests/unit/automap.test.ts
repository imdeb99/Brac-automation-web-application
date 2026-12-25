import { describe, it, expect } from "vitest";
import { autoMap } from "../../src/mapping/autoMap.js";

describe("autoMap Sheet3", () => {
  it("maps correctly", () => {
    const headers = ["ক্র. নং", "সদস্যের নাম", "সদস্য নম্বর", "পূর্ববর্তী তারিখ", "কিস্তি নং", "পরিমাণ", "বর্তমান তারিখ", "কিস্তি", "", ""];
    const m = autoMap(headers);
    expect(m.serial).toBe(0);
    expect(m.name).toBe(1);
    expect(m.memberNo).toBe(2);
    expect(m.prevDate).toBe(3);
    expect(m.installmentNo).toBe(4);
    expect(m.amount).toBe(5);
    expect(m.savings).toBeNull();
  });
});
