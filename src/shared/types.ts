// Types shared by main, preload and renderer. Keep main and renderer in sync here.

/** Command-line switch main uses to hand the app version to the sandboxed preload. */
export const APP_VERSION_ARG = "--agentmob-app-version=";

/** An agent id: one of `AppState.agents`, or "shell" (no agent). See shared/agents.ts. */
export type AgentKind = string;
export type PaneKind = "agent" | "shell";
/** An extra terminal of a session (SPEC §3): `term-<n>`, n = 1…MAX_EXTRA_TERMINALS. */
export type ExtraPane = `term-${number}`;
/** The Files tab's editor (SPEC §6): vim on the file picked there, while it runs. */
export type FilesPane = "files";
export type PaneId = PaneKind | ExtraPane | FilesPane;
/** At most this many extra terminals per session. */
export const MAX_EXTRA_TERMINALS = 6;
/** "stopped": neither the agent nor the shell pane is running (nothing to stop). */
export type AgentStatus = "busy" | "waiting" | "idle" | "unknown" | "stopped";
export type StatusMap = Readonly<Record<string, AgentStatus>>;

/**
 * An agent the user can start in a session's agent pane (SPEC §2): its command is
 * typed into the pane's shell. `kind: "claude"` = Claude Code (status from its hook);
 * `claudeConfigDir` = which Claude Code account (CLAUDE_CONFIG_DIR), null = default.
 */
export interface AgentConfig {
  readonly id: string;
  readonly name: string;
  readonly command: string;
  readonly kind: "claude" | "other";
  readonly claudeConfigDir: string | null;
  /** Shipped with AgentMob: can be edited, not deleted. */
  readonly builtin: boolean;
}

/** A git repository the user added (its main worktree). */
export interface Repo {
  readonly path: string;
  readonly name: string;
}

/** One entry of `git worktree list --porcelain`. */
export interface Worktree {
  readonly path: string;
  readonly head: string | null;
  /** Short branch name (`feature/x`), null when detached or bare. */
  readonly branch: string | null;
  readonly bare: boolean;
  readonly detached: boolean;
  readonly locked: boolean;
  readonly prunable: boolean;
}

/** One session = one worktree + agent pane + shell pane + preview. */
export interface Session {
  readonly id: string;
  readonly repoPath: string;
  readonly worktreePath: string;
  /** Branch name, or a short HEAD description when detached. */
  readonly branch: string;
  readonly slot: number;
  readonly port: number;
  readonly agent: AgentKind;
  /** Name chosen by the user; null = named after the branch (shared/names.ts). */
  readonly name: string | null;
  readonly visible: boolean;
  /** When the tile was last opened (ms epoch); orders newly opened tiles. */
  readonly shownAt: number;
}

/** Grid pages (SPEC §3). */
export interface LayoutState {
  /** Open (visible) session ids, in display order; page k holds k*perPage… */
  readonly order: readonly string[];
  /** Tiles per page, 1–9. */
  readonly perPage: number;
}

export interface AppState {
  readonly agents: readonly AgentConfig[];
  readonly repos: readonly Repo[];
  readonly sessions: readonly Session[];
  readonly layout: LayoutState;
}

export type CreateSessionRequest =
  | {
      readonly kind: "new-branch";
      readonly repoPath: string;
      readonly branch: string;
      readonly agent: AgentKind;
      /** Local branch the new one starts from; omitted = the repo folder's current commit. */
      readonly startPoint?: string;
      /** Fetch from origin and fast-forward `startPoint` before branching. */
      readonly update?: boolean;
    }
  /** A new worktree folder for a branch that exists but isn't checked out anywhere. */
  | { readonly kind: "existing-branch"; readonly repoPath: string; readonly branch: string; readonly agent: AgentKind }
  | { readonly kind: "existing"; readonly repoPath: string; readonly worktreePath: string; readonly agent: AgentKind };

