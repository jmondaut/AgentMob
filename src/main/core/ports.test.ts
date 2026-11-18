import { describe, expect, it } from "vitest";
import { portForSlot } from "./ports";

describe("portForSlot", () => {
  it("follows 3100 + 100 × slot", () => {
    expect(portForSlot(0)).toBe(3100);
    expect(portForSlot(1)).toBe(3200);
    expect(portForSlot(9)).toBe(4000);
  });

  it("rejects negative and non-integer slots", () => {
    expect(() => portForSlot(-1)).toThrow(RangeError);
    expect(() => portForSlot(1.5)).toThrow(RangeError);
    expect(() => portForSlot(Number.NaN)).toThrow(RangeError);
  });

  it("rejects slots past the last valid port", () => {
    expect(portForSlot(624)).toBe(65500);
    expect(() => portForSlot(625)).toThrow(RangeError);
  });
});
