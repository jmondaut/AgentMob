// What a session pane's tmux session looks like — used both when attaching a
// terminal and when creating the session detached (presets on a hidden tile).
import type { PaneKind, Session } from "@shared/types";
import type { AttachSpec } from "./core/tmux";
import { tmuxSessionName } from "./core/sessions";

export type PaneSpec = Omit<AttachSpec, "socket" | "configPath">;

export function paneSpec(session: Session, pane: PaneKind, paneCommand: readonly string[] | undefined): PaneSpec {
  return {
    sessionName: tmuxSessionName(session.id, pane),
    cwd: session.worktreePath,
    env: { PORT: String(session.port), AGENTMOB_SESSION_ID: session.id },
    ...(paneCommand ? { command: paneCommand } : {}),
  };
}
