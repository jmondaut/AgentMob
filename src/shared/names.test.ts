import { describe, expect, it } from "vitest";
import { defaultName, displayName, folderName, normalizeName, whereLabel } from "./names";

describe("session names", () => {
  it("defaults to the branch, or the folder when detached", () => {
    expect(defaultName({ branch: "feat/login", worktreePath: "/w/feat-login" })).toBe("feat/login");
    expect(defaultName({ branch: "detached@abc1234", worktreePath: "/w/spike" })).toBe("spike");
  });
  it("uses the custom name when there is one", () => {
    expect(displayName({ name: "Login rework", branch: "feat/login", worktreePath: "/w" })).toBe("Login rework");
    expect(displayName({ name: null, branch: "main", worktreePath: "/r" })).toBe("main");
  });
  it("normalises renames: trimmed, empty resets, bad input rejected", () => {
    expect(normalizeName("  API  ")).toBe("API");
    expect(normalizeName("   ")).toBeNull();
    expect(normalizeName("x".repeat(61))).toBeUndefined();
    expect(normalizeName("a\u0007b")).toBeUndefined();
    expect(normalizeName(3)).toBeUndefined();
  });
  it("says where the files live", () => {
    expect(whereLabel({ worktreePath: "/r/demo", repoPath: "/r/demo/" })).toBe("repo folder");
    expect(whereLabel({ worktreePath: "/r/demo-worktrees/feat-x", repoPath: "/r/demo" })).toBe("folder feat-x");
    expect(folderName("/a/b/")).toBe("b");
  });
});
