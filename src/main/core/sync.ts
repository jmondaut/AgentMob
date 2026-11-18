// Merges what `git worktree list` reports into the stored sessions (SPEC §5:
// worktrees created outside AgentMob appear automatically).
import type { Session, Worktree } from "@shared/types";
import { MAX_VISIBLE_TILES } from "@shared/layout";
import { portForSlot } from "./ports";
import { nextFreeSlot, sessionIdFor } from "./sessions";
import { worktreeLabel } from "./worktrees";

export interface DiscoveredRepo {
  readonly repoPath: string;
  /** `null` when git failed for this repo (moved, unreadable): keep what we know. */
  readonly worktrees: readonly Worktree[] | null;
}

export interface SyncResult {
  readonly sessions: Session[];
  readonly changed: boolean;
}

/**
 * - each usable worktree (not bare, not prunable) without a session gets one:
 *   agent "shell", hidden, next free slot;
 * - existing sessions get their branch label refreshed;
 * - a session whose worktree is no longer listed is dropped only if its directory
 *   is gone too (`exists`), so a transient git failure never loses sessions.
 */
export function syncSessions(
  current: readonly Session[],
  discovered: readonly DiscoveredRepo[],
  exists: (path: string) => boolean,
): SyncResult {
  let changed = false;
  const byPath = new Map(current.map((s) => [s.worktreePath, s]));
  const listed = new Map<string, Set<string>>(); // repoPath → listed worktree paths
  const labels = new Map<string, string>();
  const added: Session[] = [];
  const slots = current.map((s) => s.slot);

  for (const repo of discovered) {
    if (!repo.worktrees) continue;
    const paths = new Set<string>();
    listed.set(repo.repoPath, paths);
    for (const wt of repo.worktrees) {
      if (wt.bare || wt.prunable || !isUsableWorktreePath(wt.path, exists)) continue;
      paths.add(wt.path);
      labels.set(wt.path, worktreeLabel(wt));
      if (byPath.has(wt.path) || added.some((a) => a.worktreePath === wt.path)) continue;
      const slot = nextFreeSlot(slots);
      slots.push(slot);
      added.push({
        id: sessionIdFor(wt.path),
        repoPath: repo.repoPath,
        worktreePath: wt.path,
        branch: worktreeLabel(wt),
        slot,
        port: portForSlot(slot),
        agent: "shell",
        visible: false,
        shownAt: 0,
      });
    }
  }

  const kept: Session[] = [];
  for (const s of current) {
    const paths = listed.get(s.repoPath);
    if (paths && !paths.has(s.worktreePath) && !exists(s.worktreePath)) {
      changed = true;
      continue;
    }
    const label = labels.get(s.worktreePath);
    if (label !== undefined && label !== s.branch) {
      changed = true;
      kept.push({ ...s, branch: label });
    } else {
      kept.push(s);
    }
  }
  if (added.length > 0) changed = true;
  return { sessions: [...kept, ...added], changed };
}

/**
 * A worktree path comes from repo-controlled metadata (`git worktree list`). It
 * becomes a pane's cwd, so it must be absolute, plain text, and really exist.
 */
export function isUsableWorktreePath(path: string, exists: (path: string) => boolean): boolean {
  // eslint-disable-next-line no-control-regex -- reject control characters in repo-supplied paths
  return path.startsWith("/") && path.length <= 4096 && !/[\x00-\x1f\x7f]/.test(path) && exists(path);
}

/**
 * Shows or hides a session. Showing past the cap hides the least recently shown
 * visible session, so at most MAX_VISIBLE_TILES are ever visible.
 */
export function setVisibility(current: readonly Session[], id: string, visible: boolean, now: number): Session[] {
  const target = current.find((s) => s.id === id);
  if (!target) return [...current];
  let next = current.map((s) => (s.id === id ? { ...s, visible, shownAt: visible ? now : s.shownAt } : s));
  if (!visible) return next;
  const shown = next.filter((s) => s.visible);
  if (shown.length > MAX_VISIBLE_TILES) {
    const evict = shown
      .filter((s) => s.id !== id)
      .sort((a, b) => a.shownAt - b.shownAt || a.slot - b.slot)
      .slice(0, shown.length - MAX_VISIBLE_TILES)
      .map((s) => s.id);
    next = next.map((s) => (evict.includes(s.id) ? { ...s, visible: false } : s));
  }
  return next;
}
