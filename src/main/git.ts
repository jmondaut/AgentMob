// Thin git wrappers (execFile, no shell). Parsing lives in core/worktrees.ts.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { Worktree } from "@shared/types";
import { chooseBase } from "./core/diff";
import { branchNameError } from "./core/sessions";
import { parseWorktreePorcelain } from "./core/worktrees";
import { gitEnv } from "./core/tmux";
import { riskyRepoSettings, type RiskySetting } from "./core/repoTrust";
import { findExecutable, searchDirs } from "./which";

// Resolved on first use, after a packaged app has read PATH from the login shell.
let gitBin: string | undefined;
const GIT_BIN = () => (gitBin ??= findExecutable("git", searchDirs(process.env.PATH)));

/**
 * Settings a repository's own .git/config may not override for the git AgentMob runs
 * on its own (status, diff, ls-files every few seconds, just because a repo was
 * added): `core.fsmonitor` names a program git runs on status, `ext::` remotes run a
 * command on fetch, and `log.showSignature` would run gpg.program on History.
 * Filters can't be turned off by name: core/repoTrust.ts warns about them on add. A repo from a zip/tarball with a hostile .git/config would
 * otherwise run code the moment it's added.
 */
export const GIT_SAFE_CONFIG = ["-c", "core.fsmonitor=false", "-c", "protocol.ext.allow=never", "-c", "log.showSignature=false"] as const;

export class GitError extends Error {}

/** The repository's own settings that run programs (shown before it's added). */
export async function repoRiskySettings(dir: string): Promise<RiskySetting[]> {
  return riskyRepoSettings(await git(dir, ["config", "--list", "--show-scope", "--includes", "-z"]));
}

export function git(cwd: string, args: string[], timeoutMs = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(GIT_BIN(), [...GIT_SAFE_CONFIG, ...args], { cwd, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, env: gitEnv(process.env) }, (error, stdout, stderr) => {
      if (error) reject(new GitError((stderr || error.message).trim()));
      else resolve(stdout);
    });
  });
}

/** Largest file the Diff and History tabs show as text. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** `git show <rev>:<path>` as raw bytes (binary-safe), capped. */
export function gitShowBuffer(cwd: string, spec: string): Promise<Buffer> {
  return new Promise((res, rej) => {
    execFile(GIT_BIN(), [...GIT_SAFE_CONFIG, "show", spec], { cwd, encoding: "buffer", maxBuffer: MAX_FILE_BYTES + 1024, env: gitEnv(process.env), timeout: 15_000 }, (err, stdout) =>
      err ? rej(err) : res(stdout),
    );
  });
}

export async function listWorktrees(repoPath: string): Promise<Worktree[]> {
  return parseWorktreePorcelain(await git(repoPath, ["worktree", "list", "--porcelain"]));
}

export type RepoState = "repo" | "no-commits" | "none";

/**
 * Is `dir` in a git repository, one without any commit yet, or not in one? Only git's
 * own "not a git repository" counts as none: any other failure (dubious ownership, a
 * broken .git) is thrown, so a real repository is never offered `git init`.
 */
export async function repoState(dir: string): Promise<RepoState> {
  try {
    await git(dir, ["rev-parse", "--git-dir"]);
  } catch (e) {
    if (/not a git repository/i.test(e instanceof Error ? e.message : String(e))) return "none";
    throw e;
  }
  return git(dir, ["rev-parse", "--verify", "--quiet", "HEAD"]).then(
    () => "repo" as const,
    () => "no-commits" as const,
  );
}

/** The main worktree of whatever repo `dir` belongs to (works from a linked worktree too). */
export async function mainWorktreeOf(dir: string): Promise<string> {
  if (!existsSync(dir)) throw new GitError(`${dir} doesn't exist`);
  await git(dir, ["rev-parse", "--git-dir"]).catch(() => {
    throw new GitError(`${dir} is not inside a git repository`);
  });
  const first = (await listWorktrees(dir))[0];
  if (!first || first.bare) throw new GitError("bare repositories aren't supported — add one of its worktrees' repos instead");
  return first.path;
}

