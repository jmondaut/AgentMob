// Pure helpers for the Diff tab (SPEC §6): which base to diff against, parsing git's
// `-z` output, and what a renderer may ask to read.
import type { DiffFile, DiffFileStatus, DiffScope } from "@shared/types";

/** Preferred base branches, in order, after the remote's default branch. */
export const BASE_CANDIDATES = ["main", "master", "trunk", "develop"] as const;

/**
 * The base to diff a worktree against.
 * - `remoteHead`: `origin/HEAD`'s short target (e.g. "origin/main") if any;
 * - `localBranches`: local branch names that exist;
 * - `mainWorktreeBranch`: the repo's main worktree branch (fallback).
 * Returns null when nothing usable exists (then the diff is vs HEAD).
 */
export function chooseBase(remoteHead: string | null, localBranches: readonly string[], mainWorktreeBranch: string | null): string | null {
  const local = new Set(localBranches);
  if (remoteHead) {
    const short = remoteHead.replace(/^origin\//, "");
    if (local.has(short)) return short;
    return remoteHead;
  }
  for (const c of BASE_CANDIDATES) if (local.has(c)) return c;
  return mainWorktreeBranch;
}

/**
 * The branch a new session starts from by default: always `main`, else `master` (whatever
 * the remote's default branch says), else `fallback` (the diff base) for unusual repos.
 */
export function defaultStartBranch(localBranches: readonly string[], fallback: string | null): string | null {
  for (const c of ["main", "master"]) if (localBranches.includes(c)) return c;
  return fallback;
}

export interface DiffTarget {
  /** What the diff starts from: the merge base with this ref, or HEAD itself. */
  readonly from: { readonly mergeBaseWith: string } | "HEAD";
  readonly scope: DiffScope;
  /** Shown as "vs <label>". */
  readonly label: string;
}

/**
 * What the Diff tab compares (SPEC §6). Normally the branch since it left the base.
 * A worktree *on* the base branch (the repo folder on main) would compare main with
 * main and show nothing once the agent commits — so: its upstream when it has one
 * (unpushed + uncommitted), else uncommitted changes only.
 */
export function diffTarget(branch: string | null, base: string | null, upstream: string | null): DiffTarget {
  const onBase = !!branch && !!base && (base === branch || base === `origin/${branch}`);
  if (base && !onBase) return { from: { mergeBaseWith: base }, scope: "branch", label: base };
  if (upstream) return { from: { mergeBaseWith: upstream }, scope: "unpushed", label: upstream };
  return { from: "HEAD", scope: "uncommitted", label: "HEAD" };
}

const STATUS: Record<string, DiffFileStatus> = { A: "added", M: "modified", D: "deleted", T: "modified" };

/** Parses `git diff --name-status -z --no-renames`. */
export function parseNameStatusZ(out: string): DiffFile[] {
  const parts = out.split("\0");
  const files: DiffFile[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const code = parts[i] ?? "";
    const path = parts[i + 1] ?? "";
    if (!code || !path) continue;
    const status = STATUS[code[0] ?? ""];
    if (status) files.push({ path, status });
  }
  return files;
}

/** Parses `git ls-files --others --exclude-standard -z` (untracked files). */
/**
 * Parses `git ls-files --others --exclude-standard -z`. A folder with its own `.git`
 * (a nested repository, or a worktree created inside this one) is listed as `dir/`:
 * it becomes a `nested` entry. Folders in `skip` (worktrees of this same repository,
 * relative to this worktree — they're sessions of their own) are left out.
 */
export function parseUntrackedZ(out: string, skip: ReadonlySet<string> = new Set()): DiffFile[] {
  return out
    .split("\0")
    .filter((p) => p.length > 0)
    .flatMap((raw): DiffFile[] => {
      if (!raw.endsWith("/")) return [{ path: raw, status: "untracked" }];
      const path = raw.replace(/\/+$/, "");
      return path && !skip.has(path) ? [{ path, status: "untracked", nested: true }] : [];
    });
}

/** Tracked changes + untracked files, sorted by path, no duplicates. */
export function mergeFileLists(tracked: readonly DiffFile[], untracked: readonly DiffFile[]): DiffFile[] {
  const byPath = new Map<string, DiffFile>();
  for (const f of [...tracked, ...untracked]) if (!byPath.has(f.path)) byPath.set(f.path, f);
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** A repo-relative path a renderer may ask for: no absolute paths, no `..`, no NUL. */
export function isSafeRelativePath(p: unknown): p is string {
  if (typeof p !== "string" || p.length === 0 || p.length > 4096) return false;
  if (p.startsWith("/") || p.includes("\0") || p.includes("\\")) return false;
  return p.split("/").every((seg) => seg !== ".." && seg !== "." && seg !== "");
}

/** Binary if a NUL byte appears in the first 8 KiB (git's own heuristic). */
export function looksBinary(buf: Uint8Array): boolean {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/**
 * Ignore churn that can't change what the Diff tab shows: `.git` internals (main
 * worktree) and `node_modules` (installs write thousands of files).
 */
export function isRelevantChange(relPath: string | null): boolean {
  if (relPath === null) return true; // unknown: be safe
  const p = relPath.replace(/\\/g, "/");
  if (p === ".git" || p.startsWith(".git/")) return false;
  return !p.split("/").includes("node_modules");
}
