// What a session pane's tmux session looks like — used both when attaching a
// terminal and when creating the session detached (presets on a hidden tile).
import type { PaneKind, Session } from "@shared/types";
import type { AttachSpec } from "./core/tmux";
import { tmuxSessionName } from "./core/sessions";

export type PaneSpec = Omit<AttachSpec, "socket" | "configPath">;

export interface PaneOptions {
  /** Pane command override (dev/test only). */
  readonly paneCommand: readonly string[] | undefined;
  /** Status server URL exported as AGENTMOB_STATUS_URL (SPEC §4). */
  readonly statusUrl: () => string | undefined;
}

export function paneSpec(session: Session, pane: PaneKind, opts: PaneOptions): PaneSpec {
  const paneCommand = opts.paneCommand;
  const statusUrl = opts.statusUrl();
  return {
    sessionName: tmuxSessionName(session.id, pane),
    cwd: session.worktreePath,
    env: {
      PORT: String(session.port),
      AGENTMOB_SESSION_ID: session.id,
      ...(statusUrl ? { AGENTMOB_STATUS_URL: statusUrl } : {}),
    },
    ...(paneCommand ? { command: paneCommand } : {}),
  };
}
