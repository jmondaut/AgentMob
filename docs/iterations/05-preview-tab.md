# Iteration 05 — Preview tab

Run autonomously; decisions listed for review.

## Plan
- Goal (from ROADMAP): `WebContentsView` per visible session, partition
  `persist:agentmob-<id>`, browser bar (← → ⟳ URL, open in Chrome, DevTools), URL
  normalisation (pure, unit-tested); link clicks in agent/shell panes → preview,
  Cmd/Ctrl+click → Chrome; views dropped for hidden sessions.
- Files to create / change:
  - `src/main/core/url.ts` (pure): `normalizeUrl`, `isWebUrl`,
    `isPreviewNavigationAllowed`, allowed permissions.
  - `src/main/previewManager.ts`: views, partitions, permission handlers, state
    push, back/forward/reload/devtools, open in Chrome.
  - `src/main/index.ts`: the global navigation guard gives preview webContents
    their own policy (http(s) + about:blank) — the main window's rule unchanged.
  - IPC `preview:*` (+ `parseBounds`), preload.
  - Renderer: `PreviewPane` (tabs + browser bar), `PreviewSurface` (keeps the
    native view over its placeholder), `OverlayContext` (dialogs hide views),
    terminal links (WebLinksAddon + OSC 8 `linkHandler`).
- Pure modules + unit tests: `url.ts`, `parseBounds`.
- E2E (`e2e/preview.spec.ts`, tiny local server from `startTestServer()`): click a
  printed localhost link → that tile's preview; URL bar `localhost:<port>`; two
  sessions keep separate cookies; Cmd+click → recorded "open in Chrome"; file: URLs
  refused (bar and in-page link); tab switch / dialog hide, eye-off drops the view;
  preview process sandboxed, no app globals, persistent partition per session.
  Composite screenshot `preview-two-sessions.png`.

## Decisions (not in spec)
- A preview starts empty ("Open localhost:<PORT>" shortcut) — nothing loads until
  the user types a URL or clicks a link.
- Typed hosts: `localhost`, `127.0.0.1`, `[::1]`, `*.localhost` and bare ports
  (`3200`, `:3200`) → `http://`; other hosts → `https://`; any non-http(s) scheme
  is refused.
- Preview permissions: everything denied except sanitized clipboard writes and
  fullscreen (camera, mic, notifications, geolocation… would be prompts nobody
  sees inside a tile).
- "Open in Chrome" = `open -a "Google Chrome" <url>`, falling back to the default
  browser when Chrome isn't installed.
- Until iteration 6, `window.open` from a preview is denied.
- Clicking a link in a terminal also un-collapses the tile's preview pane.

## Friction
- `page.screenshot()` doesn't include WebContentsViews (they're native layers) →
  `screenshotWithViews()` in `e2e/helpers.ts` composites the window and each
  visible view. Needed for every preview screenshot from now on (CLAUDE.md line).
- xterm's `.xterm-screen` layer intercepts pointer events on rows: Playwright's
  element click refuses; link clicks use real mouse coordinates over the row.
- `app.evaluate` can't `import()`; pass Electron modules through its first arg.

## Result
- Shipped:
  - Diff | Preview tabs with a working Preview: one sandboxed `WebContentsView` per
    visible session, partition `persist:agentmob-<id>`, no preload; browser bar
    (← → ⟳, URL with `localhost:<port>` normalisation, open in Chrome, DevTools).
  - Terminal links (plain URLs + OSC 8): click → the tile's preview; Cmd/Ctrl+click
    → Chrome. Views hide on tab switch / dialogs, are dropped when the tile is
    hidden.
  - Preview policy: http(s) + about:blank top-level, web/srcdoc/blob/data subframes;
    permissions denied (except sanitized clipboard write, fullscreen); downloads
    blocked; `safeDialogs`; `window.open` denied until iteration 6.
  - Unit: 98 tests. e2e: 7 new (preview.spec), composite screenshots.
  - Security review: 0 critical/high; medium (downloads) + lows fixed (parsed URL
    for external opens, safeDialogs, subframe guard, capped title/URL).
  - e2e-verifier: DONE; the suspected screenshot seam was measured: not there.
- Deferred (→ ROADMAP "Later"): show the real target of OSC 8 links on hover;
  downloads from previews (blocked for now).
- Harness changes (→ docs/HARNESS.md v6): `screenshotWithViews()`, `previewInfo()`,
  `startTestServer()` in e2e helpers; CLAUDE.md line on screenshotting previews.
