// Keeps AppState.layout consistent with the sessions (SPEC §3 pages): the order
// lists exactly the visible sessions, each once. Applied on load and every update.
import { clampPerPage, MAX_OPEN_SESSIONS } from "@shared/layout";
import type { LayoutState, Session } from "@shared/types";

export function normalizeLayout(sessions: readonly Session[], layout: LayoutState): LayoutState {
  const visible = new Map(sessions.filter((s) => s.visible).map((s) => [s.id, s]));
  const seen = new Set<string>();
  const order: string[] = [];
  for (const id of layout.order) {
    if (visible.has(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  // Newly shown sessions go to the end, in the order they were shown.
  const added = [...visible.values()]
    .filter((s) => !seen.has(s.id))
    .sort((a, b) => a.shownAt - b.shownAt || a.slot - b.slot)
    .map((s) => s.id);
  return { order: [...order, ...added], perPage: clampPerPage(layout.perPage) };
}

/**
 * A loaded state.json may list more open sessions than the app allows (hand-edited):
 * keep the first MAX_OPEN_SESSIONS in layout order open, hide the rest.
 */
export function capOpenSessions(sessions: readonly Session[], layout: LayoutState): { sessions: Session[]; layout: LayoutState } {
  const normalized = normalizeLayout(sessions, layout);
  const keep = new Set(normalized.order.slice(0, MAX_OPEN_SESSIONS));
  const capped = sessions.map((s) => (s.visible && !keep.has(s.id) ? { ...s, visible: false } : s));
  return { sessions: capped, layout: normalizeLayout(capped, normalized) };
}