export interface BranchInfo {
  readonly name: string;
  /** Worktree folder that has it checked out, or null. */
  readonly checkedOutAt: string | null;
  /** The repo's default branch (main/master…): what a new branch starts from by default. */
  readonly isDefault?: true;
}

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export interface TerminalOpenRequest {
  readonly sessionId: string;
  readonly pane: PaneId;
  readonly cols: number;
  readonly rows: number;
}

export type Unsubscribe = () => void;

export type DiffFileStatus = "added" | "modified" | "deleted" | "untracked";

export interface DiffFile {
  /** Path relative to the worktree root. */
  readonly path: string;
  readonly status: DiffFileStatus;
  /** A folder holding its own git repository (git lists it as `dir/`): not a file to open. */
  readonly nested?: true;
}

/**
 * branch: the branch since it left the base + uncommitted; unpushed: on the base
 * branch itself, vs its upstream; uncommitted: vs HEAD only.
 */
export type DiffScope = "branch" | "unpushed" | "uncommitted";

export interface DiffSummary {
  /** What the worktree is compared with, e.g. "main", "origin/main" or "HEAD". */
  readonly base: string;
  readonly scope: DiffScope;
  /** The worktree's branch (null when detached). */
  readonly branch: string | null;
  readonly files: readonly DiffFile[];
  /** More files changed than are listed (the list is capped). */
  readonly truncated: boolean;
}

export interface FileDiff {
  readonly path: string;
  readonly original: string;
  readonly modified: string;
  /** Not shown as text: binary or larger than the limit. */
  readonly skipped: "binary" | "too-large" | "nested" | null;
}

/** Where a preview view sits, in the main window's content coordinates (CSS px). */
export interface PreviewBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PreviewState {
  readonly url: string;
  readonly title: string;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly loading: boolean;
  /** The session's pop-up (SPEC §6: at most one), shown under the main page. */
  readonly popup: PopupState | null;
}

export interface PopupState {
  readonly url: string;
  /** Increments each time a new pop-up opens (replacing one flashes the panel). */
  readonly serial: number;
}

/** Which of a session's views a call is about. */
export type PreviewTarget = "page" | "popup";

export interface HookInstallStatus {
  readonly installed: boolean;
  readonly settingsPath: string;
}

/** Whether a Claude Code account (config folder) is signed in. */
export interface AccountAuth {
  readonly loggedIn: boolean;
  readonly email?: string | undefined;
  readonly method?: string | undefined;
}

/** What removing a session would affect (SPEC §5), computed by main from git. */
export interface RemovalCheck {
  readonly sessionId: string;
  readonly worktreePath: string;
  /** Checked-out branch, null when detached. */
  readonly branch: string | null;
  /** The repository's own folder (main worktree): can be ended, never removed. */
  readonly isMain: boolean;
  readonly locked: boolean;
  /** Found in `git worktree list` (false: never remove it). */
  readonly listed: boolean;
  readonly changed: readonly string[];
  readonly changedCount: number;
  readonly untracked: readonly string[];
  readonly untrackedCount: number;
  /** Ignored files/folders `git worktree remove` would delete (folders collapsed). */
  readonly ignored: readonly string[];
  readonly ignoredCount: number;
  /** Base branch and how many commits of HEAD aren't on it (null: unknown). */
  readonly base: string | null;
  readonly notOnBase: number | null;
  /** Upstream branch and how many commits aren't pushed to it (null: no upstream). */
  readonly upstream: string | null;
  readonly notPushed: number | null;
}

export interface RemoveRequest {
  readonly sessionId: string;
  readonly removeWorktree: boolean;
  /** Stash uncommitted + untracked changes first (required when removing a dirty worktree). */
  readonly stash: boolean;
  /** The user confirmed the listed ignored files may be deleted. */
  readonly ignoredAcknowledged: boolean;
  /** How many ignored items the dialog showed: more at removal time → refused. */
  readonly ignoredSeen: number;
  /** `git branch -d` (git refuses unmerged branches). */
  readonly deleteBranch: boolean;
  /** Clear the preview's cookies and storage. */
  readonly clearPreview: boolean;
  /** Save both panes' terminal history to a file first. */
  readonly saveHistory: boolean;
}

