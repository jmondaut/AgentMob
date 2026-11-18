// Draggable split ratios inside a tile.
export const MIN_RATIO = 0.15;
export const MAX_RATIO = 0.85;

export function clampRatio(ratio: number, fallback: number): number {
  if (!Number.isFinite(ratio)) return fallback;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
}

/** Ratio of the first pane after dragging to `pos` inside a container [start, start+size]. */
export function ratioAt(pos: number, start: number, size: number, fallback: number): number {
  if (size <= 0) return fallback;
  return clampRatio((pos - start) / size, fallback);
}

/** Reads a stored ratio (localStorage string) safely. */
export function parseStoredRatio(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  return clampRatio(Number(raw), fallback);
}
