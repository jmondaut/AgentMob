// Diff tab (SPEC §6): `git diff` of a worktree against its base branch, live.
// The renderer can only read files that are in the current diff's file list.
import { watch, type FSWatcher } from "node:fs";
import { constants } from "node:fs";
import { lstat, open, readlink, realpath } from "node:fs/promises";
import { execFile } from "node:child_process";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { DiffSummary, FileDiff, Result, Session } from "@shared/types";
import { chooseBase, isRelevantChange, looksBinary, mergeFileLists, parseNameStatusZ, parseUntrackedZ } from "./core/diff";
import { git, GIT_BIN, listWorktrees } from "./git";
import { gitEnv } from "./core/tmux";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const DEBOUNCE_MS = 60;
/** Bigger diffs are cut (the list says so) — keeps IPC and the UI responsive. */
export const MAX_DIFF_FILES = 5000;

/** `git show` as raw bytes (binary-safe), capped. */
function gitShowBuffer(cwd: string, spec: string): Promise<Buffer> {
  return new Promise((res, rej) => {
    execFile(GIT_BIN, ["show", spec], { cwd, encoding: "buffer", maxBuffer: MAX_FILE_BYTES + 1024, env: gitEnv(process.env), timeout: 15_000 }, (err, stdout) =>
      err ? rej(err) : res(stdout),
    );
  });
}

interface Watch {
  readonly watchers: FSWatcher[];
  readonly owners: Set<number>;
  timer: NodeJS.Timeout | null;
  running: Promise<void> | null;
  dirty: boolean;
  last: DiffSummary | null;
  mergeBase: string;
}

