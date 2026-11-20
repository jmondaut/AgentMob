// Repos + sessions: the app's model, persisted in Store. All inputs here have
// already passed core/validate; this layer checks them against the filesystem/git.
import { existsSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import type { AgentConfig, AppState, BranchInfo, CreateSessionRequest, Repo, Result, Session } from "@shared/types";
import { findAgent, SHELL_AGENT } from "@shared/agents";
import { launchCommand, parseAgentList } from "./core/presets";
import { isShellCommand } from "./core/tmux";
import { branchNameError, sessionIdFor, worktreePathFor } from "./core/sessions";
import { setVisibility, syncSessions, type DiscoveredRepo } from "./core/sync";
import { MAX_OPEN_SESSIONS, moveInOrder } from "@shared/layout";
import { addWorktree, baseBranchFor, branchExists, git, listWorktrees, mainWorktreeOf, repoState, prepareStart } from "./git";
import { defaultStartBranch } from "./core/diff";
import { isUnsafeInitRoot } from "./core/repoInit";
import { MAX_NAME_LENGTH, normalizeName } from "@shared/names";
import { paneSpec, type PaneOptions } from "./panes";
import type { Store } from "./store";
import type { TmuxHost } from "./tmuxHost";

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface SessionsDeps {
  readonly store: Store;
  readonly tmux: TmuxHost;
  readonly panes: PaneOptions;
  /** Preset command overrides by agent id (dev/test only). */
  readonly presetOverrides: Readonly<Record<string, string>>;
  /** e2e: commands are always replaced, a real agent CLI never starts. */
  readonly testMode?: boolean;
  /** Where Claude account folders may live (the home folder). */
  readonly home: string;
  readonly now?: () => number;
}

export class Sessions {
  private readonly listeners = new Set<(s: AppState) => void>();
  private syncing: Promise<void> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: SessionsDeps) {
    this.now = deps.now ?? Date.now;
  }

  state(): AppState {
    return this.deps.store.get();
  }

  onChanged(cb: (s: AppState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get(id: string): Session | undefined {
    return this.deps.store.get().sessions.find((s) => s.id === id);
  }

  /**
   * `git init` + a first commit in a folder that isn't a repository yet, then adds it.
   * Called only after the user chose it in main's native dialog.
   */
  async initRepo(dir: string, mode: "commit-files" | "empty"): Promise<Result<Repo>> {
    let path: string;
    try {
      path = realpathSync(dir);
      if (!statSync(path).isDirectory()) return fail(`${path} isn't a folder`);
    } catch (e) {
      return fail(message(e));
    }
    const gitDir = join(path, ".git");
    let created = false;
    try {
      const state = await repoState(path);
      if (state === "repo") return this.addRepo(path);
      if (state === "none") {
        if (isUnsafeInitRoot(path, homedir())) return fail(`AgentMob won't turn ${path} into a git repository: pick a project folder.`);
        if (existsSync(gitDir)) return fail(`${gitDir} exists but git doesn't read it as a repository: check it by hand.`);
        await git(path, ["init", "--quiet"]);
        created = true;
      }
      if (mode === "commit-files") await git(path, ["add", "--all"], 120_000);
      await git(path, ["commit", "--quiet", "--allow-empty", "-m", "Initial commit"], 120_000);
    } catch (e) {
      // Never leave a half-made repository behind: undo the git init this call did.
      if (created) rmSync(gitDir, { recursive: true, force: true });
      return fail(
        `${created ? "Nothing was changed: " : ""}git couldn't make the first commit in ${path}: ${message(e)}. ` +
          "Check your git setup (name and email, commit signing) and add the folder again.",
      );
    }
    return this.addRepo(path);
  }

  async addRepo(dir: string): Promise<Result<Repo>> {
    try {
      const path = await mainWorktreeOf(resolve(dir));
      const existing = this.deps.store.get().repos.find((r) => r.path === path);
      if (existing) return ok(existing);
      const repo: Repo = { path, name: basename(path) };
      this.commit((s) => ({ ...s, repos: [...s.repos, repo] }));
      await this.sync();
      return ok(repo);
    } catch (e) {
      return fail(message(e));
    }
  }

  /** Forgets a repo and its sessions (SPEC §5). Nothing on disk changes; callers stop the panes first. */
  removeRepo(repoPath: string): Result<null> {
    if (!this.knownRepo(repoPath)) return fail("unknown repo");
    this.commit((s) => ({
      ...s,
      repos: s.repos.filter((r) => r.path !== repoPath),
      sessions: s.sessions.filter((x) => x.repoPath !== repoPath),
    }));
    return ok(null);
  }

  async branches(repoPath: string): Promise<Result<BranchInfo[]>> {
    if (!this.knownRepo(repoPath)) return fail("unknown repo");
    try {
      const out = await git(repoPath, ["for-each-ref", "--format=%(refname:short)", "--sort=-committerdate", "refs/heads"]);
      const at = new Map((await listWorktrees(repoPath)).filter((w) => w.branch).map((w) => [w.branch as string, w.path]));
      const names = out.split("\n").map((b) => b.trim()).filter(Boolean).slice(0, 500);
      const base = defaultStartBranch(names, await baseBranchFor(repoPath, repoPath));
      return ok(names.map((name) => ({ name, checkedOutAt: at.get(name) ?? null, ...(name === base ? { isDefault: true as const } : {}) })));
    } catch (e) {
      return fail(message(e));
    }
  }

  /** Where a new worktree for `branch` would go (shown in the dialog before creating). */
  worktreePathFor(repoPath: string, branch: string): string {
    return this.knownRepo(repoPath) && !branchNameError(branch) ? worktreePathFor(repoPath, branch) : "";
  }

  rename(id: string, raw: string): Result<null> {
    if (!this.get(id)) return fail("unknown session");
    const name = normalizeName(raw);
    if (name === undefined) return fail(`A name is 1–${MAX_NAME_LENGTH} characters, without control characters.`);
    this.commit((s) => ({ ...s, sessions: s.sessions.map((x) => (x.id === id ? { ...x, name } : x)) }));
    return ok(null);
  }

  async worktrees(repoPath: string) {
    if (!this.knownRepo(repoPath)) return fail<never>("unknown repo");
    try {
      return ok(await listWorktrees(repoPath));
    } catch (e) {
      return fail<never>(message(e));
    }
  }

  /** Creates (new branch) or adopts (existing worktree) a session and shows it. */
  async create(req: CreateSessionRequest): Promise<Result<Session>> {
    if (!this.knownRepo(req.repoPath)) return fail("unknown repo — add it first");
    if (req.agent !== SHELL_AGENT && !findAgent(this.state().agents, req.agent)) return fail("unknown agent — check the Agents settings");
    try {
      let worktreePath: string;
      if (req.kind === "new-branch" || req.kind === "existing-branch") {
        const bad = branchNameError(req.branch);
        if (bad) return fail(bad);
        const exists = await branchExists(req.repoPath, req.branch);
        if (req.kind === "new-branch" && exists) return fail(`A branch named ${req.branch} already exists: pick it under "Existing branch".`);
        if (req.kind === "existing-branch") {
          if (!exists) return fail(`There's no branch named ${req.branch}.`);
          const at = (await listWorktrees(req.repoPath)).find((w) => w.branch === req.branch);
          if (at) return fail(`${req.branch} is already checked out in ${at.path} — open that session instead.`);
        }
        worktreePath = worktreePathFor(req.repoPath, req.branch);
        if (existsSync(worktreePath)) return fail(`${worktreePath} already exists`);
        let start: string | undefined;
        if (req.kind === "new-branch" && req.startPoint) {
          if (!(await branchExists(req.repoPath, req.startPoint))) return fail(`There's no branch named ${req.startPoint} to start from.`);
          try {
            start = await prepareStart(req.repoPath, req.startPoint, req.update === true);
          } catch (e) {
            return fail(`Couldn't update ${req.startPoint} from the remote (${message(e)}). Uncheck "Update first" to start from the local copy.`);
          }
        }
        await addWorktree(req.repoPath, worktreePath, req.branch, start);
      } else {
        worktreePath = req.worktreePath;
        const listed = (await listWorktrees(req.repoPath)).some((w) => w.path === worktreePath && !w.bare);
        if (!listed) return fail("that worktree doesn't belong to this repo");
      }
      await this.sync();
      // The repo may have been removed from AgentMob while git was working.
      if (!this.knownRepo(req.repoPath)) return fail(`The repo was removed from AgentMob meanwhile. The worktree is at ${worktreePath}: add the repo again to see it.`);
      const id = sessionIdFor(worktreePath);
      if (!this.get(id)) return fail("worktree wasn't found after creating it");
      // At the open-session limit the new session is created hidden.
      const show = this.get(id)?.visible === true || this.canOpen();
      this.commit((s) => ({
        ...s,
        sessions: setVisibility(
          s.sessions.map((x) => (x.id === id ? { ...x, agent: req.agent } : x)),
          id,
          show,
          this.now(),
        ),
      }));
      const created = this.get(id);
      return created ? ok(created) : fail("session vanished");
    } catch (e) {
      return fail(message(e));
    }
  }

  setVisible(id: string, visible: boolean): Result<null> {
    const session = this.get(id);
    if (!session) return fail("unknown session");
    if (visible && !session.visible && !this.canOpen()) {
      return fail(`${MAX_OPEN_SESSIONS} sessions are open — hide one first (it keeps running).`);
    }
    this.commit((s) => ({ ...s, sessions: setVisibility(s.sessions, id, visible, this.now()) }));
    return ok(null);
  }

  /** Reorders an open session (drag onto a tile or a page tab, SPEC §3). */
  move(id: string, toIndex: number): Result<null> {
    const { order } = this.deps.store.get().layout;
    if (!order.includes(id)) return fail("session isn't open");
    const next = moveInOrder(order, id, toIndex);
    if (next.every((x, i) => x === order[i])) return ok(null); // no write for a no-op
    this.commit((s) => ({ ...s, layout: { ...s.layout, order: moveInOrder(s.layout.order, id, toIndex) } }));
    return ok(null);
  }

  /** Replaces the agent list (Agents dialog). Sessions keep their agent id, even a removed one. */
  saveAgents(raw: unknown): Result<null> {
    const parsed = parseAgentList(raw, this.deps.home);
    if (!parsed.ok) return parsed;
    this.commit((s) => ({ ...s, agents: parsed.value }));
    return ok(null);
  }

  agent(id: string): AgentConfig | undefined {
    return findAgent(this.state().agents, id);
  }

  setPerPage(perPage: number): Result<null> {
    if (this.deps.store.get().layout.perPage === perPage) return ok(null);
    this.commit((s) => ({ ...s, layout: { ...s.layout, perPage } }));
    return ok(null);
  }

  private canOpen(): boolean {
    return this.deps.store.get().sessions.filter((s) => s.visible).length < MAX_OPEN_SESSIONS;
  }

  /** Preset: types the agent's command into the agent pane (creating it if needed). */
  async launch(id: string, agentId: string): Promise<Result<null>> {
    const session = this.get(id);
    if (!session) return fail("unknown session");
    const agent = findAgent(this.state().agents, agentId);
    if (!agent) return fail("unknown agent — check the Agents settings");
    try {
      const spec = paneSpec(session, "agent", this.deps.panes);
      await this.deps.tmux.ensureSession(spec);
      // Only type into a shell prompt — never into an agent or editor already running.
      const running = await this.deps.tmux.paneCommand(spec.sessionName);
      if (!isShellCommand(running)) return fail(`"${running}" is already running in the agent pane`);
      await this.deps.tmux.sendKeys(spec.sessionName, launchCommand(agent, this.deps.presetOverrides, this.deps.testMode === true));
      this.commit((s) => ({ ...s, sessions: s.sessions.map((x) => (x.id === id ? { ...x, agent: agent.id } : x)) }));
      return ok(null);
    } catch (e) {
      return fail(message(e));
    }
  }

  /** Merges `git worktree list` of every repo into the sessions (SPEC §5). */
  sync(): Promise<void> {
    this.syncing ??= this.doSync().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async doSync(): Promise<void> {
    const discovered: DiscoveredRepo[] = await Promise.all(
      this.deps.store.get().repos.map(async (repo) => ({
        repoPath: repo.path,
        worktrees: await listWorktrees(repo.path).catch(() => null),
      })),
    );
    // Re-read after the awaits: another change may have landed meanwhile (a repo
    // removed during the await must not get its sessions back).
    const known = new Set(this.deps.store.get().repos.map((r) => r.path));
    const stillKnown = discovered.filter((d) => known.has(d.repoPath));
    const { changed, sessions } = syncSessions(this.deps.store.get().sessions, stillKnown, existsSync);
    if (changed) this.commit((s) => ({ ...s, sessions }));
  }

  private knownRepo(path: string): boolean {
    return this.deps.store.get().repos.some((r) => r.path === path);
  }

  private commit(fn: Parameters<Store["update"]>[0]): void {
    const next = this.deps.store.update(fn);
    for (const l of this.listeners) l(next);
  }
}
