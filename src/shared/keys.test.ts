import { describe, expect, it } from "vitest";
import { keyOverride, NEWLINE_SEQUENCE } from "./keys";

const key = (k: string, mods: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) => ({
  key: k,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...mods,
});

describe("keyOverride", () => {
  it("turns Shift+Enter into ESC CR (new line)", () => {
    expect(keyOverride(key("Enter", { shiftKey: true }))).toBe(NEWLINE_SEQUENCE);
    expect(NEWLINE_SEQUENCE).toBe("\x1b\r");
  });

  it("leaves plain Enter and other combinations to xterm", () => {
    expect(keyOverride(key("Enter"))).toBeNull();
    expect(keyOverride(key("Enter", { shiftKey: true, metaKey: true }))).toBeNull(); // ⌘⇧↵ stays an app shortcut
    expect(keyOverride(key("Enter", { shiftKey: true, ctrlKey: true }))).toBeNull();
    expect(keyOverride(key("Enter", { altKey: true }))).toBeNull(); // Option+Enter already sends ESC CR
    expect(keyOverride(key("a", { shiftKey: true }))).toBeNull();
  });
});