const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export class DiffService {
  private readonly watches = new Map<string, Watch>();
  private readonly starting = new Map<string, Promise<Result<null>>>();

  constructor(
    private readonly sessions: { get(id: string): Session | undefined },
    private readonly push: (sessionId: string, summary: DiffSummary) => void,
  ) {}

  async watch(ownerId: number, session: Session): Promise<Result<DiffSummary>> {
    // One set of watchers per session, even when two watch() calls overlap
    // (React StrictMode, fast tab toggles): the pending setup is shared.
    let pending = this.starting.get(session.id);
    if (!this.watches.has(session.id) && !pending) {
      pending = this.startWatching(session).finally(() => this.starting.delete(session.id));
      this.starting.set(session.id, pending);
    }
    if (pending) {
      const started = await pending;
      if (!started.ok) return started;
    }
    const w = this.watches.get(session.id);
    if (!w) return fail("watch stopped");
    w.owners.add(ownerId);
    try {
      const summary = await this.compute(session, w);
      return { ok: true, value: summary };
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  }

  private async startWatching(session: Session): Promise<Result<null>> {
    const watchers: FSWatcher[] = [];
    const onChange = () => this.schedule(session.id);
    try {
      // Working files (recursive), minus .git and node_modules churn…
      watchers.push(
        watch(session.worktreePath, { recursive: true }, (_event, file) => {
          if (isRelevantChange(file === null ? null : String(file))) onChange();
        }),
      );
      // …and the worktree's own git dir, non-recursively: a commit or `git rm`
      // changes HEAD / index / logs there, which for a linked worktree lives
      // outside the worktree folder. Non-recursive keeps object-store churn out.
      const gitDir = (await git(session.worktreePath, ["rev-parse", "--absolute-git-dir"])).trim();
      for (const dir of [gitDir, join(gitDir, "logs")]) {
        try {
          watchers.push(watch(dir, { recursive: false }, onChange));
        } catch {
          // no logs dir (reflog off): HEAD/index changes still arrive via gitDir
        }
      }
    } catch (e) {
      for (const x of watchers) x.close();
      return fail(e instanceof Error ? e.message : String(e));
    }
    for (const x of watchers) x.on("error", onChange);
    this.watches.set(session.id, { watchers, owners: new Set(), timer: null, running: null, dirty: false, last: null, mergeBase: "HEAD" });
    return { ok: true, value: null };
  }

  unwatch(ownerId: number, sessionId: string): void {
    const w = this.watches.get(sessionId);
    if (!w) return;
    w.owners.delete(ownerId);
    if (w.owners.size === 0) this.stop(sessionId, w);
  }

  unwatchAll(ownerId?: number): void {
    for (const [id, w] of this.watches) {
      if (ownerId !== undefined) w.owners.delete(ownerId);
      if (ownerId === undefined || w.owners.size === 0) this.stop(id, w);
    }
  }

  /** Original (at the merge base) and current text of one file in the diff. */
  async file(session: Session, path: string): Promise<Result<FileDiff>> {
    const w = this.watches.get(session.id);
    const summary = w?.last ?? (w ? await this.compute(session, w) : null);
    const entry = summary?.files.find((f) => f.path === path);
    if (!w || !entry) return fail("that file isn't part of this session's diff");

    const root = resolve(session.worktreePath);
    const abs = resolve(root, path);
    if (!abs.startsWith(root + sep) || relative(root, abs) !== path) return fail("path escapes the worktree");
    const skipped = (why: "binary" | "too-large"): Result<FileDiff> => ({ ok: true, value: { path, original: "", modified: "", skipped: why } });

    // Base side: size first, so a huge blob is never buffered.
    let original: Buffer = Buffer.alloc(0);
    if (entry.status !== "added" && entry.status !== "untracked") {
      const size = Number((await git(root, ["cat-file", "-s", `${w.mergeBase}:${path}`]).catch(() => "0")).trim());
      if (size > MAX_FILE_BYTES) return skipped("too-large");
      original = await gitShowBuffer(root, `${w.mergeBase}:${path}`).catch(() => Buffer.alloc(0));
    }

    // Working side: never follow symlinks (an untracked link to ~/.ssh/… must not be
    // read). A symlink shows as its target text, like git stores it.
    let modified: Buffer = Buffer.alloc(0);
    if (entry.status !== "deleted") {
      const real = await realpath(dirname(abs)).catch(() => null);
      const realRoot = await realpath(root).catch(() => root);
      if (!real || (real !== realRoot && !real.startsWith(realRoot + sep))) return fail("path escapes the worktree");
      const link = await lstat(abs).catch(() => null);
      if (link?.isSymbolicLink()) {
        modified = Buffer.from(`symlink → ${await readlink(abs).catch(() => "?")}`);
      } else if (link?.isFile()) {
        const fh = await open(abs, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null);
        if (fh) {
          try {
            const st = await fh.stat();
            if (st.size > MAX_FILE_BYTES) return skipped("too-large");
            modified = await fh.readFile();
          } finally {
            await fh.close();
          }
        }
      }
    }
    if (looksBinary(original) || looksBinary(modified)) return skipped("binary");
    return { ok: true, value: { path, original: original.toString("utf8"), modified: modified.toString("utf8"), skipped: null } };
  }

  private schedule(sessionId: string): void {
    const w = this.watches.get(sessionId);
    if (!w) return;
    if (w.timer) clearTimeout(w.timer);
    w.timer = setTimeout(() => {
      w.timer = null;
      const session = this.sessions.get(sessionId);
      if (session) void this.refresh(session, w);
    }, DEBOUNCE_MS);
  }

  /** Recomputes; if a change lands mid-run, runs once more afterwards. */
  private async refresh(session: Session, w: Watch): Promise<void> {
    if (w.running) {
      w.dirty = true;
      return;
    }
    // Pushed even when the file list is unchanged: file *contents* may have changed.
    w.running = this.compute(session, w)
      .then((summary) => this.push(session.id, summary))
      .catch(() => undefined)
      .finally(() => {
        w.running = null;
        if (w.dirty) {
          w.dirty = false;
          void this.refresh(session, w);
        }
      });
    await w.running;
  }

  private async compute(session: Session, w: Watch): Promise<DiffSummary> {
    const root = session.worktreePath;
    const base = await this.baseFor(session);
    let mergeBase = "HEAD";
    if (base) {
      mergeBase = (await git(root, ["merge-base", base, "HEAD"]).catch(() => "HEAD")).trim() || "HEAD";
    }
    const [tracked, untracked] = await Promise.all([
      git(root, ["diff", "--name-status", "-z", "--no-renames", "--no-ext-diff", mergeBase, "--"]),
      git(root, ["ls-files", "--others", "--exclude-standard", "-z"]),
    ]);
    const all = mergeFileLists(parseNameStatusZ(tracked), parseUntrackedZ(untracked));
    const summary: DiffSummary = {
      base: base ?? "HEAD",
      files: all.slice(0, MAX_DIFF_FILES),
      truncated: all.length > MAX_DIFF_FILES,
    };
    w.mergeBase = mergeBase;
    w.last = summary;
    return summary;
  }

  private async baseFor(session: Session): Promise<string | null> {
    const root = session.worktreePath;
    const remoteHead = await git(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).then(
      (s) => s.trim() || null,
      () => null,
    );
    const branches = (await git(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).catch(() => ""))
      .split("\n")
      .map((b) => b.trim())
      .filter(Boolean);
    const main = (await listWorktrees(session.repoPath).catch(() => []))[0]?.branch ?? null;
    return chooseBase(remoteHead, branches, main);
  }

  private stop(sessionId: string, w: Watch): void {
    if (w.timer) clearTimeout(w.timer);
    for (const x of w.watchers) x.close();
    this.watches.delete(sessionId);
  }
}
