import { describe, expect, it } from "vitest";
import { branchNameError, branchSlug, nextFreeSlot, sessionIdFor, tmuxSessionName, worktreePathFor } from "./sessions";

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
