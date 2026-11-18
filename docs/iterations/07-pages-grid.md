# Iteration 07 — Pages and adaptive grid

Asked by the user after iteration 6; run autonomously, decisions listed for review.

## Plan
- Goal (from ROADMAP): configurable tiles per page, progressive layout, pages past
  the setting, drag to reorder, focus mode that keeps everything alive.
- Files to create / change:
  - `src/shared/layout.ts` (pure): `rowSizes`, `gridPlacement`, `openSessions`,
    `pageCount`, `pageOfIndex`, `moveInOrder`, `clampPerPage`, caps.
  - `src/main/core/layoutState.ts` (pure): `normalizeLayout` (order ⇔ visible
    sessions, kept in one place), `showSession` (append; open cap), `moveSession`.
  - `src/shared/types.ts`: `AppState.layout = { order, perPage }`.
  - `src/main/store.ts`: stores + sanitises `layout`, normalises on every update.
  - `src/main/core/sync.ts`: `setVisibility` loses the LRU eviction.
  - IPC `sessions:move`, `layout:set-per-page`; preload `sessions.move`,
    `layout.setPerPage`.
  - Renderer: `App` renders every open session in one CSS grid (stable keys, so a
    tile moving between pages or rows never remounts), only the current page shown;
    `PageBar` in the status bar (tabs, waiting dots, drop targets, per-page select);
    tile header draggable; ⌘⇧[ / ⌘⇧] page keys; sidebar shows a page badge.
- Pure modules + unit tests: `shared/layout.test.ts`, `core/layoutState.test.ts`,
  `validate.test.ts` (layout sanitising).
- E2E (`e2e/pages.spec.ts`): grid rows for 1…5 tiles; 5th session → page 2; page 1
  tiles keep terminal text + preview page after a round trip; drag to page tab; drag
  onto a tile; per-page setting persists across restart; ⌘↵ and back.
- Risks: hidden xterm sizing (already handled for focus mode); native preview views
  sit above DOM drop targets (hide previews while dragging).

## Decisions (not in spec)
- Tiles per page: 1–9, default 4. Set from a select in the status bar.
- Row layout: `cols = ceil(√n)`, rows filled as evenly as possible, fuller rows
  first: 3 → 2+1, 5 → 3+2, 6 → 3+3, 7 → 3+2+2, 8 → 3+3+2.
- At most 16 sessions open at once (32 live terminals). Opening a 17th is refused
  with a message — nothing is hidden behind your back any more.
- Opening a session (eye, sidebar click, new session) appends it to the end and
  jumps to its page; hiding one closes the gap (later tiles move up).
- Dropping a tile on another tile puts it in that tile's place; on a page tab, at
  the end of that page (the page's last tile moves on if it was full); on "+", at
  the very end (a new page if the last one is full).
- Page keys: ⌘⇧] next, ⌘⇧[ previous (browser-tab keys; terminals never see ⌘).
- Clicking a sidebar row of a session on another page switches to that page.
- Changing pages leaves focus mode.

- Narrow tiles (3 in a row): the header wraps its buttons onto a second line so
  the title stays readable.
- Tiles are ordered by when they were opened (no longer by slot number).

## Friction
- Two screenshots showed garbled shell lines; they came from the tests typing
  before readline was up, not from the layout → `runInPane` now waits for the
  prompt (harness v7).
- Changing the DOM inside `dragstart` can cancel an HTML5 drag in Chromium; the
  re-render is deferred (CLAUDE.md line).

## Result
- Shipped:
  - "Tiles per page" (1–9, default 4) in the status bar, persisted in state.json.
  - Progressive layout: 1, 2, 2+1, 2×2, 3+2, 3+3, 3+2+2, 3+3+2, 3×3 — one CSS grid,
    so tiles never remount when they move.
  - Pages past the setting; page tabs, ⌘⇧[ / ⌘⇧], a waiting dot on other pages,
    page badges in the sidebar; opening a session jumps to its page.
  - Off-page tiles stay mounted: terminals attached and output flowing, previews
    loaded (hidden). Focus mode keeps everything alive; changing pages leaves it.
  - Drag a tile header onto a tile (takes its place) or a page tab / "+".
  - Up to 16 open sessions; no more silent hiding past 4.
  - Unit: 116 tests. e2e: 7 new (pages.spec), 46 in all.
  - Security review: 0 critical/high/medium; 3 lows fixed (no-op writes skipped,
    open cap applied on load, drops accepted only from drags the window started).
  - e2e-verifier: DONE; its weak spot (output while hidden) now has a check.
- Deferred (→ ROADMAP "Later"): none.
- Harness changes: v7 — `runInPane` types at the prompt; CLAUDE.md DnD line.
