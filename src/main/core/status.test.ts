import { describe, expect, it } from "vitest";
import { classifyHeuristic, effectiveStatus, HOOK_EVENT_STATES, looksLikePrompt, parseStatusPost, withLiveness } from "./status";

describe("hook events", () => {
  it("map as SPEC §4 says", () => {
    expect(HOOK_EVENT_STATES).toEqual({ UserPromptSubmit: "busy", PreToolUse: "busy", Notification: "waiting", Stop: "idle" });
  });
});

describe("parseStatusPost", () => {
  it("accepts a valid body", () => {
    expect(parseStatusPost('{"session":"0123456789","state":"waiting"}')).toEqual({ session: "0123456789", state: "waiting" });
  });
  it("rejects bad bodies", () => {
    for (const bad of [
      "",
      "nope",
      "null",
      '{"session":"../x","state":"busy"}',
      '{"session":"0123456789","state":"exploded"}',
      '{"session":"0123456789","state":"unknown"}',
      '{"session":"0123456789"}',
      `{"session":"0123456789","state":"busy","pad":"${"x".repeat(5000)}"}`,
    ]) expect(parseStatusPost(bad), bad.slice(0, 40)).toBeNull();
  });
});

describe("looksLikePrompt", () => {
  it("spots questions and agent input lines", () => {
    for (const screen of [
      "Apply this change? (y/n) ",
      "Overwrite file [Y/n]",
      "line\nDo you want to proceed?\n\n",
      "Which file should I edit?",
      "│ ❯ ",
      "> ",
      "Press Enter to continue",
      "Allow tool Bash(ls):",
    ]) expect(looksLikePrompt(screen), JSON.stringify(screen)).toBe(true);
  });
  it("ignores output and bare shell prompts", () => {
    for (const screen of ["", "\n\n", "Compiling 12 files...", "$ ", "user@host repo % ", "bash-3.2$", "root# ", "done."]) {
      expect(looksLikePrompt(screen), JSON.stringify(screen)).toBe(false);
    }
  });
  it("still counts a question even with a $ in it", () => {
    expect(looksLikePrompt("Spend $5? (y/n)")).toBe(true);
  });
});

describe("classifyHeuristic", () => {
  const base = { now: 10_000, quietMs: 2000 };
  it("unknown before any output was seen", () => {
    expect(classifyHeuristic({ ...base, lastChangeAt: null, screen: "" })).toBe("unknown");
  });
  it("busy while output keeps changing", () => {
    expect(classifyHeuristic({ ...base, lastChangeAt: 9_000, screen: "Continue? (y/n)" })).toBe("busy");
  });
  it("waiting when quiet on a prompt, idle when quiet otherwise", () => {
    expect(classifyHeuristic({ ...base, lastChangeAt: 7_000, screen: "Continue? (y/n)" })).toBe("waiting");
    expect(classifyHeuristic({ ...base, lastChangeAt: 7_000, screen: "Applied." })).toBe("idle");
  });
});

describe("effectiveStatus", () => {
  it("prefers Claude hooks, uses heuristics otherwise, nothing for shells", () => {
    expect(effectiveStatus("claude", "waiting", "busy")).toBe("waiting");
    expect(effectiveStatus("claude", null, "busy")).toBe("busy");
    expect(effectiveStatus("copilot", "idle", "busy")).toBe("busy");
    expect(effectiveStatus("shell", "idle", "busy")).toBe("unknown");
  });
});

describe("withLiveness", () => {
  it("says stopped only when neither pane runs", () => {
    expect(withLiveness("busy", false, false)).toBe("stopped");
    expect(withLiveness("waiting", true, false)).toBe("waiting");
    expect(withLiveness("unknown", false, true)).toBe("unknown");
  });
});
