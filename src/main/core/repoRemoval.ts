// Removing a repo from AgentMob (SPEC §5): it leaves the sidebar, its sessions are
// stopped, nothing on disk changes. Pure: what the native dialog says.

export interface RepoRemovalPrompt {
  readonly message: string;
  readonly detail: string;
  readonly buttons: string[];
  /** Shown only when something is running: save the terminals' history first. */
  readonly checkboxLabel?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function repoRemovalPrompt(repoName: string, sessions: number, running: number, repoPath: string): RepoRemovalPrompt {
  const stops =
    running > 0
      ? `${plural(running, "session")} still running will be stopped (agent and shell), and ` +
        `${sessions === running ? (sessions === 1 ? "it leaves" : "they leave") : `all ${sessions} leave`} the sidebar.`
      : sessions > 0
        ? `Its ${plural(sessions, "session")} ${sessions === 1 ? "leaves" : "leave"} the sidebar (nothing is running in ${sessions === 1 ? "it" : "them"}).`
        : "It has no sessions.";
  return {
    message: `Remove ${repoName} from AgentMob?`,
    detail:
      `${stops}\n\nNothing is deleted: ${repoPath}, its worktree folders, branches and commits stay as they are. ` +
      "Add the folder again any time to get its sessions back, with their preview sign-ins (custom session names are forgotten).",
    buttons: [running > 0 ? "Stop and remove" : "Remove", "Cancel"],
    ...(running > 0 ? { checkboxLabel: "Save their terminal history first" } : {}),
  };
}
