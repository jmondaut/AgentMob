// Repos + sessions: the app's model, persisted in Store. All inputs here have
// already passed core/validate; this layer checks them against the filesystem/git.
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { AppState, CreateSessionRequest, Repo, Result, Session } from "@shared/types";
import { MAX_VISIBLE_TILES } from "@shared/layout";
import { portForSlot } from "./core/ports";
import { branchNameError, nextFreeSlot, sessionIdFor, worktreePathFor } from "./core/sessions";
import { worktreeLabel } from "./core/worktrees";
import { addWorktree, listWorktrees, mainWorktreeOf } from "./git";
import type { Store } from "./store";

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Sessions {
  private readonly listeners = new Set<(s: AppState) => void>();

  constructor(private readonly store: Store) {}

  state(): AppState {
    return this.store.get();
  }

  onChanged(cb: (s: AppState) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get(id: string): Session | undefined {
    return this.store.get().sessions.find((s) => s.id === id);
  }

  async addRepo(dir: string): Promise<Result<Repo>> {
    try {
      const path = await mainWorktreeOf(resolve(dir));
      const existing = this.store.get().repos.find((r) => r.path === path);
      if (existing) return ok(existing);
      const repo: Repo = { path, name: basename(path) };
      this.commit((s) => ({ ...s, repos: [...s.repos, repo] }));
      return ok(repo);
    } catch (e) {
      return fail(message(e));
    }
  }

  async worktrees(repoPath: string) {
    if (!this.knownRepo(repoPath)) return fail<never>("unknown repo");
    try {
      return ok(await listWorktrees(repoPath));
    } catch (e) {
      return fail<never>(message(e));
    }
  }

  async create(req: CreateSessionRequest): Promise<Result<Session>> {
    if (!this.knownRepo(req.repoPath)) return fail("unknown repo — add it first");
    try {
      let worktreePath: string;
      if (req.kind === "new-branch") {
        const bad = branchNameError(req.branch);
        if (bad) return fail(bad);
        worktreePath = worktreePathFor(req.repoPath, req.branch);
        if (existsSync(worktreePath)) return fail(`${worktreePath} already exists`);
        await addWorktree(req.repoPath, worktreePath, req.branch);
      } else {
        worktreePath = req.worktreePath;
      }

      const wt = (await listWorktrees(req.repoPath)).find((w) => w.path === worktreePath);
      if (!wt || wt.bare) return fail("that worktree doesn't belong to this repo");

      const id = sessionIdFor(wt.path);
      const current = this.store.get().sessions;
      const dup = current.find((s) => s.id === id);
      if (dup) return fail(`Session ${dup.slot + 1} already runs in that worktree`);

      const slot = nextFreeSlot(current.map((s) => s.slot));
      const session: Session = {
        id,
        repoPath: req.repoPath,
        worktreePath: wt.path,
        branch: worktreeLabel(wt),
        slot,
        port: portForSlot(slot),
        agent: req.agent,
        visible: current.filter((s) => s.visible).length < MAX_VISIBLE_TILES,
      };
      this.commit((s) => ({ ...s, sessions: [...s.sessions, session] }));
      return ok(session);
    } catch (e) {
      return fail(message(e));
    }
  }

  /** Refreshes branch labels from git (a branch may have been switched in the shell). */
  async refreshBranches(): Promise<void> {
    const { repos, sessions } = this.store.get();
    const labels = new Map<string, string>();
    for (const repo of repos) {
      try {
        for (const wt of await listWorktrees(repo.path)) labels.set(wt.path, worktreeLabel(wt));
      } catch {
        // repo moved or deleted: keep the last known labels
      }
    }
    if (sessions.every((s) => (labels.get(s.worktreePath) ?? s.branch) === s.branch)) return;
    this.commit((s) => ({
      ...s,
      sessions: s.sessions.map((x) => ({ ...x, branch: labels.get(x.worktreePath) ?? x.branch })),
    }));
  }

  private knownRepo(path: string): boolean {
    return this.store.get().repos.some((r) => r.path === path);
  }

  private commit(fn: Parameters<Store["update"]>[0]): void {
    const next = this.store.update(fn);
    for (const l of this.listeners) l(next);
  }
}
