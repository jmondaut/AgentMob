// Files tab (SPEC §6): pick a worktree file by name, review and edit it in vim.
// Pure parts: which files are offered, and how vim is started or told to switch file.
import { isSafeRelativePath } from "./diff";

/** Bigger worktrees are cut (the tab says so): the list travels over IPC on every open. */
export const MAX_FILES = 50_000;

/** The program the Files tab edits with (SPEC §6: vim, not a built-in editor). */
export const EDITOR = "vim";

// eslint-disable-next-line no-control-regex -- control characters can't be typed into vim's command line safely
const CONTROL = /[\x00-\x1f\x7f]/;

/** A path the Files tab can offer and open: relative, inside the worktree, printable. */
export function isOfferablePath(p: unknown): p is string {
  return isSafeRelativePath(p) && !CONTROL.test(p);
}

/**
 * `git ls-files -z --cached --others --exclude-standard` → tracked files plus new ones
 * not ignored, each once, in git's order. Nested repositories (listed as `dir/`) and
 * names that can't be opened safely are left out.
 */
export function parseLsFilesZ(out: string, max = MAX_FILES): { files: string[]; truncated: boolean } {
  const seen = new Set<string>();
  const files: string[] = [];
  for (const entry of out.split("\0")) {
    if (!entry || entry.endsWith("/") || seen.has(entry) || !isOfferablePath(entry)) continue;
    seen.add(entry);
    if (files.length === max) return { files, truncated: true };
    files.push(entry);
  }
  return { files, truncated: false };
}

/**
 * True when `target` (a fully resolved path) is inside `root` (resolved too). A
 * symlink git lists may point anywhere: vim must not open (and write) outside.
 */
export function isInside(root: string, target: string): boolean {
  const base = root.endsWith("/") ? root : `${root}/`;
  return target.startsWith(base);
}

/** Environment variable naming the folder for vim's swap files (set on the Files pane). */
export const SWAP_ENV = "AGENTMOB_VIM_SWAP";

/**
 * The Files pane's command when it starts: vim on that one file. Swap files go to
 * AgentMob's own folder first (`//`: full path in the name) instead of next to the
 * file — a `.x.swp` in the worktree would show in the Diff tab and could be
 * committed by an agent's `git add -A`. Set before the user's vimrc, which can
 * still change it. `--`: a file name is never read as an option.
 */
export function editorCommand(path: string): string[] {
  return [EDITOR, "--cmd", "set directory^=$" + SWAP_ENV + "//", "--", path];
}

/** True when the pane's foreground program is a vim (so it can be told to switch file). */
export function isEditorCommand(command: string): boolean {
  const name = command.trim().split("/").pop() ?? "";
  return /^(n?vim|vi|view)$/.test(name);
}

/**
 * Vim command line that opens `path` in a running vim. `confirm`: unsaved changes
 * ask (save / discard / cancel) instead of failing with E37 or being lost.
 * `fnameescape` handles spaces, `%`, `#`…; a single quote is doubled inside '…'.
 */
export function vimEditCommand(path: string): string {
  return `:execute 'confirm edit ' . fnameescape('${path.replace(/'/g, "''")}')`;
}
