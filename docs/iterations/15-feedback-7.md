# Iteration 15 — Seventh round of user feedback

## Feedback → fix
1. **"When we open a session with an agent, the Shell and Preview shouldn't be opened
   at the same time, unless we start with shell mode and no agents."** (Confirmed with
   the user: "Agent only".) A tile whose session has an agent (Claude, Copilot,
   Codex) mounts with the Shell pane and the Preview collapsed — the agent pane fills
   the tile. The Shell / Preview header chips open them; a link clicked in a terminal
   still opens the preview. A Shell session opens with all three, as before.

## Decisions (not in spec)
- The layout isn't remembered: every time a tile mounts (app start, shown again) it
  starts from this default. (The user picked this over "remember per session".)
- Changing the agent later (a preset button in a Shell session) doesn't collapse
  anything already open.

## Friction
- `sessions.spec` typed into the shell pane of a Claude session: it now opens the
  shell first, like a user would (also after the relaunch).
- A terminal link to `http://localhost:9/…` wasn't clicked as a link in the e2e; the
  same click on the test server's URL works (as in preview.spec).

## Result
- Shipped: Tile default collapse; e2e `round7.spec.ts` (3 tests).
- Deferred: none. Next: custom agents (iteration 16, user chose a settings dialog).
- Harness changes: none. No IPC/preload/web-view change.
