import { describe, expect, it } from "vitest";
import type { RemovalCheck, RemoveRequest } from "@shared/types";
import { capList, historyFileName, historyText, MAX_LISTED, parseStatusZ, planRemoval } from "./removal";

describe("parseStatusZ", () => {
  it("sorts entries into changed, untracked and ignored, skipping rename sources", () => {
    const out = [" M README.md", "R  new.ts", "old.ts", "A  added.ts", "?? notes.txt", "?? newdir/", "!! .env", "!! node_modules/", ""].join("\0");
    expect(parseStatusZ(out)).toEqual({
      changed: ["README.md", "new.ts", "added.ts"],
      untracked: ["notes.txt", "newdir/"],
      ignored: [".env", "node_modules/"],
    });
  });
  it("handles an empty status and paths with spaces", () => {
    expect(parseStatusZ("")).toEqual({ changed: [], untracked: [], ignored: [] });
    expect(parseStatusZ("?? my file.txt\0").untracked).toEqual(["my file.txt"]);
  });
});

describe("capList", () => {
  it("keeps the count but lists at most MAX_LISTED", () => {
    const many = Array.from({ length: MAX_LISTED + 5 }, (_, i) => `f${i}`);
    expect(capList(many)).toMatchObject({ count: MAX_LISTED + 5 });
    expect(capList(many).items).toHaveLength(MAX_LISTED);
  });
});

const check = (over: Partial<RemovalCheck> = {}): RemovalCheck => ({
  sessionId: "0123456789",
  worktreePath: "/w",
  branch: "feat/x",
  isMain: false,
  locked: false,
  listed: true,
  changed: [],
  changedCount: 0,
  untracked: [],
  untrackedCount: 0,
  ignored: [],
  ignoredCount: 0,
  base: "main",
  notOnBase: 0,
  upstream: null,
  notPushed: null,
  ...over,
});
const req = (over: Partial<RemoveRequest> = {}): RemoveRequest => ({
  sessionId: "0123456789",
  removeWorktree: true,
  stash: false,
  ignoredAcknowledged: false,
  ignoredSeen: 0,
  deleteBranch: false,
  clearPreview: false,
  saveHistory: false,
  ...over,
});

describe("planRemoval", () => {
  it("removes a clean worktree: end, then remove", () => {
    expect(planRemoval(check(), req())).toEqual({ ok: true, value: ["remove-worktree", "end"] });
  });
  it("orders every step: history, stash, end, worktree, branch, preview", () => {
    const plan = planRemoval(
      check({ changedCount: 1, ignoredCount: 2 }),
      req({ saveHistory: true, stash: true, ignoredAcknowledged: true, ignoredSeen: 2, deleteBranch: true, clearPreview: true }),
    );
    expect(plan).toEqual({ ok: true, value: ["save-history", "stash", "remove-worktree", "end", "delete-branch", "clear-preview"] });
  });
  it("never removes a dirty worktree without stashing", () => {
    expect(planRemoval(check({ untrackedCount: 1 }), req()).ok).toBe(false);
    expect(planRemoval(check({ changedCount: 3 }), req({ stash: true }))).toEqual({ ok: true, value: ["stash", "remove-worktree", "end"] });
  });
  it("doesn't stash when the worktree stays", () => {
    expect(planRemoval(check({ changedCount: 1 }), req({ removeWorktree: false, stash: true }))).toEqual({ ok: true, value: ["end"] });
  });
  it("needs an acknowledgement before ignored files are deleted", () => {
    expect(planRemoval(check({ ignoredCount: 1 }), req()).ok).toBe(false);
    expect(planRemoval(check({ ignoredCount: 1 }), req({ ignoredAcknowledged: true, ignoredSeen: 1 })).ok).toBe(true);
  });
  it("refuses when more ignored files exist than the dialog showed", () => {
    expect(planRemoval(check({ ignoredCount: 3 }), req({ ignoredAcknowledged: true, ignoredSeen: 2 })).ok).toBe(false);
  });
  it("never removes a folder git no longer lists as a worktree", () => {
    expect(planRemoval(check({ listed: false }), req()).ok).toBe(false);
  });
  it("never removes the main checkout or a locked worktree", () => {
    expect(planRemoval(check({ isMain: true }), req()).ok).toBe(false);
    expect(planRemoval(check({ locked: true }), req()).ok).toBe(false);
    expect(planRemoval(check({ isMain: true }), req({ removeWorktree: false, clearPreview: true }))).toEqual({ ok: true, value: ["end", "clear-preview"] });
  });
  it("deletes a branch only with its worktree, and only when there is one", () => {
    expect(planRemoval(check(), req({ removeWorktree: false, deleteBranch: true })).ok).toBe(false);
    expect(planRemoval(check({ branch: null }), req({ deleteBranch: true })).ok).toBe(false);
  });
});

describe("history files", () => {
  it("names the file after repo, branch and time", () => {
    expect(historyFileName("demo", "feat/login", new Date(2026, 10, 18, 9, 5, 7))).toBe("demo-feat-login-20261118-090507.txt");
  });
  it("heads each pane and trims trailing blank lines", () => {
    expect(historyText("x", [{ name: "agent", text: "a\n\n\n" }, { name: "shell", text: "b" }])).toBe(
      "===== x — agent pane =====\na\n\n===== x — shell pane =====\nb\n",
    );
  });
});
