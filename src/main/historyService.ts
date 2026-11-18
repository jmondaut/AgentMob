// History tab (SPEC §6): the session's commits, read-only. Every object read is a
// full hash the renderer got from us, and a file must be one the commit changed.
import type { CommitDetail, CommitLog, DiffFile, FileDiff, Result, Session } from "@shared/types";
import { diffTarget, looksBinary, parseNameStatusZ } from "./core/diff";
import { DETAIL_FORMAT, LOG_FORMAT, parseDetail, parseLog } from "./core/history";
import { baseBranchFor, git, gitShowBuffer, MAX_FILE_BYTES } from "./git";

/** Commits listed per session (newest first). */
export const MAX_COMMITS = 300;
const MAX_COMMIT_FILES = 5000;
const CACHE_SIZE = 50;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Cached {
  readonly parent: string | null;
  readonly detail: CommitDetail;
}

export class HistoryService {
  /** Recently opened commits, keyed `<sessionId> <hash>` (insertion order = age). */
  private readonly cache = new Map<string, Cached>();

  /** One `log` at a time per session: overlapping calls share it. */
  private readonly logs = new Map<string, Promise<Result<CommitLog>>>();

  log(session: Session): Promise<Result<CommitLog>> {
    let pending = this.logs.get(session.id);
    if (!pending) {
      pending = this.readLog(session).finally(() => this.logs.delete(session.id));
      this.logs.set(session.id, pending);
    }
    return pending;
  }

  private async readLog(session: Session): Promise<Result<CommitLog>> {
    const root = session.worktreePath;
    try {
      const branch = (await git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => "")).trim() || null;
      const base = await baseBranchFor(root, session.repoPath);
      const upstream = branch ? (await git(root, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]).catch(() => "")).trim() || null : null;
      const target = diffTarget(branch, base, upstream);
      const hasHead = await git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]).then(
        () => true,
        () => false,
      );
      if (!hasHead) return ok({ branch, base: null, scope: target.scope, commits: [], truncated: false });
      const out = await git(root, ["log", "-z", `--format=${LOG_FORMAT}`, `--max-count=${MAX_COMMITS + 1}`, "HEAD", "--"]);
      let mine = new Set<string>();
      if (target.from !== "HEAD") {
        const range = `${target.from.mergeBaseWith}..HEAD`;
        const own = await git(root, ["rev-list", `--max-count=${MAX_COMMITS + 1}`, "--end-of-options", range]).catch(() => "");
        mine = new Set(own.split("\n").map((l) => l.trim()).filter(Boolean));
      }
      const all = parseLog(out, mine);
      return ok({
        branch,
        base: target.from === "HEAD" ? null : target.label,
        scope: target.scope,
        commits: all.slice(0, MAX_COMMITS),
        truncated: all.length > MAX_COMMITS,
      });
    } catch (e) {
      return fail(message(e));
    }
  }

  async commit(session: Session, hash: string): Promise<Result<CommitDetail>> {
    try {
      return ok((await this.load(session, hash)).detail);
    } catch (e) {
      return fail(message(e));
    }
  }

  /** One file of a commit: at its first parent (empty for the root commit) vs at the commit. */
  async file(session: Session, hash: string, path: string): Promise<Result<FileDiff>> {
    let cached: Cached;
    try {
      cached = await this.load(session, hash);
    } catch (e) {
      return fail(message(e));
    }
    const entry = cached.detail.files.find((f) => f.path === path);
    if (!entry) return fail("that file isn't part of this commit");
    const root = session.worktreePath;
    const skipped = (why: "binary" | "too-large"): Result<FileDiff> => ok({ path, original: "", modified: "", skipped: why });
    const read = async (rev: string): Promise<Buffer | "too-large"> => {
      const size = Number((await git(root, ["cat-file", "-s", `${rev}:${path}`]).catch(() => "0")).trim());
      if (size > MAX_FILE_BYTES) return "too-large";
      return gitShowBuffer(root, `${rev}:${path}`).catch(() => Buffer.alloc(0));
    };
    const original = entry.status !== "added" && cached.parent ? await read(cached.parent) : Buffer.alloc(0);
    const modified = entry.status !== "deleted" ? await read(hash) : Buffer.alloc(0);
    if (original === "too-large" || modified === "too-large") return skipped("too-large");
    if (looksBinary(original) || looksBinary(modified)) return skipped("binary");
    return ok({ path, original: original.toString("utf8"), modified: modified.toString("utf8"), skipped: null });
  }

  private async load(session: Session, hash: string): Promise<Cached> {
    const key = `${session.id} ${hash}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const root = session.worktreePath;
    const type = (await git(root, ["cat-file", "-t", hash]).catch(() => "")).trim();
    if (type !== "commit") throw new Error("that commit isn't in this repository");
    const parsed = parseDetail(await git(root, ["show", "-s", `--format=${DETAIL_FORMAT}`, hash]));
    if (!parsed || parsed.hash !== hash) throw new Error("couldn't read that commit");
    const parent = parsed.parents[0] ?? null;
    const out = parent
      ? await git(root, ["diff", "--name-status", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", parent, hash, "--"])
      : await git(root, ["diff-tree", "-r", "--root", "--no-commit-id", "--name-status", "-z", "--no-renames", hash, "--"]);
    const files: DiffFile[] = parseNameStatusZ(out);
    const value: Cached = {
      parent,
      detail: {
        hash,
        author: parsed.author,
        time: parsed.time,
        message: parsed.message,
        parents: parsed.parents.length,
        files: files.slice(0, MAX_COMMIT_FILES),
        truncated: files.length > MAX_COMMIT_FILES,
      },
    };
    this.cache.set(key, value);
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value as string);
    return value;
  }
}