export interface RemoveOutcome {
  /** One line per thing done or kept, in order. */
  readonly done: readonly string[];
  /** Set when a step failed: what's left as it was. */
  readonly problem: string | null;
  readonly historyFile: string | null;
}

/** One commit in the History tab (SPEC §6). */
export interface CommitInfo {
  readonly hash: string;
  readonly short: string;
  readonly subject: string;
  readonly author: string;
  /** Author date, unix seconds. */
  readonly time: number;
  readonly parents: number;
  /** On the session's branch since it left its base (or not pushed, on the base itself). */
  readonly mine: boolean;
}

export interface CommitLog {
  readonly branch: string | null;
  /** What `mine` is measured against ("main", "origin/main"), or null when nothing is. */
  readonly base: string | null;
  readonly scope: DiffScope;
  readonly commits: readonly CommitInfo[];
  /** More commits exist than are listed. */
  readonly truncated: boolean;
}

export interface CommitDetail {
  readonly hash: string;
  readonly author: string;
  readonly time: number;
  /** Full message. */
  readonly message: string;
  readonly parents: number;
  /** Files changed, against the first parent (an empty tree for the root commit). */
  readonly files: readonly DiffFile[];
  readonly truncated: boolean;
}

/** Files tab: the worktree's files (tracked, plus new ones not ignored). */
export interface FileList {
  readonly files: readonly string[];
  /** Only the first files are listed (very big worktree). */
  readonly truncated: boolean;
  /** vim is running in the Files tab (it survives an app restart). */
  readonly editorOpen: boolean;
}

