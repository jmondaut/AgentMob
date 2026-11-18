// History tab (SPEC §6): parsing `git log` / `git show` output. Read-only.
import type { CommitInfo } from "@shared/types";

/** Field and record separators of LOG_FORMAT (`-z` ends each record with NUL). */
const FS = "\x1f";

/** hash · short hash · author · author time (unix s) · parents · subject. */
export const LOG_FORMAT = ["%H", "%h", "%an", "%at", "%P", "%s"].join("%x1f");
/** hash · author · author time · parents · full message (last: it may hold anything but NUL). */
export const DETAIL_FORMAT = ["%H", "%an", "%at", "%P", "%B"].join("%x1f");

/** A full object id: SHA-1 (40 hex) or SHA-256 (64 hex). Never a ref name or an option. */
export function isCommitHash(x: unknown): x is string {
  return typeof x === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x);
}

/** Parses `git log -z --format=LOG_FORMAT`; `mine` = hashes on the branch since it left its base. */
export function parseLog(out: string, mine: ReadonlySet<string>): CommitInfo[] {
  const commits: CommitInfo[] = [];
  for (const record of out.split("\0")) {
    const f = record.replace(/^\n/, "").split(FS);
    if (f.length < 6) continue;
    const [hash = "", short = "", author = "", at = "", parents = "", ...subject] = f;
    if (!isCommitHash(hash)) continue;
    commits.push({
      hash,
      short,
      author,
      time: Number.parseInt(at, 10) || 0,
      parents: parents.split(" ").filter(Boolean).length,
      subject: subject.join(FS),
      mine: mine.has(hash),
    });
  }
  return commits;
}

/** Longest commit message sent to the renderer. */
export const MAX_MESSAGE = 64 * 1024;
const capMessage = (m: string) => (m.length > MAX_MESSAGE ? `${m.slice(0, MAX_MESSAGE)}\n… (message cut)` : m);

export interface ParsedDetail {
  readonly hash: string;
  readonly author: string;
  readonly time: number;
  readonly parents: readonly string[];
  readonly message: string;
}

/** Parses `git show -s --format=DETAIL_FORMAT <hash>`. */
export function parseDetail(out: string): ParsedDetail | null {
  const f = out.split(FS);
  if (f.length < 5) return null;
  const [hash = "", author = "", at = "", parents = "", ...message] = f;
  if (!isCommitHash(hash)) return null;
  return {
    hash,
    author,
    time: Number.parseInt(at, 10) || 0,
    parents: parents.split(" ").filter(isCommitHash),
    message: capMessage(message.join(FS).replace(/\s+$/, "")),
  };
}
