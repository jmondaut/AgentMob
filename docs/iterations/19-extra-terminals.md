# Iteration 19 — Extra terminals

## The user's request
"Some program need to run two processes to be tested like a frontend and backend, or a
server process and client process, or a process waiting for a call from another
terminal… But I can only have one terminal for a session. I think we should be able to
spawn other terminal for the session and kill them easily, I let you choose the most
adapted UX for managing and seeing them."

## Plan
- Goal: any number (up to 6) of extra shells per session, visible together, easy to add
  and kill.
- Pure modules + unit tests: `core/sessions.ts` (`extraNumber`, `extraNumbers`,
  `nextExtraNumber`, `tmuxSessionName` for `term-N`), `core/validate.ts` (pane id,
  `isExtraNumber`).
- Main: `extras.ts` (list / add / kill / killAll over tmux), IPC `extras:*`,
  `removal.ts` stops and saves history for extras.
- Renderer: `TerminalStrip` replaces the single shell pane in the tile.
- E2E: `round10.spec.ts` (see ROADMAP).

## Decisions (not in spec)
- **Side by side, not tabs.** The point is to *see* the server and the client at once;
  tabs hide one. The shell area is a row of equal-width terminals (min 112 px, the row
  scrolls horizontally past that), each with a thin title bar.
- **Add = "+" next to the Shell label; kill = "✕" on the extra's bar, no confirmation.** Killing
  a running server is the usual reason to press it; `exit` in the terminal closes it too.
  No header chip: the tile header is already crowded on narrow tiles.
- **State lives in tmux, not state.json.** Extras are tmux sessions
  `agentmob-<id>-term-<n>`; the list is read back from `tmux list-sessions`, so they
  survive a restart with nothing to keep in sync.
- **Numbers 1–6, lowest free reused**; labelled "Terminal n+1" (the main shell is 1).
  Adds are serialised in main (a double click must not pick the same number).
- All terminals of a session share its worktree and its `PORT` (two servers in one
  session must pick their own ports).
- Live-terminal cap raised 40 → 64 (16 sessions × 2 panes + extras).
- A new terminal gets keyboard focus.

## Friction
- Two quick "+" clicks created one terminal (both picked the same free number): found by
  the e2e, fixed by serialising `add`.
- Security review (no high issues) → fixed: live-terminal cap now `MAX_PER_PAGE × (2 + 6) + 8`
  (64 was too low for 9 full tiles); attaching to a `term-N` that doesn't exist fails
  instead of resurrecting a killed terminal; `kill` / `killAll` share the add queue;
  `extras:list` / `extras:kill` require a known session.
- Independent e2e-verifier: every "Done when" clause met, but it flagged from the narrow-tile
  screenshot that "+" was missing in 3-per-row tiles. Cause (measured, not guessed): the
  columns had `min-width: 160px`, so a ~100 px strip scrolled sideways and the "+" at the
  right edge of the first bar scrolled out of view. Fixed: "+" sits next to the "Shell"
  label, column minimum lowered to 112 px; tests now check "+" inside the tile at 900 px
  (pages.spec) and that the strip scrolls but "+" stays in view with 4 columns in a 110 px
  strip (round10.spec). Not fixed, not mine: xterm's own scrollbar track shows as a grey
  bar at a pane's edge (it also appears on the agent pane); the preview column's text is
  cramped in 3-per-row tiles (already the case before this iteration).
- The smoke test's API tripwire (new top-level `window.agentmob` key) fired as designed.

## Result
- Shipped: see ROADMAP. `npm run verify`: all steps pass (93 e2e).
- Deferred (→ ROADMAP "Later"): rename a terminal; show each terminal's running command
  in its bar; per-terminal maximise; a keyboard shortcut for "new terminal"; extras on
  hidden tiles can't be added (the strip only exists while the shell pane is shown).
- Harness changes: none.
