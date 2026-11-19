import { describe, expect, it } from "vitest";
import { branchNameError, branchSlug, extraNumber, extraNumbers, extraPane, nextExtraNumber, nextFreeSlot, sessionIdFor, tmuxSessionName, worktreePathFor } from "./sessions";

describe("sessionIdFor", () => {
  it("is stable, 10 hex chars, and ignores a trailing slash", () => {
    const a = sessionIdFor("/repo/wt");
    expect(a).toMatch(/^[0-9a-f]{10}$/);
    expect(sessionIdFor("/repo/wt/")).toBe(a);
    expect(sessionIdFor("/repo/other")).not.toBe(a);
  });
});

describe("nextFreeSlot", () => {
  it("fills the first gap", () => {
    expect(nextFreeSlot([])).toBe(0);
    expect(nextFreeSlot([0, 1, 2])).toBe(3);
    expect(nextFreeSlot([0, 2, 3])).toBe(1);
    expect(nextFreeSlot([1])).toBe(0);
  });
});

describe("branchNameError", () => {
  it("accepts ordinary names", () => {
    for (const ok of ["main", "feat/login", "fix-123", "user/jo.m/x_y"]) expect(branchNameError(ok)).toBeNull();
  });
  it("rejects what git rejects", () => {
    for (const bad of ["", " a", "a b", "a..b", "a~1", "a^", "a:b", "a?", "a*", "a[", "a\\b", "-a", "/a", "a/", "a//b", "a.", "a.lock", "a@{1}", "@", ".a", "x/.a"]) {
      expect(branchNameError(bad), bad).not.toBeNull();
    }
  });
});

describe("worktree paths", () => {
  it("slugs branch names", () => {
    expect(branchSlug("feat/login")).toBe("feat-login");
    expect(branchSlug("a b/c")).toBe("a-b-c");
    expect(branchSlug("///")).toBe("worktree");
  });
  it("puts worktrees next to the repo", () => {
    expect(worktreePathFor("/code/app", "feat/x")).toBe("/code/app-worktrees/feat-x");
    expect(worktreePathFor("/code/app/", "main")).toBe("/code/app-worktrees/main");
  });
});

describe("tmuxSessionName", () => {
  it("follows SPEC §5", () => {
    expect(tmuxSessionName("abc123", "agent")).toBe("agentmob-abc123-agent");
    expect(tmuxSessionName("abc123", "shell")).toBe("agentmob-abc123-shell");
  });
});

describe("extra terminals", () => {
  it("name their tmux session after the session and number", () => {
    expect(tmuxSessionName("abc123", extraPane(2))).toBe("agentmob-abc123-term-2");
  });
  it("accept only term-1 … term-6", () => {
    expect(extraNumber("term-1")).toBe(1);
    expect(extraNumber("term-6")).toBe(6);
    for (const bad of ["term-0", "term-7", "term-01", "term-", "term-1x", "shell", "term--1", "term-10"]) expect(extraNumber(bad)).toBeNull();
  });
  it("are found among tmux sessions of that session only, ascending", () => {
    const names = ["agentmob-aaa-agent", "agentmob-aaa-term-3", "agentmob-aaa-term-1", "agentmob-bbb-term-2", "agentmob-aaa-term-9", "other-aaa-term-2"];
    expect(extraNumbers(names, "aaa")).toEqual([1, 3]);
    expect(extraNumbers(names, "bbb")).toEqual([2]);
    expect(extraNumbers([], "aaa")).toEqual([]);
  });
  it("take the lowest free number, null when full", () => {
    expect(nextExtraNumber([])).toBe(1);
    expect(nextExtraNumber([1, 3])).toBe(2);
    expect(nextExtraNumber([1, 2, 3, 4, 5, 6])).toBeNull();
  });
});
