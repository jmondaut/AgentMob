import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addWorktree, prepareStart } from "./git";

const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

/** origin has two commits on main; clone has only the first. */
function setup(remoteName = "origin") {
  const root = mkdtempSync(join(tmpdir(), "am-upd-"));
  const origin = join(root, "origin");
  const clone = join(root, "clone");
  run(root, "init", "-q", "-b", "main", origin);
  writeFileSync(join(origin, "a"), "1");
  run(origin, "add", ".");
  run(origin, "commit", "-qm", "one");
  run(root, "clone", "-q", "-o", remoteName, origin, clone);
  writeFileSync(join(origin, "a"), "2");
  run(origin, "commit", "-qam", "two");
  return { root, origin, clone, tip: run(origin, "rev-parse", "main") };
}

/** The whole flow: pull the base, then branch a worktree from what came back. */
async function createFrom(root: string, clone: string, base: string, update: boolean) {
  const start = await prepareStart(clone, base, update);
  const wt = join(root, "wt");
  await addWorktree(clone, wt, "feat/new", start);
  return run(wt, "rev-parse", "HEAD");
}

describe("prepareStart + addWorktree", () => {
  it("branches from the freshly pulled main when it is checked out in the repo folder", async () => {
    const { root, clone, tip } = setup();
    expect(await createFrom(root, clone, "main", true)).toBe(tip);
    expect(run(clone, "rev-parse", "main")).toBe(tip); // the local main was fast-forwarded too
  });
  it("pulls a main that is checked out nowhere", async () => {
    const { root, clone, tip } = setup();
    run(clone, "checkout", "-q", "-b", "other");
    expect(await createFrom(root, clone, "main", true)).toBe(tip);
    expect(run(clone, "rev-parse", "main")).toBe(tip);
  });
  it("works for a remote not called origin", async () => {
    const { root, clone, tip } = setup("upstream");
    expect(await createFrom(root, clone, "main", true)).toBe(tip);
  });
  it("pulls a branch that has no upstream configured but exists on origin", async () => {
    const { root, clone, tip } = setup();
    run(clone, "checkout", "-q", "-b", "other");
    run(clone, "branch", "--unset-upstream", "main");
    expect(await createFrom(root, clone, "main", true)).toBe(tip);
  });
  it("branches from the upstream commit when the repo folder is dirty and can't fast-forward", async () => {
    const { root, clone, tip } = setup();
    writeFileSync(join(clone, "a"), "local edit"); // conflicts with the incoming change
    expect(await createFrom(root, clone, "main", true)).toBe(tip);
    expect(run(clone, "status", "--porcelain")).toContain("a"); // the edit is untouched
  });
  it("keeps local commits: an ahead or diverged main is used as is", async () => {
    const { root, clone, tip } = setup();
    writeFileSync(join(clone, "b"), "x");
    run(clone, "add", ".");
    run(clone, "commit", "-qm", "local");
    const local = run(clone, "rev-parse", "main");
    expect(await createFrom(root, clone, "main", true)).toBe(local);
    expect(local).not.toBe(tip);
  });
  it("without update it starts from the local main as it is", async () => {
    const { root, clone, origin } = setup();
    const stale = run(clone, "rev-parse", "main");
    expect(await createFrom(root, clone, "main", false)).toBe(stale);
    expect(stale).not.toBe(run(origin, "rev-parse", "main"));
  });
  it("is a no-op without any remote", async () => {
    const root = mkdtempSync(join(tmpdir(), "am-upd-"));
    run(root, "init", "-q", "-b", "main");
    run(root, "commit", "-q", "--allow-empty", "-m", "x");
    expect(await prepareStart(root, "main", true)).toBe("main");
  });
  it("fails loudly when the fetch fails (remote unreachable)", async () => {
    const { clone, origin } = setup();
    run(clone, "remote", "set-url", "origin", join(origin, "gone"));
    await expect(prepareStart(clone, "main", true)).rejects.toThrow();
  });
});
