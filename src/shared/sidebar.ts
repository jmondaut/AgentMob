// Sidebar width (SPEC §3): draggable, remembered, double-click resets.
export const SIDEBAR_DEFAULT = 240;
export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 640;
/** The sidebar never takes more than this share of the window. */
export const SIDEBAR_MAX_SHARE = 0.6;

/** Width after a drag or a key press, kept within bounds and within the window. */
export function clampSidebarWidth(width: number, windowWidth: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT;
  const max = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.floor(windowWidth * SIDEBAR_MAX_SHARE)));
  return Math.round(Math.min(max, Math.max(SIDEBAR_MIN, width)));
}

/** Reads the stored width (localStorage string) safely. */
export function parseStoredSidebarWidth(raw: string | null): number {
  if (raw === null || raw.trim() === "") return SIDEBAR_DEFAULT;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, n))) : SIDEBAR_DEFAULT;
}
