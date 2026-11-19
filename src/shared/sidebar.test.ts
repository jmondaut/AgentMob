import { describe, expect, it } from "vitest";
import { clampSidebarWidth, parseStoredSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from "./sidebar";

describe("clampSidebarWidth", () => {
  it("keeps the width between the bounds", () => {
    expect(clampSidebarWidth(300.4, 2000)).toBe(300);
    expect(clampSidebarWidth(50, 2000)).toBe(SIDEBAR_MIN);
    expect(clampSidebarWidth(5000, 4000)).toBe(SIDEBAR_MAX);
  });

  it("never takes more than 60% of the window, nor less than the minimum", () => {
    expect(clampSidebarWidth(600, 800)).toBe(480);
    expect(clampSidebarWidth(600, 200)).toBe(SIDEBAR_MIN);
  });

  it("falls back on junk", () => {
    expect(clampSidebarWidth(Number.NaN, 2000)).toBe(SIDEBAR_DEFAULT);
  });
});

describe("parseStoredSidebarWidth", () => {
  it("reads a stored width, clamped", () => {
    expect(parseStoredSidebarWidth("320")).toBe(320);
    expect(parseStoredSidebarWidth("10")).toBe(SIDEBAR_MIN);
    expect(parseStoredSidebarWidth("99999")).toBe(SIDEBAR_MAX);
  });

  it("defaults when missing or junk", () => {
    expect(parseStoredSidebarWidth(null)).toBe(SIDEBAR_DEFAULT);
    expect(parseStoredSidebarWidth("")).toBe(SIDEBAR_DEFAULT);
    expect(parseStoredSidebarWidth("wide")).toBe(SIDEBAR_DEFAULT);
  });
});
