// Grid pages (SPEC §3): open sessions in a user-chosen order, `perPage` tiles per
// page; a page's layout grows with its tile count. Pure — used by main and renderer.
import type { LayoutState, Session } from "./types";

export const MIN_PER_PAGE = 1;
export const MAX_PER_PAGE = 9;
export const DEFAULT_PER_PAGE = 4;
/** Open sessions across all pages (2 live terminals each). */
export const MAX_OPEN_SESSIONS = 16;

export const DEFAULT_LAYOUT: LayoutState = { order: [], perPage: DEFAULT_PER_PAGE };

export function clampPerPage(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_PER_PAGE;
  return Math.min(MAX_PER_PAGE, Math.max(MIN_PER_PAGE, Math.round(n)));
}

/**
 * Tiles per row for `n` tiles: `ceil(√n)` columns, rows as even as possible, fuller
 * rows first. 1 → [1], 2 → [2], 3 → [2,1], 4 → [2,2], 5 → [3,2], 7 → [3,2,2].
 */
export function rowSizes(n: number): number[] {
  const count = Math.max(0, Math.floor(n));
  if (count === 0) return [];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const base = Math.floor(count / rows);
  const extra = count % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface Cell {
  /** 1-based CSS grid row. */
  readonly row: number;
  /** 1-based CSS grid column start. */
  readonly column: number;
  readonly span: number;
}

export interface Placement {
  /** CSS grid columns: a common multiple of every row's size, so rows share width evenly. */
  readonly columns: number;
  readonly rows: number;
  readonly cells: readonly Cell[];
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Where each of `n` tiles sits in one CSS grid (one parent, so tiles never remount). */
export function gridPlacement(n: number): Placement {
  const sizes = rowSizes(n);
  if (sizes.length === 0) return { columns: 1, rows: 1, cells: [] };
  const columns = sizes.reduce((l, s) => (l * s) / gcd(l, s), 1);
  const cells: Cell[] = [];
  sizes.forEach((size, r) => {
    const span = columns / size;
    for (let i = 0; i < size; i++) cells.push({ row: r + 1, column: i * span + 1, span });
  });
  return { columns, rows: sizes.length, cells };
}

/** Open sessions in display order (ids in `order` that are visible). */
export function openSessions(sessions: readonly Session[], layout: LayoutState): Session[] {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return layout.order.flatMap((id) => {
    const s = byId.get(id);
    return s?.visible ? [s] : [];
  });
}

export function pageCount(open: number, perPage: number): number {
  return Math.max(1, Math.ceil(Math.max(0, open) / clampPerPage(perPage)));
}

export function pageOfIndex(index: number, perPage: number): number {
  return Math.max(0, Math.floor(index / clampPerPage(perPage)));
}

/** Moves `id` so it ends up at `toIndex` (clamped); other ids keep their order. */
export function moveInOrder(order: readonly string[], id: string, toIndex: number): string[] {
  const from = order.indexOf(id);
  if (from < 0) return [...order];
  const rest = order.filter((x) => x !== id);
  const at = Math.min(Math.max(0, Math.floor(Number.isFinite(toIndex) ? toIndex : rest.length)), rest.length);
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** Index a tile dropped on page `page`'s tab lands at: the end of that page. */
export function indexForPage(order: readonly string[], id: string, page: number, perPage: number): number {
  const others = order.filter((x) => x !== id).length;
  const per = clampPerPage(perPage);
  return Math.min(others, Math.max(0, (page + 1) * per - 1));
}
