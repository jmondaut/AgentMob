// End / remove a session (SPEC §5). Lose nothing unless the user ticked it: checks
// are re-run right before acting, git's own safety stays on (no `worktree remove
// --force`, no `branch -D`), and a failing step stops everything after it.
import { chmodSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import type { RemovalCheck, RemoveOutcome, RemoveRequest, Result, Session } from "@shared/types";
import { capList, historyFileName, historyText, parseStatusZ, planRemoval, type RemovalStep } from "./core/removal";
import { extraPane, tmuxSessionName } from "./core/sessions";
import { writeFileAtomic } from "./fsutil";
import { baseBranchFor, git, listWorktrees } from "./git";
import type { PreviewManager } from "./previewManager";
import type { Sessions } from "./sessions";
import type { Extras } from "./extras";
import type { TmuxHost } from "./tmuxHost";

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const count = (out: string): number | null => {
  const n = Number.parseInt(out.trim(), 10);
  return Number.isFinite(n) ? n : null;
};

export class Removal {
  private busy = new Set<string>();

  constructor(
    private readonly sessions: Sessions,
    private readonly tmux: TmuxHost,
    private readonly extras: Extras,
    private readonly previews: PreviewManager,
    private readonly userDataDir: string,
  ) {}

  async check(id: string): Promise<Result<RemovalCheck>> {
    const s = this.sessions.get(id);
    if (!s) return fail("unknown session");
    try {
      return ok(await this.inspect(s));
    } catch (e) {
      return fail(message(e));
    }
  }

  /** End = stop both panes' tmux sessions and hide the tile. Files untouched. */
  end(id: string, saveHistory: boolean): Promise<Result<RemoveOutcome>> {
    const s = this.sessions.get(id);
    if (!s) return Promise.resolve(fail("unknown session"));
    return this.exclusive(id, () => this.run(s, saveHistory ? ["save-history", "end"] : ["end"]));
  }

  remove(req: RemoveRequest): Promise<Result<RemoveOutcome>> {
    return this.exclusive(req.sessionId, async () => {
      // Read inside the lock: a sync may have changed the session meanwhile.
      const s = this.sessions.get(req.sessionId);
      if (!s) return fail("unknown session");
      // Re-check now: the worktree may have changed since the dialog opened.
      const check = await this.inspect(s);
      const plan = planRemoval(check, req);
      if (!plan.ok) return plan;
      return this.run(s, plan.value, check);
    });
  }

  /** How many sessions a repo has, and how many have a pane running (for the dialog). */
  async repoSummary(repoPath: string): Promise<{ sessions: number; running: number }> {
    const own = this.sessions.state().sessions.filter((s) => s.repoPath === repoPath);
    const running = await Promise.all(own.map((s) => this.isRunning(s)));
    return { sessions: own.length, running: running.filter(Boolean).length };
  }

  /**
   * Removes a repo from AgentMob (SPEC §5): stops each of its sessions (saving the
   * terminal history of running ones if asked), then forgets the repo. Files, worktrees
   * and branches are never touched. Stops at the first session that fails to stop.
   */
  async removeRepo(repoPath: string, saveHistory: boolean): Promise<Result<RemoveOutcome>> {
    if (!this.sessions.state().repos.some((r) => r.path === repoPath)) return fail("unknown repo");
    const done: string[] = [];
    const historyFiles: string[] = [];
    for (const s of this.sessions.state().sessions.filter((x) => x.repoPath === repoPath)) {
      const steps: RemovalStep[] = saveHistory && (await this.isRunning(s)) ? ["save-history", "end"] : ["end"];
      const res = await this.exclusive(s.id, () => this.run(s, steps));
      if (!res.ok) return ok({ done, problem: `Stopping ${s.branch} failed: ${res.error}. The repo was kept.`, historyFile: historyFiles[0] ?? null });
      if (res.value.historyFile) historyFiles.push(res.value.historyFile);
      if (res.value.problem) return ok({ done, problem: `${s.branch}: ${res.value.problem} The repo was kept.`, historyFile: historyFiles[0] ?? null });
      if (res.value.historyFile) done.push(`Saved the terminal history of ${s.branch} to ${res.value.historyFile}`);
    }
    const forgot = this.sessions.removeRepo(repoPath);
    if (!forgot.ok) return forgot;
    done.unshift(`Removed ${basename(repoPath)} from AgentMob. Nothing was deleted on disk.`);
    return ok({ done, problem: null, historyFile: historyFiles[0] ?? null });
  }

  private async isRunning(s: Session): Promise<boolean> {
    const names = [tmuxSessionName(s.id, "agent"), tmuxSessionName(s.id, "shell")];
    if ((await this.extras.list(s.id)).length > 0) return true;
    return (await Promise.all(names.map((n) => this.tmux.hasSession(n)))).some(Boolean);
  }

  private async exclusive(id: string, fn: () => Promise<Result<RemoveOutcome>>): Promise<Result<RemoveOutcome>> {
    if (this.busy.has(id)) return fail("already in progress");
    this.busy.add(id);
    try {
      return await fn();
    } catch (e) {
      return fail(message(e));
    } finally {
      this.busy.delete(id);
    }
  }

  private async run(s: Session, steps: readonly RemovalStep[], check?: RemovalCheck): Promise<Result<RemoveOutcome>> {
    const done: string[] = [];
    let historyFile: string | null = null;
    const repo = s.repoPath;
    for (const step of steps) {
      try {
        switch (step) {
          case "save-history":
            historyFile = await this.saveHistory(s);
            done.push(`Saved the terminal history to ${historyFile}`);
            break;
          case "stash": {
            await git(s.worktreePath, ["stash", "push", "--include-untracked", "-m", `agentmob: ${s.branch} before removing its worktree`]);
            // Stash skips nested repositories and submodules: make sure nothing is left.
            const left = parseStatusZ(await git(s.worktreePath, ["status", "--porcelain=v1", "-z", "-unormal"]));
            done.push(`Stashed the uncommitted changes ("git stash list" in ${basename(repo)})`);
            const rest = [...left.changed, ...left.untracked];
            if (rest.length > 0) throw new Error(`these weren't stashed (nested repository or submodule?): ${rest.slice(0, 5).join(", ")}`);
            break;
          }
          case "end": {
            // Panes first; the tile hides only once they're really gone.
            const names = [tmuxSessionName(s.id, "agent"), tmuxSessionName(s.id, "shell")];
            const wasRunning = (await Promise.all(names.map((n) => this.tmux.hasSession(n)))).some(Boolean);
            for (const n of names) await this.tmux.killSession(n);
            const extraCount = await this.extras.killAll(s.id);
            // The Files tab's vim (only while a file is open there).
            await this.tmux.killSession(tmuxSessionName(s.id, "files"));
            this.sessions.setVisible(s.id, false);
            this.previews.close(s.id);
            done.push(
              wasRunning || extraCount > 0
                ? `Stopped the agent and shell panes${extraCount > 0 ? ` and ${extraCount} extra terminal${extraCount === 1 ? "" : "s"}` : ""}`
                : "Nothing was running: the agent and shell were already stopped",
            );
            break;
          }
          case "remove-worktree":
            await git(repo, ["worktree", "remove", "--", s.worktreePath], 60_000);
            done.push(`Removed the worktree ${s.worktreePath}`);
            break;
          case "delete-branch": {
            const branch = check?.branch;
            if (!branch) break;
            try {
              await git(repo, ["branch", "-d", "--", branch]);
              done.push(`Deleted the branch ${branch}`);
            } catch (e) {
              // Unmerged: git keeps it. Not a failure of the removal as a whole.
              done.push(`Kept the branch ${branch}: ${message(e).split("\n")[0]}`);
            }
            break;
          }
          case "clear-preview":
            await this.previews.clearStorage(s.id);
            done.push("Cleared the preview's cookies and storage");
            break;
        }
      } catch (e) {
        await this.sessions.sync();
        return ok({ done, problem: `${stepLabel(step)} failed: ${message(e)}. Everything after it was left as it was.`, historyFile });
      }
    }
    await this.sessions.sync();
    return ok({ done, problem: null, historyFile });
  }

  private async saveHistory(s: Session): Promise<string> {
    const panes = await Promise.all(
      [...(["agent", "shell"] as const), ...(await this.extras.list(s.id)).map(extraPane)].map(async (p) => ({
        name: p,
        text: await this.tmux.captureAll(tmuxSessionName(s.id, p)),
      })),
    );
    const dir = join(this.userDataDir, "scrollback");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700); // terminal history can hold secrets
    const name = historyFileName(basename(s.repoPath), s.branch, new Date());
    let file = join(dir, name);
    for (let n = 2; existsSync(file); n++) file = join(dir, name.replace(/\.txt$/, `-${n}.txt`));
    writeFileAtomic(file, historyText(s.branch, panes), 0o600);
    return file;
  }

  private async inspect(s: Session): Promise<RemovalCheck> {
    const wt = s.worktreePath;
    const worktrees = await listWorktrees(s.repoPath);
    const real = (p: string) => {
      try {
        return realpathSync(p);
      } catch {
        return p;
      }
    };
    const me = worktrees.find((w) => real(w.path) === real(wt));
    const isMain = (worktrees[0] && real(worktrees[0].path) === real(wt)) || real(wt) === real(s.repoPath);
    const status = parseStatusZ(await git(wt, ["status", "--porcelain=v1", "-z", "-unormal", "--ignored=traditional"]));
    const changed = capList(status.changed);
    const untracked = capList(status.untracked);
    const ignored = capList(status.ignored);
    const branch = me?.branch ?? null;
    const base = await baseBranchFor(wt, s.repoPath);
    const notOnBase = base ? count(await git(wt, ["rev-list", "--count", `${base}..HEAD`]).catch(() => "")) : null;
    const upstream = branch ? (await git(wt, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).catch(() => "")).trim() || null : null;
    const notPushed = upstream ? count(await git(wt, ["rev-list", "--count", "@{u}..HEAD"]).catch(() => "")) : null;
    return {
      sessionId: s.id,
      worktreePath: wt,
      branch,
      isMain,
      locked: me?.locked ?? false,
      listed: me !== undefined,
      changed: changed.items,
      changedCount: changed.count,
      untracked: untracked.items,
      untrackedCount: untracked.count,
      ignored: ignored.items,
      ignoredCount: ignored.count,
      base,
      notOnBase,
      upstream,
      notPushed,
    };
  }
}

function stepLabel(step: RemovalStep): string {
  const labels: Record<RemovalStep, string> = {
    "save-history": "Saving the terminal history",
    stash: "Stashing the changes",
    end: "Stopping the panes",
    "remove-worktree": "Removing the worktree",
    "delete-branch": "Deleting the branch",
    "clear-preview": "Clearing the preview storage",
  };
  return labels[step];
}