/** Base branch of a worktree for diffs and merge checks (SPEC §6 Diff). */
export async function baseBranchFor(worktreePath: string, repoPath: string): Promise<string | null> {
  const remoteHead = await git(worktreePath, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).then(
    (s) => s.trim() || null,
    () => null,
  );
  const branches = (await git(worktreePath, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).catch(() => ""))
    .split("\n")
    .map((b) => b.trim())
    .filter(Boolean);
  const main = (await listWorktrees(repoPath).catch(() => []))[0]?.branch ?? null;
  return chooseBase(remoteHead, branches, main);
}

export async function branchExists(repoPath: string, branch: string): Promise<boolean> {
  try {
    await git(repoPath, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

/** `git worktree add` for `branch` at `path`: checks it out if it exists, else creates it from HEAD. */
export async function addWorktree(repoPath: string, path: string, branch: string, startPoint?: string): Promise<void> {
  const bad = branchNameError(branch); // also checked by callers; never reach git without it
  if (bad) throw new GitError(bad);
  const args = (await branchExists(repoPath, branch))
    ? ["worktree", "add", "--", path, branch]
    : ["worktree", "add", "-b", branch, "--", path, ...(startPoint ? [startPoint] : [])];
  await git(repoPath, args, 60_000);
}

/** The remote-tracking ref `base` follows: its configured upstream, else `origin/<base>` if that exists. */
async function upstreamOf(repoPath: string, base: string): Promise<string> {
  const configured = (await git(repoPath, ["rev-parse", "--abbrev-ref", `${base}@{upstream}`]).catch(() => "")).trim();
  if (configured) return configured;
  const guess = `origin/${base}`;
  return git(repoPath, ["show-ref", "--verify", "--quiet", `refs/remotes/${guess}`]).then(
    () => guess,
    () => "",
  );
}

const isAncestor = (repoPath: string, a: string, b: string) =>
  git(repoPath, ["merge-base", "--is-ancestor", a, b]).then(
    () => true,
    () => false,
  );

/**
 * The ref a new branch should start from, after pulling `base` (SPEC: new session).
 * With `update`: fetch the remote `base` tracks (else origin), then fast-forward the local
 * `base` to its upstream — in the folder that has it checked out, or by moving the ref when
 * it is checked out nowhere. A branch with local commits (ahead or diverged) is never
 * rewritten and is used as is. If the fast-forward can't be applied (dirty folder), the
 * upstream commit itself is returned, so the new branch is up to date regardless.
 * Without `update`: just `base`. Repos with no remote have nothing to pull.
 */
export async function prepareStart(repoPath: string, base: string, update: boolean): Promise<string> {
  if (!update) return base;
  const remotes = (await git(repoPath, ["remote"])).split("\n").map((r) => r.trim()).filter(Boolean);
  const tracked = (await git(repoPath, ["for-each-ref", "--format=%(upstream:remotename)", `refs/heads/${base}`]).catch(() => "")).trim();
  const remote = tracked || (remotes.includes("origin") ? "origin" : "");
  if (!remote) return base;
  await git(repoPath, ["fetch", "--quiet", remote], 120_000);
  const upstream = await upstreamOf(repoPath, base);
  if (!upstream) return base; // not on the remote: a local-only branch
  if (!(await isAncestor(repoPath, base, upstream))) return base; // ahead or diverged: keep local commits
  const at = (await listWorktrees(repoPath)).find((w) => w.branch === base);
  if (at) {
    const ff = await git(at.path, ["merge", "--ff-only", "--quiet", upstream]).then(
      () => true,
      () => false,
    );
    return ff ? base : upstream; // dirty folder: branch from the upstream commit
  }
  await git(repoPath, ["branch", "-f", base, upstream]);
  return base;
}
