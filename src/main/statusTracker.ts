// Per-session status: hook updates (Claude Code) + a heuristic over each agent
// pane's screen for other CLIs (SPEC §4). Emits the whole map when anything changes.
import { createHash } from "node:crypto";
import type { AgentConfig, AgentStatus, Session, StatusMap } from "@shared/types";
import { findAgent, SHELL_AGENT } from "@shared/agents";
import { classifyHeuristic, effectiveStatus, withLiveness } from "./core/status";
import { tmuxSessionName } from "./core/sessions";
import type { TmuxHost } from "./tmuxHost";

interface Seen {
  hash: string;
  lastChangeAt: number;
  screen: string;
}

export interface TrackerOptions {
  readonly pollMs: number;
  readonly quietMs: number;
  readonly now?: () => number;
}

export class StatusTracker {
  private readonly hook = new Map<string, AgentStatus>();
  private readonly seen = new Map<string, Seen>();
  private current: Record<string, AgentStatus> = {};
  private readonly listeners = new Set<(m: StatusMap) => void>();
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private readonly now: () => number;

  constructor(
    private readonly tmux: TmuxHost,
    private readonly sessions: () => readonly Session[],
    private readonly opts: TrackerOptions,
    /** Configured agents: Claude Code ones (any account) report through the hook. */
    private readonly agents: () => readonly AgentConfig[] = () => [],
  ) {
    this.now = opts.now ?? Date.now;
  }

  get(): StatusMap {
    return this.current;
  }

  onChanged(cb: (m: StatusMap) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** From the status server. Returns false for unknown sessions. */
  hookUpdate(sessionId: string, state: AgentStatus): boolean {
    if (!this.sessions().some((s) => s.id === sessionId)) return false;
    this.hook.set(sessionId, state);
    void this.poll();
    return true;
  }

  start(): void {
    this.timer ??= setInterval(() => void this.poll(), this.opts.pollMs);
    void this.poll();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const sessions = this.sessions();
      const running = await this.tmux.listSessions();
      const now = this.now();
      const next: Record<string, AgentStatus> = {};
      for (const s of sessions) {
        const name = tmuxSessionName(s.id, "agent");
        let heuristic: AgentStatus = "unknown";
        if (s.agent !== SHELL_AGENT && running.has(name)) {
          const screen = await this.tmux.captureScreen(name);
          const hash = createHash("sha1").update(screen).digest("hex");
          const prev = this.seen.get(s.id);
          // First sight counts as "quiet since now - quietMs": don't flash busy on start.
          const seen = !prev
            ? { hash, lastChangeAt: now - this.opts.quietMs, screen }
            : prev.hash !== hash
              ? { hash, lastChangeAt: now, screen }
              : { ...prev, screen };
          this.seen.set(s.id, seen);
          heuristic = classifyHeuristic({ lastChangeAt: seen.lastChangeAt, now, quietMs: this.opts.quietMs, screen });
        }
        const agentUp = running.has(name);
        const shellUp = running.has(tmuxSessionName(s.id, "shell"));
        // A stopped session forgets its last hook state: it's stale once the panes are gone.
        if (!agentUp && !shellUp) this.hook.delete(s.id);
        const kind = s.agent === SHELL_AGENT ? "shell" : (findAgent(this.agents(), s.agent)?.kind ?? "other");
        next[s.id] = withLiveness(effectiveStatus(kind, this.hook.get(s.id) ?? null, heuristic), agentUp, shellUp);
      }
      const ids = new Set(sessions.map((s) => s.id));
      for (const id of this.seen.keys()) if (!ids.has(id)) this.seen.delete(id);
      for (const id of this.hook.keys()) if (!ids.has(id)) this.hook.delete(id);
      if (!sameMap(next, this.current)) {
        this.current = next;
        for (const l of this.listeners) l(next);
      }
    } finally {
      this.polling = false;
    }
  }
}

function sameMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}
