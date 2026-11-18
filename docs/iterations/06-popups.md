# Iteration 06 — Pop-ups

Run autonomously; decisions listed for review.

## Plan
- Goal (from ROADMAP): `setWindowOpenHandler` + `createWindow` → pop-up as second
  panel under the main page, same partition, `window.opener` kept; max one, new
  replaces old; auto-collapse on `window.close()`.
- Files to create / change:
  - `src/main/core/popups.ts` (pure): `decidePopup` (web URLs + about:blank from the
    page; nested pop-ups denied), `popupWebPreferences` (partition + every invariant
    spelled out).
  - `src/main/previewManager.ts`: pop-up hosted in a `WebContentsView` from
    `createWindow`, registered for the preview navigation policy before it loads,
    replaced by the next one, cleaned up on `destroyed`; `closePopup`; state now
    carries `popup: { url, serial }`.
  - IPC: `preview:close-popup`; `target: "page" | "popup"` on show/hide.
  - Renderer: `PopupPanel` (read-only URL, ✕, flash on replace) under the page in a
    `Split` that is always rendered, so the page never remounts.
- Pure modules + unit tests: `core/popups.ts`.
- E2E (`e2e/popups.spec.ts`, fixture pages `/opener` and `/popup` in
  `startTestServer`): pop-up posts to its opener (with the shared sign-in cookie)
  and closes itself → panel collapses, opener `loads=1`; second pop-up replaces the
  first (one pop-up webContents, serial up, flash); other session has no pop-up and
  not the cookie; ✕ closes; nested and file: pop-ups denied; pop-up sandboxed with
  no app globals; hiding the session closes page + pop-up. Composite screenshot
  `popup-open.png`.

## Decisions (not in spec)
- Nested pop-ups (a pop-up opening one) are denied: the single panel can't show a
  chain, and replacing the opener would close the new one with it.
- `window.open()` with no URL / `about:blank` is allowed (scripted sign-in flows).
- The pop-up's feature string (size, position) is ignored: it always fills the
  panel; the divider sets its height (ratio kept per session).
- Closing a session's preview (tile hidden) closes its pop-up too.

## Friction
- A first version re-parented the page into the Split only when a pop-up existed;
  React would have remounted the page surface and its unmount closes the whole
  preview — caught while writing, before a test ran. The Split is now permanent.
- `executeJavaScript` returning `window.open(...)` (a Window) fails with "could not
  be cloned" → `void (…)` in the test helper.

## Result
- Shipped:
  - Pop-ups from a preview open as a second panel under the page (draggable
    divider, read-only URL, ✕), same partition, `window.opener` kept; max one per
    session, a new one replaces the old and flashes the panel; the panel collapses
    when the pop-up calls `window.close()`; hiding the session closes it.
  - Policy: web URLs / about:blank only, nested pop-ups denied, no fullscreen (page
    or pop-up), sandboxed, no app API.
  - Unit: 101 tests. e2e: 6 new (popups.spec) — 39 e2e tests in all.
  - Security review: 0 critical/high; medium fixed (HTML fullscreen could take over
    the window: permission removed + exited on entry + e2e check); lows fixed
    (immediate detach on replace, registry cleanup, `known()` on close-popup).
  - e2e-verifier: DONE; its one gap (divider drag untested) now has a test.
- Deferred (→ ROADMAP "Later"): none.
- Harness changes: none needed — the iteration ran without new kinds of friction.
