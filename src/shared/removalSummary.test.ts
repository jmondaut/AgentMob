import { describe, expect, it } from "vitest";
import type { RemovalCheck } from "./types";
import { removalSummary, type RemovalOptions } from "./removalSummary";

const check = (over: Partial<RemovalCheck> = {}): RemovalCheck => ({
  sessionId: "0123456789", worktreePath: "/r/demo-worktrees/feat-x", branch: "feat/x", isMain: false, locked: false, listed: true,
  changed: [], changedCount: 0, untracked: [], untrackedCount: 0, ignored: [], ignoredCount: 0,
  base: "main", notOnBase: 2, upstream: null, notPushed: null, ...over,
});
const opts = (over: Partial<RemovalOptions> = {}): RemovalOptions => ({
  removeWorktree: true, stash: true, deleteBranch: false, clearPreview: false, saveHistory: false, ...over,
});
const where = { folder: "/r/demo-worktrees/feat-x", branch: "feat/x" };

describe("removalSummary", () => {
  it("Stop: ends the programs, keeps folder, branch, session and preview", () => {
    const s = removalSummary("end", null, opts(), where);
    expect(s.happens).toEqual(["Stops the agent and the shell: whatever runs in them ends."]);
    expect(s.kept.join(" ")).toMatch(/folder feat-x.*branch feat\/x.*sidebar.*cookies/);
  });
  it("Delete: says the folder goes, the branch and its commits stay", () => {
    const s = removalSummary("remove", check(), opts(), where);
    expect(s.happens).toContain("Deletes the folder feat-x.");
    expect(s.happens).toContain("Removes the session from the sidebar.");
    expect(s.kept).toContain("The branch feat/x and its 2 commits not on main.");
  });
  it("mentions the stash and the ignored files that go with the folder", () => {
    const s = removalSummary("remove", check({ changedCount: 1, untrackedCount: 2, ignoredCount: 1 }), opts({ saveHistory: true }), where);
    expect(s.happens[0]).toMatch(/history/);
    expect(s.happens).toContain('Stashes 3 uncommitted changes (get them back with "git stash pop").');
    expect(s.happens).toContain("Deletes the folder feat-x, including 1 ignored item listed above.");
    expect(s.kept).toContain("Your uncommitted changes, in the stash.");
  });
  it("the repo folder: only stops, keeps everything", () => {
    const s = removalSummary("remove", check({ isMain: true }), opts({ deleteBranch: true }), { folder: "/r/demo", branch: "main" });
    expect(s.happens.some((h) => h.startsWith("Deletes"))).toBe(false);
    expect(s.kept[0]).toMatch(/folder demo/);
  });
  it("branch and preview deletion when ticked", () => {
    const s = removalSummary("remove", check({ notOnBase: 0 }), opts({ deleteBranch: true, clearPreview: true }), where);
    expect(s.happens).toContain("Deletes the branch feat/x if it's merged (git refuses otherwise).");
    expect(s.happens).toContain("Clears the preview's cookies and storage.");
    expect(s.kept.some((k) => k.includes("branch"))).toBe(false);
  });
});
