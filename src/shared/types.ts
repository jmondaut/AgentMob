// Types shared by main, preload and renderer. Keep main and renderer in sync here.

/** Command-line switch main uses to hand the app version to the sandboxed preload. */
export const APP_VERSION_ARG = "--agentmob-app-version=";

/** The API the preload script exposes as `window.agentmob`. Small and typed on purpose. */
export interface AgentmobApi {
  readonly platform: string;
  readonly versions: {
    readonly app: string;
    readonly electron: string;
  };
}

/**
 * One session = one worktree + agent pane + shell pane + preview (CLAUDE.md).
 * Filled in by iteration 1.
 */
export interface Session {
  readonly id: string;
  readonly worktreePath: string;
  readonly branch: string;
  readonly slot: number;
  readonly port: number;
}
