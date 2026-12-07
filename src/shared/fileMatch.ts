// Files tab: which of a worktree's files match what the user typed, best first.
// Not a fuzzy-finder library: a few plain rules people can predict.

export interface FileMatch {
  readonly path: string;
  /** Indexes into `path` of the matched characters (for highlighting), ascending. */
  readonly hits: readonly number[];
}

/** Rank of one word against one path; lower is better. */
const NAME_PREFIX = 0;
const NAME_CONTAINS = 1;
const PATH_CONTAINS = 2;
const IN_ORDER = 3;

interface WordMatch {
  readonly rank: number;
  readonly hits: number[];
}

const range = (from: number, length: number): number[] => Array.from({ length }, (_, i) => from + i);

function matchWord(lower: string, nameStart: number, word: string): WordMatch | null {
  // A word with a slash is about folders: match it against the whole path only.
  if (!word.includes("/")) {
    const name = lower.slice(nameStart);
    if (name.startsWith(word)) return { rank: NAME_PREFIX, hits: range(nameStart, word.length) };
    const inName = name.indexOf(word);
    if (inName >= 0) return { rank: NAME_CONTAINS, hits: range(nameStart + inName, word.length) };
  }
  const inPath = lower.indexOf(word);
  if (inPath >= 0) return { rank: PATH_CONTAINS, hits: range(inPath, word.length) };
  // Letters in order, anywhere (`pvpn` → PreviewPane): last resort, and only for
  // 3+ letters — two letters in order are in almost every path.
  if (word.length < 3) return null;
  const hits: number[] = [];
  let from = 0;
  for (const ch of word) {
    const at = lower.indexOf(ch, from);
    if (at < 0) return null;
    hits.push(at);
    from = at + 1;
  }
  return { rank: IN_ORDER, hits };
}

/**
 * Files whose path matches every space-separated word of `query` (case-insensitive),
 * best first: file name starts with the word, then contains it, then the path
 * contains it, then its letters appear in order. Ties: shorter file name, then
 * shorter path, then A→Z.
 */
export function matchFiles(files: readonly string[], query: string, limit = 50): FileMatch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { path: string; score: number; name: number; hits: number[] }[] = [];
  for (const path of files) {
    const lower = path.toLowerCase();
    const nameStart = lower.lastIndexOf("/") + 1;
    let score = 0;
    const hits = new Set<number>();
    let all = true;
    for (const word of words) {
      const m = matchWord(lower, nameStart, word);
      if (!m) {
        all = false;
        break;
      }
      score += m.rank;
      for (const h of m.hits) hits.add(h);
    }
    if (all) scored.push({ path, score, name: path.length - nameStart, hits: [...hits].sort((a, b) => a - b) });
  }
  scored.sort((a, b) => a.score - b.score || a.name - b.name || a.path.length - b.path.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return scored.slice(0, limit).map(({ path, hits }) => ({ path, hits }));
}
