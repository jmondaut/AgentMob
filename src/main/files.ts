// Files tab (SPEC §6): find a worktree file by name, open it in vim in the tab's own
// tmux session `agentmob-<id>-files`. The session exists only while vim runs: quitting
// vim ends it and the tab goes back to its search box. Only files git lists for the
// worktree (tracked, or new and not ignored) can be opened.
import type { FileList, Result, Session } from "@shared/types";
import { mkdirSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { editorCommand, isEditorCommand, isInside, isOfferablePath, parseLsFilesZ, SWAP_ENV, vimEditCommand } from "./core/files";
import { tmuxSessionName } from "./core/sessions";
import { git } from "./git";
import { paneSpec, type PaneOptions } from "./panes";
import type { TmuxHost } from "./tmuxHost";

const fail = <T>(error: string): Result<T> => ({ ok: false, error });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class FileBrowser {
  /** One open at a time: two quick Enters must not start two vims. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly tmux: TmuxHost,
    private readonly panes: PaneOptions,
    /** vim's swap files (they hold the text being edited: private). */
    private readonly swapDir: string,
  ) {}

  private async files(session: Session): Promise<{ files: string[]; truncated: boolean }> {
    const out = await git(session.worktreePath, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], 30_000);
    return parseLsFilesZ(out);
  }

  async list(session: Session): Promise<Result<FileList>> {
    try {
      const { files, truncated } = await this.files(session);
      const editorOpen = await this.tmux.hasSession(tmuxSessionName(session.id, "files"));
      return { ok: true, value: { files, truncated, editorOpen } };
    } catch (e) {
      return fail(message(e));
    }
  }

  open(session: Session, path: string): Promise<Result<null>> {
    const run = this.queue.then(() => this.openNow(session, path));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async openNow(session: Session, path: string): Promise<Result<null>> {
    if (!isOfferablePath(path)) return fail("bad path");
    try {
      if (!(await this.files(session)).files.includes(path)) return fail(`${path} isn't one of this worktree's files`);
      // What vim would really open: a symlink must stay inside the worktree, and only a
      // regular file (not a submodule folder, which vim would browse, nor a FIFO).
      const root = await realpath(session.worktreePath);
      const target = await realpath(join(root, path)).catch(() => null);
      if (!target) return fail(`${path} isn't on disk (deleted, or a broken link).`);
      if (!isInside(root, target)) return fail(`${path} points outside this worktree: open it from a shell if you mean to.`);
      if (!(await stat(target)).isFile()) return fail(`${path} isn't a regular file.`);
      const name = tmuxSessionName(session.id, "files");
      if (await this.tmux.hasSession(name)) {
        // vim already open: switch file there (unsaved changes ask first).
        const running = await this.tmux.paneCommand(name);
        if (!isEditorCommand(running)) return fail(`The Files tab is running ${running || "something else"}, not vim: finish it first.`);
        await this.tmux.vimCommand(name, vimEditCommand(path));
        return { ok: true, value: null };
      }
      mkdirSync(this.swapDir, { recursive: true, mode: 0o700 });
      const spec = paneSpec(session, "files", this.panes);
      await this.tmux.ensureSession({ ...spec, env: { ...spec.env, [SWAP_ENV]: this.swapDir }, command: editorCommand(path) });
      // No vim on this Mac: the session ends as soon as it starts.
      if (!(await this.tmux.hasSession(name))) return fail("Couldn't start vim: is it installed?");
      return { ok: true, value: null };
    } catch (e) {
      return fail(message(e));
    }
  }

  /** Quits the Files tab's vim (End / Remove). Unsaved edits are lost, like any pane's. */
  kill(sessionId: string): Promise<void> {
    return this.tmux.killSession(tmuxSessionName(sessionId, "files"));
  }
}
