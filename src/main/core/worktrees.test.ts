import { describe, expect, it } from "vitest";
import { parseWorktreePorcelain, shortBranch, worktreeLabel } from "./worktrees";

const SAMPLE = `worktree /repo/main
HEAD 1111111111111111111111111111111111111111
branch refs/heads/main

worktree /repo-worktrees/feature-x
HEAD 2222222222222222222222222222222222222222
branch refs/heads/feature/x
locked reason here

worktree /tmp/detached
HEAD 3333333333333333333333333333333333333333
detached
prunable gitdir file points to non-existent location

`;

describe("parseWorktreePorcelain", () => {
  it("parses main, branch and detached worktrees", () => {
    const wts = parseWorktreePorcelain(SAMPLE);
    expect(wts).toHaveLength(3);
    expect(wts[0]).toEqual({
      path: "/repo/main",
      head: "1111111111111111111111111111111111111111",
      branch: "main",
      bare: false,
      detached: false,
      locked: false,
      prunable: false,
    });
    expect(wts[1]).toMatchObject({ path: "/repo-worktrees/feature-x", branch: "feature/x", locked: true });
    expect(wts[2]).toMatchObject({ path: "/tmp/detached", branch: null, detached: true, prunable: true });
  });

  it("handles a bare repo, CRLF, paths with spaces and unknown attributes", () => {
    const text = "worktree /srv/my repo.git\r\nbare\r\n\r\nworktree /w/a b\r\nHEAD abc\r\nbranch refs/heads/a\r\nfuture-attr x\r\n";
    const wts = parseWorktreePorcelain(text);
    expect(wts.map((w) => w.path)).toEqual(["/srv/my repo.git", "/w/a b"]);
    expect(wts[0]).toMatchObject({ bare: true, branch: null, head: null });
    expect(wts[1]).toMatchObject({ branch: "a", head: "abc" });
  });

  it("returns nothing for empty output", () => {
    expect(parseWorktreePorcelain("")).toEqual([]);
    expect(parseWorktreePorcelain("\n\n")).toEqual([]);
  });
});

describe("shortBranch / worktreeLabel", () => {
  it("strips refs/heads/ only", () => {
    expect(shortBranch("refs/heads/feat/a")).toBe("feat/a");
    expect(shortBranch("refs/remotes/origin/x")).toBe("refs/remotes/origin/x");
  });
  it("labels branch, detached and bare worktrees", () => {
    expect(worktreeLabel({ branch: "main", head: "abc", bare: false })).toBe("main");
    expect(worktreeLabel({ branch: null, head: "abcdef1234", bare: false })).toBe("detached@abcdef1");
    expect(worktreeLabel({ branch: null, head: null, bare: true })).toBe("(bare)");
  });
});
