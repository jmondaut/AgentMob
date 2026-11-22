// PATH as the user's login shell sets it. An app opened from Finder or the Dock gets
// launchd's minimal PATH (/usr/bin:/bin:/usr/sbin:/sbin), so CLIs installed with
// Homebrew, nvm, mise… wouldn't be found. Pure parts; the spawn is in main/loginPath.ts.

const MARK = "__AGENTMOB_PATH__";

/** Shell command that prints PATH between markers (rc files may print other things). */
export const SHELL_PATH_COMMAND = `printf '%s%s%s' '${MARK}' "$PATH" '${MARK}'`;

/** The PATH entries printed by SHELL_PATH_COMMAND, or null if the output has none. */
export function parseShellPath(output: string): string[] | null {
  const start = output.indexOf(MARK);
  if (start === -1) return null;
  const end = output.indexOf(MARK, start + MARK.length);
  if (end === -1) return null;
  const dirs = output
    .slice(start + MARK.length, end)
    .split(":")
    .filter((d) => d.startsWith("/") && !d.includes("\0") && !d.includes("\n"));
  return dirs.length > 0 ? dirs : null;
}

/** Login-shell entries first, then the current ones; no duplicates, absolute only. */
export function mergePath(login: readonly string[], current: string | undefined): string {
  const cur = (current ?? "").split(":").filter((d) => d.startsWith("/"));
  return [...new Set([...login, ...cur])].join(":");
}

/** The shell to ask: $SHELL when it's an absolute path, else zsh (macOS default). */
export function loginShell(shellEnv: string | undefined): string {
  return shellEnv && /^\/[\w./+-]+$/.test(shellEnv) && !shellEnv.includes("..") ? shellEnv : "/bin/zsh";
}

/**
 * Whether a PATH folder from the login shell may be searched for tools AgentMob runs
 * itself (git, tmux, claude): owned by the user or root, not writable by others.
 */
export function isTrustedDir(st: { readonly uid: number; readonly mode: number; readonly isDirectory: boolean }, uid: number): boolean {
  return st.isDirectory && (st.uid === uid || st.uid === 0) && (st.mode & 0o022) === 0;
}
