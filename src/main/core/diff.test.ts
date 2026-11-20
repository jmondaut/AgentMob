import { describe, expect, it } from "vitest";
import { chooseBase, defaultStartBranch, diffTarget, isRelevantChange, isSafeRelativePath, looksBinary, mergeFileLists, parseNameStatusZ, parseUntrackedZ } from "./diff";

describe("chooseBase", () => {
  it("prefers origin/HEAD, as a local branch when one exists", () => {
    expect(chooseBase("origin/main", ["main", "feat"], "main")).toBe("main");
    expect(chooseBase("origin/develop", ["main"], "main")).toBe("origin/develop");
  });
  it("falls back to well-known local names, then the main worktree's branch", () => {
    expect(chooseBase(null, ["feat", "master"], "feat")).toBe("master");
    expect(chooseBase(null, ["feat", "trunk", "main"], null)).toBe("main");
    expect(chooseBase(null, ["feat"], "feat")).toBe("feat");
    expect(chooseBase(null, [], null)).toBeNull();
  });
});

describe("parsers", () => {
  it("parse name-status -z", () => {
    expect(parseNameStatusZ("M\0src/a.ts\0A\0new file.md\0D\0gone\0T\0link\0X\0weird\0")).toEqual([
      { path: "src/a.ts", status: "modified" },
      { path: "new file.md", status: "added" },
      { path: "gone", status: "deleted" },
      { path: "link", status: "modified" },
    ]);
    expect(parseNameStatusZ("")).toEqual([]);
  });
  it("parse untracked -z", () => {
    expect(parseUntrackedZ("a.txt\0dir/b c.txt\0")).toEqual([
      { path: "a.txt", status: "untracked" },
      { path: "dir/b c.txt", status: "untracked" },
    ]);
  });
  it("turns nested repositories (dir/) into folder entries and leaves out this repo's worktrees", () => {
    const out = "notes.md\0.worktrees/2026-11-18-bug-fixes/\0vendor/lib/\0";
    expect(parseUntrackedZ(out, new Set([".worktrees/2026-11-18-bug-fixes"]))).toEqual([
      { path: "notes.md", status: "untracked" },
      { path: "vendor/lib", status: "untracked", nested: true },
    ]);
  });
  it("merge and sort, tracked first wins", () => {
    expect(mergeFileLists([{ path: "b", status: "modified" }], [{ path: "a", status: "untracked" }, { path: "b", status: "untracked" }])).toEqual([
      { path: "a", status: "untracked" },
      { path: "b", status: "modified" },
    ]);
  });
});

describe("guards", () => {
  it("accept only plain relative paths", () => {
    for (const ok of ["a", "src/a.ts", "dir/with space/x", ".github/workflows/ci.yml"]) expect(isSafeRelativePath(ok), ok).toBe(true);
    for (const bad of ["", "/etc/passwd", "../x", "a/../../b", "a//b", "./a", "a\0b", "a\\b", 5, null]) expect(isSafeRelativePath(bad), String(bad)).toBe(false);
  });
  it("spot binary content", () => {
    expect(looksBinary(new TextEncoder().encode("hello\nworld"))).toBe(false);
    expect(looksBinary(new Uint8Array([0x89, 0x50, 0x00, 0x47]))).toBe(true);
  });
  it("ignore .git and node_modules churn", () => {
    expect(isRelevantChange("node_modules/react/index.js")).toBe(false);
    expect(isRelevantChange("packages/a/node_modules/x")).toBe(false);
    expect(isRelevantChange("src/node_modules_notes.md")).toBe(true);
    expect(isRelevantChange(".git/index")).toBe(false);
    expect(isRelevantChange(".git")).toBe(false);
    expect(isRelevantChange(".github/x.yml")).toBe(true);
    expect(isRelevantChange("src/a.ts")).toBe(true);
    expect(isRelevantChange(null)).toBe(true);
  });
});

describe("diffTarget", () => {
  it("compares a feature branch with where it left the base", () => {
    expect(diffTarget("feat/x", "main", null)).toEqual({ from: { mergeBaseWith: "main" }, scope: "branch", label: "main" });
    expect(diffTarget("feat/x", "origin/main", "origin/feat/x").scope).toBe("branch");
  });
  it("on the base branch itself: vs its upstream, else uncommitted only", () => {
    expect(diffTarget("main", "main", "origin/main")).toEqual({ from: { mergeBaseWith: "origin/main" }, scope: "unpushed", label: "origin/main" });
    expect(diffTarget("main", "origin/main", null)).toEqual({ from: "HEAD", scope: "uncommitted", label: "HEAD" });
    expect(diffTarget("main", "main", null).scope).toBe("uncommitted");
  });
  it("without any base: uncommitted only", () => {
    expect(diffTarget(null, null, null).scope).toBe("uncommitted");
  });
});

describe("defaultStartBranch", () => {
  it("is main, then master, whatever the remote default is", () => {
    expect(defaultStartBranch(["develop", "main", "master"], "develop")).toBe("main");
    expect(defaultStartBranch(["develop", "master"], "develop")).toBe("master");
  });
  it("falls back to the diff base when there is neither", () => {
    expect(defaultStartBranch(["develop", "trunk"], "develop")).toBe("develop");
    expect(defaultStartBranch([], null)).toBeNull();
  });
});
