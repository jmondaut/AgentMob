// Grid shape for N visible tiles (SPEC §3: 2×2 for 4).
export const MAX_VISIBLE_TILES = 4;

export interface GridShape {
  readonly cols: number;
  readonly rows: number;
}

export function gridShape(visible: number): GridShape {
  const n = Math.max(0, Math.min(MAX_VISIBLE_TILES, Math.floor(visible)));
  if (n <= 1) return { cols: 1, rows: 1 };
  if (n === 2) return { cols: 2, rows: 1 };
  return { cols: 2, rows: 2 };
}
