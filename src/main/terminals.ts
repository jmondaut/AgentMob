// Registry of live terminal clients (one node-pty running `tmux attach` per open
// pane). Closing a terminal kills only the tmux *client*; the tmux session — and
// the agent in it — keeps running.
import type { IPty } from "node-pty";
import type { WebContents } from "electron";
import type { PaneId, Session } from "@shared/types";
import { IPC } from "@shared/ipc";
import { MAX_PER_PAGE } from "@shared/layout";
import { MAX_EXTRA_TERMINALS } from "@shared/types";
import { extraNumber } from "./core/sessions";
import { historyReplay } from "./core/tmux";
import { paneSpec, type PaneOptions } from "./panes";
import type { TmuxHost } from "./tmuxHost";

interface Live {
  readonly pty: IPty;
  readonly owner: WebContents;
  /** owner + session + pane: one live client per pane per window. */
  readonly key: string;
  buffer: string;
  timer: NodeJS.Timeout | null;
}

const FLUSH_MS = 4;
const MAX_CHUNK = 256 * 1024;
/** Hard cap on live tmux clients (4 tiles × 2 panes + headroom). */
export const MAX_LIVE_TERMINALS = MAX_PER_PAGE * (3 + MAX_EXTRA_TERMINALS) + 8; // every tile of a full page: agent, shell, Files vim and all its extras, plus re-attach slack
/** Largest single write (a big paste); bigger writes are dropped. */
export const MAX_WRITE = 256 * 1024;

export class Terminals {
  private next = 1;
  private readonly live = new Map<string, Live>();

  constructor(
    private readonly tmux: TmuxHost,
    private readonly panes: PaneOptions,
  ) {}

  async open(owner: WebContents, session: Session, pane: PaneId, cols: number, rows: number): Promise<string> {
    const spec = paneSpec(session, pane, this.panes);
    const name = spec.sessionName;
    // An extra terminal is created by Extras.add, and the Files tab's vim by FileBrowser.open,
    // never by attaching: a stale pane must not bring back one that was killed or ended
    // (for "files", attaching would start a shell where vim was).
    if ((extraNumber(pane) !== null || pane === "files") && !(await this.tmux.hasSession(name))) throw new Error("no such terminal");
    const key = `${owner.id}:${session.id}:${pane}`;
    // A second attach to the same pane from the same window replaces the first.
    for (const [id, t] of this.live) if (t.key === key) this.kill(id, t);
    if (this.live.size >= MAX_LIVE_TERMINALS) throw new Error(`too many open terminals (max ${MAX_LIVE_TERMINALS})`);
    const termId = `t${this.next++}`;

    // Reattaching: replay history above the screen first; tmux redraws the screen.
    let replay = "";
    if (await this.tmux.hasSession(name)) replay = historyReplay(await this.tmux.captureHistory(name), rows);
    // The window may have closed while we awaited: don't spawn an orphan client.
    if (owner.isDestroyed()) throw new Error("window closed");
    if (replay) owner.send(IPC.termData, termId, replay);

    const p = this.tmux.attach(spec, cols, rows);
    const entry: Live = { pty: p, owner, key, buffer: "", timer: null };
    this.live.set(termId, entry);

    p.onData((data) => {
      entry.buffer += data;
      if (entry.buffer.length >= MAX_CHUNK) this.flush(termId);
      else entry.timer ??= setTimeout(() => this.flush(termId), FLUSH_MS);
    });
    p.onExit(({ exitCode }) => {
      this.flush(termId);
      this.live.delete(termId);
      if (!owner.isDestroyed()) owner.send(IPC.termExit, termId, exitCode);
    });
    return termId;
  }

  write(owner: WebContents, termId: string, data: string): void {
    const t = this.owned(owner, termId);
    if (t && data.length <= MAX_WRITE) t.pty.write(data);
  }

  resize(owner: WebContents, termId: string, cols: number, rows: number): void {
    this.owned(owner, termId)?.pty.resize(cols, rows);
  }

  close(owner: WebContents, termId: string): void {
    const t = this.owned(owner, termId);
    if (t) this.kill(termId, t);
  }

  /** Detach every client (app quit / window closed). tmux sessions survive. */
  closeAll(owner?: WebContents): void {
    for (const [id, t] of this.live) {
      if (!owner || t.owner === owner) this.kill(id, t);
    }
  }

  private kill(termId: string, t: Live): void {
    this.live.delete(termId);
    if (t.timer) clearTimeout(t.timer);
    t.pty.kill();
  }

  private owned(owner: WebContents, termId: string): Live | undefined {
    const t = this.live.get(termId);
    return t && t.owner === owner ? t : undefined;
  }

  private flush(termId: string): void {
    const t = this.live.get(termId);
    if (!t) return;
    if (t.timer) clearTimeout(t.timer);
    t.timer = null;
    if (!t.buffer) return;
    const data = t.buffer;
    t.buffer = "";
    if (!t.owner.isDestroyed()) t.owner.send(IPC.termData, termId, data);
  }
}
