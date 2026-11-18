import { describe, expect, it } from "vitest";
import { parseBounds, isAbsolutePath, isTermId, isTermSize, parseCreateSession, parseTerminalOpen, sanitizeStoredState } from "./validate";

describe("parseCreateSession", () => {
  it("accepts both request kinds", () => {
    expect(parseCreateSession({ kind: "new-branch", repoPath: "/r", branch: "feat/a", agent: "claude" })).toEqual({
      ok: true,
      value: { kind: "new-branch", repoPath: "/r", branch: "feat/a", agent: "claude" },
    });
    expect(parseCreateSession({ kind: "existing", repoPath: "/r", worktreePath: "/w", agent: "shell", extra: 1 })).toEqual({
      ok: true,
      value: { kind: "existing", repoPath: "/r", worktreePath: "/w", agent: "shell" },
    });
  });
  it("rejects bad shapes", () => {
    for (const bad of [
      null, "x", [], {},
      { kind: "new-branch", repoPath: "rel", branch: "a", agent: "claude" },
      { kind: "new-branch", repoPath: "/r", branch: 1, agent: "claude" },
      { kind: "new-branch", repoPath: "/r", branch: "a", agent: "vim" },
      { kind: "existing", repoPath: "/r", worktreePath: "w", agent: "claude" },
      { kind: "delete", repoPath: "/r", agent: "claude" },
    ]) expect(parseCreateSession(bad).ok, JSON.stringify(bad)).toBe(false);
  });
});

describe("parseTerminalOpen", () => {
  it("accepts a valid request and rejects the rest", () => {
    expect(parseTerminalOpen({ sessionId: "0123456789", pane: "agent", cols: 80, rows: 24 }).ok).toBe(true);
    expect(parseTerminalOpen({ sessionId: "../../etc", pane: "agent", cols: 80, rows: 24 }).ok).toBe(false);
    expect(parseTerminalOpen({ sessionId: "0123456789", pane: "root", cols: 80, rows: 24 }).ok).toBe(false);
    expect(parseTerminalOpen({ sessionId: "0123456789", pane: "shell", cols: 0, rows: 24 }).ok).toBe(false);
    expect(parseTerminalOpen({ sessionId: "0123456789", pane: "shell", cols: 80.5, rows: 24 }).ok).toBe(false);
  });
});

describe("small guards", () => {
  it("check paths, term ids and sizes", () => {
    expect(isAbsolutePath("/a")).toBe(true);
    expect(isAbsolutePath("a")).toBe(false);
    expect(isAbsolutePath("/a\0b")).toBe(false);
    expect(isTermId("t12")).toBe(true);
    expect(isTermId("x12")).toBe(false);
    expect(isTermSize(80, 24)).toBe(true);
    expect(isTermSize(1, 24)).toBe(false);
    expect(isTermSize(80, 5000)).toBe(false);
  });
});

describe("sanitizeStoredState", () => {
  const repo = { path: "/r", name: "r" };
  const good = { id: "0123456789", repoPath: "/r", worktreePath: "/w", branch: "main", slot: 0, port: 3100, agent: "claude", visible: true, shownAt: 5 };
  it("keeps valid entries", () => {
    expect(sanitizeStoredState({ repos: [repo], sessions: [good] })).toEqual({ repos: [repo], sessions: [good] });
  });
  it("drops malformed, orphaned and duplicate entries", () => {
    const out = sanitizeStoredState({
      repos: [repo, { path: "rel", name: "x" }, null],
      sessions: [
        good,
        { ...good }, // duplicate id
        { ...good, id: "../x" },
        { ...good, id: "abcdefabcd", repoPath: "/unknown" },
        { ...good, id: "abcdefabce", worktreePath: "w" },
        { ...good, id: "abcdefabcf", port: "3100" },
        { ...good, id: "abcdefabc0", agent: "rm" },
      ],
    });
    expect(out.repos).toEqual([repo]);
    expect(out.sessions).toEqual([good]);
  });
  it("defaults shownAt for sessions saved before it existed", () => {
    const old: Record<string, unknown> = { ...good };
    delete old.shownAt;
    expect(sanitizeStoredState({ repos: [repo], sessions: [old] }).sessions).toEqual([{ ...good, shownAt: 0 }]);
  });
  it("survives garbage", () => {
    expect(sanitizeStoredState(null)).toEqual({ repos: [], sessions: [] });
    expect(sanitizeStoredState({ repos: "x", sessions: 5 })).toEqual({ repos: [], sessions: [] });
  });
});

describe("parseBounds", () => {
  it("accepts four finite numbers and rejects the rest", () => {
    expect(parseBounds({ x: 1, y: 2, width: 300, height: 200 })).toEqual({ x: 1, y: 2, width: 300, height: 200 });
    for (const bad of [null, {}, { x: 1, y: 2, width: -1, height: 2 }, { x: Number.NaN, y: 0, width: 1, height: 1 }, { x: "1", y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: 1e9, height: 1 }]) {
      expect(parseBounds(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});
