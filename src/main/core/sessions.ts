// Pure session helpers: stable ids, slot allocation, branch names, worktree paths.
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { MAX_EXTRA_TERMINALS, type ExtraPane, type PaneId } from "@shared/types";

/** Stable id for a worktree path, so discovered worktrees map to stored sessions. */
export function sessionIdFor(worktreePath: string): string {
  const normalized = worktreePath.replace(/\/+$/, "") || "/";
  return createHash("sha1").update(normalized).digest("hex").slice(0, 10);
}

/** Smallest non-negative slot not in use. */
export function nextFreeSlot(used: Iterable<number>): number {
  const taken = new Set(used);
  let slot = 0;
  while (taken.has(slot)) slot++;
  return slot;
}

/**
 * A subset of git-check-ref-format(1) that is enough to reject what users mistype
 * in a "new branch" field. Returns an error message or null when valid.
 */
export function branchNameError(name: string): string | null {
  if (name.trim() !== name || name.length === 0) return "Branch name is empty or has surrounding spaces.";
  if (name.length > 200) return "Branch name is too long.";
  // eslint-disable-next-line no-control-regex -- git rejects control characters in ref names
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(name)) return "Branch name has a space or one of ~ ^ : ? * [ \\.";
  if (name.startsWith("-")) return "Branch name can't start with '-'.";
  if (name.startsWith("/") || name.endsWith("/") || name.includes("//")) return "Branch name has an empty path segment.";
  if (name.endsWith(".") || name.endsWith(".lock")) return "Branch name can't end with '.' or '.lock'.";
  if (name.includes("..") || name.includes("@{") || name === "@") return "Branch name can't contain '..' or '@{'.";
  if (name.split("/").some((seg) => seg.startsWith("."))) return "A branch path segment can't start with '.'.";
  return null;
}

/** Filesystem-friendly form of a branch name: `feat/login` → `feat-login`. */
export function branchSlug(branch: string): string {
  return branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "worktree";
}

/** Where a new worktree for `branch` goes: `<repo-parent>/<repo-name>-worktrees/<slug>`. */
export function worktreePathFor(repoPath: string, branch: string): string {
  const repo = repoPath.replace(/\/+$/, "");
  return join(dirname(repo), `${basename(repo)}-worktrees`, branchSlug(branch));
}

/** tmux session name for a pane: `agentmob-<sessionId>-<agent|shell|term-N>` (SPEC §5). */
export function tmuxSessionName(sessionId: string, pane: PaneId): string {
  return `agentmob-${sessionId}-${pane}`;
}

export function extraPane(n: number): ExtraPane {
  return `term-${n}`;
}

/** `term-3` → 3; anything else (including `term-0`, `term-07`, `term-99`) → null. */
export function extraNumber(pane: string): number | null {
  const m = /^term-([1-9]\d?)$/.exec(pane);
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= MAX_EXTRA_TERMINALS ? n : null;
}

/** Numbers of a session's extra terminals among tmux session names, ascending. */
export function extraNumbers(sessionNames: Iterable<string>, sessionId: string): number[] {
  const prefix = `agentmob-${sessionId}-`;
  const out: number[] = [];
  for (const name of sessionNames) {
    if (!name.startsWith(prefix)) continue;
    const n = extraNumber(name.slice(prefix.length));
    if (n !== null) out.push(n);
  }
  return out.sort((a, b) => a - b);
}

/** Lowest unused extra-terminal number, or null when all are taken. */
export function nextExtraNumber(used: readonly number[]): number | null {
  for (let n = 1; n <= MAX_EXTRA_TERMINALS; n++) if (!used.includes(n)) return n;
  return null;
}
