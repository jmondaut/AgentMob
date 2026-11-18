import { describe, expect, it } from "vitest";
import { clampRatio, parseStoredRatio, ratioAt } from "./split";

describe("split ratios", () => {
  it("clamp to 15–85 %", () => {
    expect(clampRatio(0.5, 0.6)).toBe(0.5);
    expect(clampRatio(0, 0.6)).toBe(0.15);
    expect(clampRatio(1, 0.6)).toBe(0.85);
    expect(clampRatio(Number.NaN, 0.6)).toBe(0.6);
  });
  it("compute the ratio at a pointer position", () => {
    expect(ratioAt(150, 100, 200, 0.5)).toBe(0.25);
    expect(ratioAt(100, 100, 0, 0.5)).toBe(0.5);
  });
  it("parse stored values", () => {
    expect(parseStoredRatio(null, 0.66)).toBe(0.66);
    expect(parseStoredRatio("0.4", 0.66)).toBe(0.4);
    expect(parseStoredRatio("junk", 0.66)).toBe(0.66);
  });
});
