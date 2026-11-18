// Plain-words summary of what Stop / Delete will do (SPEC §5), shown in the dialog
// so nobody has to guess whether a session is closed, stopped or destroyed.
import { folderName } from "./names";
import type { RemovalCheck } from "./types";

export interface RemovalOptions {
  readonly removeWorktree: boolean;
  readonly stash: boolean;
  readonly deleteBranch: boolean;
  readonly clearPreview: boolean;
  readonly saveHistory: boolean;
}

export interface RemovalSummary {
  readonly happens: string[];
  readonly kept: string[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function removalSummary(mode: "end" | "remove", check: RemovalCheck | null, o: RemovalOptions, where: { folder: string; branch: string }): RemovalSummary {
  const happens: string[] = [];
  const kept: string[] = [];
  const folder = folderName(where.folder);
  if (o.saveHistory) happens.push("Saves both terminals' history to a text file first.");

  if (mode === "end" || !check) {
    happens.push("Stops the agent and the shell: whatever runs in them ends.");
    kept.push(`The folder ${folder} and every file in it.`);
    kept.push(`The branch ${where.branch} and its commits.`);
    kept.push("The session in the sidebar: showing it again starts fresh shells.");
    kept.push("The preview's cookies and sign-ins.");
    return { happens, kept };
  }

  const dirty = check.changedCount + check.untrackedCount;
  const removing = o.removeWorktree && !check.isMain && !check.locked && check.listed;
  if (removing && dirty > 0 && o.stash) happens.push(`Stashes ${plural(dirty, "uncommitted change")} (get them back with "git stash pop").`);
  if (removing) {
    happens.push(
      check.ignoredCount > 0
        ? `Deletes the folder ${folder}, including ${plural(check.ignoredCount, "ignored item")} listed above.`
        : `Deletes the folder ${folder}.`,
    );
  }
  happens.push("Stops the agent and the shell: whatever runs in them ends.");
  if (removing) happens.push("Removes the session from the sidebar.");
  if (removing && o.deleteBranch && check.branch) happens.push(`Deletes the branch ${check.branch} if it's merged (git refuses otherwise).`);
  if (o.clearPreview) happens.push("Clears the preview's cookies and storage.");

  if (!removing) kept.push(`The folder ${folder} and its files; the session stays in the sidebar.`);
  if (removing && dirty > 0) kept.push("Your uncommitted changes, in the stash.");
  if (check.branch && !(removing && o.deleteBranch)) {
    const n = check.notOnBase;
    kept.push(n ? `The branch ${check.branch} and its ${plural(n, "commit")} not on ${check.base ?? "the base"}.` : `The branch ${check.branch}.`);
  }
  if (!o.clearPreview) kept.push("The preview's cookies and sign-ins.");
  kept.push("The repository itself and every other session.");
  return { happens, kept };
}
