import { describe, it, expect } from "vitest";
import { toBengaliDigits } from "../../src/utils/bengaliDigits.js";

describe("bengali digits", () => {
  it("converts", () => {
    expect(toBengaliDigits("05/10/2026")).toBe("০৫/১০/২০২৬");
    expect(toBengaliDigits(12101)).toBe("১২১০১");
  });
});
