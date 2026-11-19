# Iteration 14 — Sixth round of user feedback

## Feedback → fix
1. **"I started a new session with a new branch with Copilot and nothing happened, no
   agent start."** The dialog's agent choice was only stored as the session's label:
   nothing typed the command. Now, after creating the session, the dialog runs the
   agent's preset (the same `sessions.launch` as the tile's Claude / Copilot / Codex
   buttons: types the command into the agent pane's shell). "Shell" starts nothing.
   If the preset can't run (something else already in the foreground of an adopted
   folder), the sidebar says why.

## Decisions (not in spec)
- Launching stays a renderer step after `create` (main API unchanged): the session
  exists even if the agent fails to start, so the error is a notice, not a failed
  create the user might retry.

## Friction
- Most e2e specs create sessions with the dialog's default agent (Claude): starting it
  would have typed `claude` into test shells. Fixed twice over: `launchApp()` sets fake
  presets for all three agents, and main itself substitutes a harmless `echo` for any
  agent without an override when it runs on the e2e tmux socket.

## Verifier follow-up
- Iteration 13 gap fixed here: a wait that arrived while a dialog (New session, Stop /
  Delete, Help) covered the grid counted as seen. While a dialog is open, nothing is
  "looked at".
- Not covered by e2e (code-reviewed only): focus mode, the sidebar-row click marking a
  wait seen, the launch-refused notice.

## Result
- Shipped: launch on create; `withTestFallbacks` (unit tests); e2e `round6.spec.ts`
  (2 tests). 75 e2e tests in all.
- Deferred: none.
- Harness changes: test-mode preset stand-ins (main + `launchApp()`).
- Security: no IPC/preload/web-view change (`sessions.launch` already existed and
  still only types allow-listed commands).
