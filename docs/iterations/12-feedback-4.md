# Iteration 12 — Fourth round of user feedback

## Feedback → fix
1. **"The nav bar on the left isn't resizable, so we can't see the full name
   sometimes."** The sidebar's right edge is a drag handle (6 px, highlights on
   hover). Drag to resize, or focus it and use ←/→ (16 px steps); double-click
   resets to 240 px. The width is kept in localStorage (UI state, like the tile
   splits) and comes back on the next launch. Names still end in "…" when they
   don't fit, and their full text is in the tooltip.

## Decisions (not in spec)
- Bounds: 180–640 px, and never more than 60% of the window (CSS `min(…, 60vw)`
  also caps it when the window shrinks later).
- Previews (native layers) are hidden while dragging, like during tile drags, so a
  drag over a preview isn't swallowed by it.

## Friction
- The e2e-verifier noted nothing proved previews (native layers) stay aligned next to
  a resized sidebar → `previewInfo()` now returns the view's bounds, and round4 checks
  them against the DOM slot at two widths.

## Result
- Shipped: `SidebarResizer` + `useSidebarWidth`; pure `clampSidebarWidth` /
  `parseStoredSidebarWidth` (unit tests); e2e `round4.spec.ts` (4 tests, including
  preview alignment after a resize).
- Deferred: none.
- Harness changes: `previewInfo()` in `e2e/helpers.ts` also returns the view's
  bounds. No IPC/preload/web-view change: no security review needed.
