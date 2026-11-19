// Extra terminals (SPEC §3): more shells in a session's worktree, each its own tmux
// session `agentmob-<id>-term-<n>`. Which ones exist is read from tmux itself, so they
// survive a restart and need no extra state to keep in sync.
import { MAX_EXTRA_TERMINALS, type Result, type Session } from "@shared/types";
import { extraNumbers, extraPane, nextExtraNumber, tmuxSessionName } from "./core/sessions";
import { paneSpec, type PaneOptions } from "./panes";
import type { TmuxHost } from "./tmuxHost";

const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export class Extras {
  constructor(
    private readonly tmux: TmuxHost,
    private readonly panes: PaneOptions,
  ) {}

  async list(sessionId: string): Promise<number[]> {
    return extraNumbers(await this.tmux.listSessions(), sessionId);
  }

  /** One add at a time: two quick clicks must not pick the same free number. */
  private queue: Promise<unknown> = Promise.resolve();

  /** Starts the lowest free extra terminal and resolves to its number. */
  add(session: Session): Promise<Result<number>> {
    return this.serial(() => this.addNow(session));
  }

  /** Adds, kills and killAll share one queue, so End can't miss a terminal being added. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async addNow(session: Session): Promise<Result<number>> {
    const n = nextExtraNumber(await this.list(session.id));
    if (n === null) return fail(`a session can have at most ${MAX_EXTRA_TERMINALS} extra terminals`);
    try {
      await this.tmux.ensureSession(paneSpec(session, extraPane(n), this.panes));
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    return { ok: true, value: n };
  }

  kill(sessionId: string, n: number): Promise<void> {
    return this.serial(() => this.killNow(sessionId, n));
  }

  private killNow(sessionId: string, n: number): Promise<void> {
    return this.tmux.killSession(tmuxSessionName(sessionId, extraPane(n)));
  }

  /** Kills every extra terminal of the session (End / Remove). Resolves to how many ran. */
  killAll(sessionId: string): Promise<number> {
    return this.serial(async () => {
      const live = await this.list(sessionId);
      for (const n of live) await this.killNow(sessionId, n);
      return live.length;
    });
  }
}
