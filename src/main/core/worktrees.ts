// Parser for `git worktree list --porcelain` (git ≥ 2.7). Records are separated by
// blank lines; each line is `<attr>` or `<attr> <value>`.
// See git-worktree(1) › "Porcelain Format".
import type { Worktree } from "@shared/types";

export function parseWorktreePorcelain(text: string): Worktree[] {
  const out: Worktree[] = [];
  const blocks = text.replace(/\r\n/g, "\n").split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.length > 0);
    if (lines.length === 0) continue;
    let path: string | null = null;
    let head: string | null = null;
    let branch: string | null = null;
    let bare = false;
    let detached = false;
    let locked = false;
    let prunable = false;
    for (const line of lines) {
      const sp = line.indexOf(" ");
      const key = sp === -1 ? line : line.slice(0, sp);
      const value = sp === -1 ? "" : line.slice(sp + 1);
      switch (key) {
        case "worktree": path = value; break;
        case "HEAD": head = value; break;
        case "branch": branch = shortBranch(value); break;
        case "bare": bare = true; break;
        case "detached": detached = true; break;
        case "locked": locked = true; break;
        case "prunable": prunable = true; break;
        default: break; // unknown attributes are ignored (forward compatible)
      }
    }
    if (path) out.push({ path, head, branch, bare, detached, locked, prunable });
  }
  return out;
}

export function shortBranch(ref: string): string {
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref;
}

/** Label for a worktree's tile/sidebar: branch, or `detached@abc1234`. */
export function worktreeLabel(wt: Pick<Worktree, "branch" | "head" | "bare">): string {
  if (wt.branch) return wt.branch;
  if (wt.bare) return "(bare)";
  return wt.head ? `detached@${wt.head.slice(0, 7)}` : "(unknown)";
}
