// End / remove a session (SPEC §5): pure parsing and the decision of what a removal
// may do. Principle: nothing is lost unless the user ticked it, and git's own safety
// (no `worktree remove --force`, no `branch -D`) stays on.
import type { RemovalCheck, RemoveRequest, Result } from "@shared/types";

export const MAX_LISTED = 200;

export interface StatusLists {
  readonly changed: string[];
  readonly untracked: string[];
  readonly ignored: string[];
}

/**
 * `git status --porcelain=v1 -z -unormal --ignored=traditional`: entries are
 * `XY path\0`, renames/copies add `\0origPath`. `??` untracked, `!!` ignored.
 */
export function parseStatusZ(out: string): StatusLists {
  const changed: string[] = [];
  const untracked: string[] = [];
  const ignored: string[] = [];
  const parts = out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i] ?? "";
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const path = entry.slice(3);
    if (xy === "??") untracked.push(path);
    else if (xy === "!!") ignored.push(path);
    else {
      changed.push(path);
      if (xy.includes("R") || xy.includes("C")) i++; // skip the original path
    }
  }
  return { changed, untracked, ignored };
}

export function capList(items: readonly string[]): { items: string[]; count: number } {
  return { items: items.slice(0, MAX_LISTED), count: items.length };
}

/**
 * The native confirmation main shows before a removal deletes ignored files (.env,
 * build output…): the in-window tick box alone isn't enough for files git can't bring
 * back. Button 0 deletes, button 1 (default, Esc) keeps everything.
 */
export function ignoredDeletePrompt(folder: string, ignored: readonly string[], count: number): { message: string; detail: string; buttons: string[] } {
  const shown = ignored.slice(0, 8);
  const more = count - shown.length;
  return {
    message: `Delete ${count} ignored item${count === 1 ? "" : "s"} in ${folder}?`,
    detail:
      "git doesn't track these and they aren't stashed, so they can't be recovered:\n" +
      shown.map((f) => `  • ${f}`).join("\n") +
      (more > 0 ? `\n  … and ${more} more` : "") +
      "\n\nCopy anything you need (for example .env files) before deleting.",
    buttons: ["Delete the folder", "Cancel"],
  };
}

export type RemovalStep = "save-history" | "stash" | "end" | "remove-worktree" | "delete-branch" | "clear-preview";

/** What a removal request will do, in order — or why it can't. Re-run in main right before acting. */
export function planRemoval(check: RemovalCheck, req: RemoveRequest): Result<RemovalStep[]> {
  const fail = (error: string): Result<RemovalStep[]> => ({ ok: false, error });
  const dirty = check.changedCount + check.untrackedCount > 0;
  if (req.removeWorktree || req.deleteBranch) {
    if (check.isMain) return fail("This is the repository's own folder: it can be ended, not removed.");
    if (check.locked) return fail("This worktree is locked (git worktree lock): unlock it first.");
    if (!check.listed) return fail("git doesn't list this folder as a worktree of the repository any more.");
  }
  if (req.removeWorktree && dirty && !req.stash) {
    return fail("The worktree has uncommitted or untracked files: stash them first, or keep the worktree.");
  }
  if (req.removeWorktree && check.ignoredCount > 0 && !req.ignoredAcknowledged) {
    return fail("Removing the worktree deletes its ignored files: confirm you've saved what you need.");
  }
  if (req.removeWorktree && check.ignoredCount > req.ignoredSeen) {
    return fail("New ignored files appeared since the dialog opened: check the list again.");
  }
  if (req.deleteBranch && !check.branch) return fail("The worktree has no branch checked out (detached HEAD).");
  if (req.deleteBranch && !req.removeWorktree) return fail("The branch is checked out in this worktree: remove the worktree too.");

  // The worktree goes before the panes stop: if git refuses, the agent keeps running.
  const steps: RemovalStep[] = [];
  if (req.saveHistory) steps.push("save-history");
  if (req.removeWorktree && dirty) steps.push("stash");
  if (req.removeWorktree) steps.push("remove-worktree");
  steps.push("end");
  if (req.deleteBranch) steps.push("delete-branch");
  if (req.clearPreview) steps.push("clear-preview");
  return { ok: true, value: steps };
}

/** `<repo>-<branch-slug>-<YYYYMMDD-HHMMSS>.txt` for saved terminal history. */
export function historyFileName(repoName: string, branch: string, now: Date): string {
  const slug = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "session";
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `${slug(repoName)}-${slug(branch)}-${stamp}.txt`;
}

/** Plain-text history file: both panes, headed. */
export function historyText(branch: string, panes: readonly { name: string; text: string }[]): string {
  return panes.map((p) => `===== ${branch} — ${p.name} pane =====\n${p.text.replace(/\s+$/, "")}\n`).join("\n");
}
