import { describe, expect, it } from "vitest";
import { parseBounds, isAbsolutePath, isTermId, isTermSize, parseCreateSession, parseTerminalOpen, isExtraNumber, sanitizeStoredState, isPerPage, isOrderIndex, parseRemoveRequest } from "./validate";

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
      { kind: "new-branch", repoPath: "/r", branch: "a", agent: "Not An Id" },
      { kind: "new-branch", repoPath: "/r", branch: "a", agent: "../x" },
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
  it("accepts extra terminals term-1…6 only", () => {
    expect(parseTerminalOpen({ sessionId: "0123456789", pane: "term-2", cols: 80, rows: 24 }).ok).toBe(true);
    expect(parseTerminalOpen({ sessionId: "0123456789", pane: "files", cols: 80, rows: 24 }).ok).toBe(true);
    for (const pane of ["term-0", "term-7", "term-", "term-1; rm", "term-01"]) {
      expect(parseTerminalOpen({ sessionId: "0123456789", pane, cols: 80, rows: 24 }).ok).toBe(false);
    }
  });
  it("isExtraNumber is 1…6 integers", () => {
    expect([0, 1, 6, 7, 1.5, "1", NaN].map(isExtraNumber)).toEqual([false, true, true, false, false, false, false]);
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
  const good = { id: "0123456789", repoPath: "/r", worktreePath: "/w", branch: "main", slot: 0, port: 3100, agent: "claude", visible: true, shownAt: 5, name: null };
  it("keeps valid entries", () => {
    const layout = { order: ["0123456789"], perPage: 6 };
    expect(sanitizeStoredState({ repos: [repo], sessions: [good], layout })).toEqual({ repos: [repo], sessions: [good], layout });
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
        { ...good, id: "abcdefabc0", agent: "Bad Agent!" },
      ],
    });
    expect(out.repos).toEqual([repo]);
    expect(out.sessions).toEqual([good]);
  });
  it("keeps a session whose agent was removed from the Agents settings", () => {
    const removed = { ...good, agent: "aider" };
    expect(sanitizeStoredState({ repos: [repo], sessions: [removed] }).sessions).toEqual([removed]);
  });
  it("defaults shownAt for sessions saved before it existed", () => {
    const old: Record<string, unknown> = { ...good };
    delete old.shownAt;
    expect(sanitizeStoredState({ repos: [repo], sessions: [old] }).sessions).toEqual([{ ...good, shownAt: 0 }]);
  });
  it("survives garbage", () => {
    const empty = { repos: [], sessions: [], layout: { order: [], perPage: 4 } };
    expect(sanitizeStoredState(null)).toEqual(empty);
    expect(sanitizeStoredState({ repos: "x", sessions: 5, layout: { order: "x", perPage: "9" } })).toEqual(empty);
  });
  it("builds a layout for state stored before pages existed", () => {
    const b = { ...good, id: "abcdefabcd", slot: 1 };
    const out = sanitizeStoredState({ repos: [repo], sessions: [b, good, { ...good, id: "abcdefabce", visible: false }] });
    expect(out.layout).toEqual({ order: ["0123456789", "abcdefabcd"], perPage: 4 });
  });
  it("keeps only session-id strings in a stored order and clamps per page", () => {
    const out = sanitizeStoredState({ repos: [repo], sessions: [good], layout: { order: ["0123456789", 3, "../x"], perPage: 30 } });
    expect(out.layout).toEqual({ order: ["0123456789"], perPage: 9 });
  });
});

describe("layout payloads", () => {
  it("accepts per-page 1–9 and sane order indexes", () => {
    expect([1, 4, 9].every(isPerPage)).toBe(true);
    expect([0, 10, 4.5, "4", Number.NaN, null].some(isPerPage)).toBe(false);
    expect([0, 3, 10_000].every(isOrderIndex)).toBe(true);
    expect([-1, 1.5, 10_001, "2", Number.POSITIVE_INFINITY].some(isOrderIndex)).toBe(false);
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

describe("parseRemoveRequest", () => {
  const good = { sessionId: "0123456789", removeWorktree: true, stash: false, ignoredAcknowledged: false, ignoredSeen: 2, deleteBranch: false, clearPreview: true, saveHistory: true };
  it("keeps exactly the id, the six flags and the ignored count", () => {
    expect(parseRemoveRequest({ ...good, extra: "rm -rf" })).toEqual({ ok: true, value: good });
  });
  it("rejects bad ids and non-boolean flags", () => {
    expect(parseRemoveRequest({ ...good, sessionId: "../x" }).ok).toBe(false);
    expect(parseRemoveRequest({ ...good, deleteBranch: "yes" }).ok).toBe(false);
    expect(parseRemoveRequest({ ...good, ignoredSeen: -1 }).ok).toBe(false);
    expect(parseRemoveRequest({ ...good, ignoredSeen: 1.5 }).ok).toBe(false);
    const missing: Record<string, unknown> = { ...good };
    delete missing.stash;
    expect(parseRemoveRequest(missing).ok).toBe(false);
    expect(parseRemoveRequest(null).ok).toBe(false);
  });
});