/** The API the preload script exposes as `window.agentmob`. Small and typed on purpose. */
export interface AgentmobApi {
  readonly platform: string;
  readonly versions: {
    readonly app: string;
    readonly electron: string;
  };
  readonly state: {
    get(): Promise<AppState>;
    onChanged(cb: (state: AppState) => void): Unsubscribe;
  };
  readonly repos: {
    /** Opens the folder picker; adds the chosen repo. `null` = cancelled. */
    add(): Promise<Result<Repo> | null>;
    /** Asks (native dialog) and removes the repo from AgentMob; nothing on disk changes. `null` = cancelled. */
    remove(repoPath: string): Promise<Result<RemoveOutcome> | null>;
    worktrees(repoPath: string): Promise<Result<Worktree[]>>;
    /** Local branches and where each is checked out (null: nowhere). */
    branches(repoPath: string): Promise<Result<BranchInfo[]>>;
    /** Where a new branch's worktree folder would go. */
    worktreePathFor(repoPath: string, branch: string): Promise<string>;
  };
  readonly sessions: {
    create(req: CreateSessionRequest): Promise<Result<Session>>;
    setVisible(sessionId: string, visible: boolean): Promise<Result<null>>;
    /** Stops the session's agent and shell (tmux) and hides it; files untouched. */
    end(sessionId: string, saveHistory: boolean): Promise<Result<RemoveOutcome>>;
    /** What removing would affect: changes, ignored files, unmerged/unpushed commits. */
    removalCheck(sessionId: string): Promise<Result<RemovalCheck>>;
    remove(req: RemoveRequest): Promise<Result<RemoveOutcome>>;
    /** Renames a session; "" goes back to the branch name. */
    rename(sessionId: string, name: string): Promise<Result<null>>;
    /** Moves an open session to `toIndex` in the page order (clamped). */
    move(sessionId: string, toIndex: number): Promise<Result<null>>;
    /** Types the agent's launch command into the session's agent pane. */
    launch(sessionId: string, agent: string): Promise<Result<null>>;
  };
  readonly extras: {
    /** Numbers of the session's live extra terminals, ascending. */
    list(sessionId: string): Promise<Result<number[]>>;
    /** Starts a new extra terminal (a shell in the worktree); resolves to its number. */
    add(sessionId: string): Promise<Result<number>>;
    /** Kills an extra terminal and whatever runs in it. */
    kill(sessionId: string, n: number): Promise<Result<null>>;
  };
  readonly layout: {
    /** Tiles per page, 1–9. */
    setPerPage(perPage: number): Promise<Result<null>>;
  };
  readonly status: {
    get(): Promise<StatusMap>;
    onChanged(cb: (statuses: StatusMap) => void): Unsubscribe;
  };
  readonly hooks: {
    /** Is AgentMob's Claude Code status hook installed in the user's settings? */
    /** For a Claude agent's account (its config folder), or the default account. */
    status(agentId?: string): Promise<Result<HookInstallStatus>>;
    /** Asks for consent (native dialog in main), then installs. `null` = declined. */
    install(agentId?: string): Promise<Result<HookInstallStatus> | null>;
  };
  readonly accounts: {
    /** Is this Claude Code account (agent id) signed in? Runs `claude auth status` with its folder. */
    status(agentId: string): Promise<Result<AccountAuth>>;
    /** `claude auth login` for the account, after a confirmation dialog: opens the browser,
     *  resolves when it ends. `null` = declined. */
    login(agentId: string): Promise<Result<AccountAuth> | null>;
    /** Stops a login in progress. */
    cancelLogin(agentId: string): Promise<Result<null>>;
    /** `claude auth logout` for the account, after a confirmation dialog. `null` = declined. */
    logout(agentId: string): Promise<Result<AccountAuth> | null>;
  };
  readonly agents: {
    /** Replaces the agent list (validated in main). Built-ins can't be removed. */
    save(agents: readonly AgentConfig[]): Promise<Result<null>>;
  };
  readonly files: {
    list(sessionId: string): Promise<Result<FileList>>;
    /** Opens one of the listed files in the Files tab's vim (started if needed). */
    open(sessionId: string, path: string): Promise<Result<null>>;
  };
  readonly diff: {
    /** Starts watching a session's worktree; resolves to the current summary. */
    watch(sessionId: string): Promise<Result<DiffSummary>>;
    unwatch(sessionId: string): void;
    file(sessionId: string, path: string): Promise<Result<FileDiff>>;
    onChanged(cb: (sessionId: string, summary: DiffSummary) => void): Unsubscribe;
  };
  readonly history: {
    /** The session's commits, newest first (HEAD of its worktree). */
    log(sessionId: string): Promise<Result<CommitLog>>;
    commit(sessionId: string, hash: string): Promise<Result<CommitDetail>>;
    /** One file of a commit: at its first parent vs at the commit. */
    file(sessionId: string, hash: string, path: string): Promise<Result<FileDiff>>;
  };
  readonly preview: {
    /** Loads what the user typed (normalised: `localhost:3200` → http://…). */
    navigate(sessionId: string, input: string): Promise<Result<string>>;
    /** Places and shows the session's page or pop-up view. */
    show(sessionId: string, bounds: PreviewBounds, target: PreviewTarget): void;
    /** Hides without destroying (tab switch, dialog on top). */
    hide(sessionId: string, target: PreviewTarget): void;
    /** Closes the session's pop-up (as if it called window.close()). */
    closePopup(sessionId: string): void;
    /** Drops the views, page and pop-up (tile hidden / unmounted). */
    close(sessionId: string): void;
    back(sessionId: string): void;
    forward(sessionId: string): void;
    reload(sessionId: string): void;
    devtools(sessionId: string): void;
    /** Opens an http(s) URL in Chrome (or the default browser). */
    openInBrowser(url: string): Promise<Result<null>>;
    onState(cb: (sessionId: string, state: PreviewState) => void): Unsubscribe;
  };
  readonly terminals: {
    /** Attaches a terminal to a session pane; resolves to a terminal id. */
    open(req: TerminalOpenRequest): Promise<Result<string>>;
    write(termId: string, data: string): void;
    resize(termId: string, cols: number, rows: number): void;
    close(termId: string): void;
    onData(cb: (termId: string, data: string) => void): Unsubscribe;
    onExit(cb: (termId: string, exitCode: number) => void): Unsubscribe;
  };
}
