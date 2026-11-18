// Adding a folder that isn't a git repository yet: AgentMob offers `git init` and a
// first commit (worktrees branch from a commit). Pure: what to ask, and what to warn about.

/** Top-level entries that are usually not meant to be committed. */
const RISKY = [/^node_modules$/, /^\.env(\..*)?$/, /^dist$/, /^build$/, /^target$/, /^\.?venv$/, /^__pycache__$/, /^\.DS_Store$/];

export function riskyEntries(entries: readonly string[], hasGitignore: boolean): string[] {
  if (hasGitignore) return [];
  return entries.filter((e) => RISKY.some((r) => r.test(e))).sort();
}

export type InitChoice = "commit-files" | "empty" | "cancel";

export interface InitPrompt {
  readonly message: string;
  readonly detail: string;
  readonly buttons: string[];
  /** What each button means, same order. */
  readonly choices: InitChoice[];
}

/** Never turn `/`, the home folder or a folder above it into a repository. */
export function isUnsafeInitRoot(path: string, home: string): boolean {
  const p = path.replace(/\/+$/, "") || "/";
  const h = home.replace(/\/+$/, "");
  return p === "/" || p === h || h.startsWith(`${p}/`);
}

export function initPrompt(folderName: string, entries: readonly string[], hasGitignore: boolean, alreadyGit = false): InitPrompt {
  const message = alreadyGit
    ? `${folderName} is a git repository without any commit yet. Make a first commit?`
    : `${folderName} isn't a git repository yet. Initialize one?`;
  const why =
    "AgentMob runs every session in its own git worktree, and worktrees start from a commit, so the folder needs " +
    "git and a first commit. Nothing else changes in the folder.";
  if (entries.length === 0) {
    const buttons = [alreadyGit ? "Make the first commit" : "Initialize git", "Cancel"];
    return { message, detail: `${why}\n\nThe folder is empty: the first commit will be empty too.`, buttons, choices: ["empty", "cancel"] };
  }
  const risky = riskyEntries(entries, hasGitignore);
  const warning = risky.length
    ? `\n\nThere's no .gitignore, and the folder has ${risky.join(", ")}: those would be committed too. Add a .gitignore first, or pick the empty first commit.`
    : "";
  const count = `\n\nThe folder has ${entries.length} item${entries.length === 1 ? "" : "s"} at its top level.`;
  return {
    message,
    detail:
      `${why}${count}\n\n• Commit the current files: new sessions' folders start with a copy of them.\n` +
      `• Empty first commit: nothing is committed; your files stay untracked, so new sessions start from an empty folder ` +
      `(only the repo folder session sees them).${warning}`,
    buttons: alreadyGit
      ? ["Commit the files", "Make an empty first commit", "Cancel"]
      : ["Initialize and commit the files", "Initialize with an empty first commit", "Cancel"],
    choices: ["commit-files", "empty", "cancel"],
  };
}
