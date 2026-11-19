# Iteration 13 — Fifth round of user feedback

## Feedback → fix
1. **"I am looking at agentmob repo main, but it's still glowing pulsing yellow;
   when seen it should stop."** A waiting session is *seen* once you're in its tile
   (clicked or typing in it, or picked in the sidebar), the tile is on screen (its
   page; in focus mode, the maximised one), and AgentMob is the front window. Then
   the dot's pulse, the row highlight / flash and the page-tab dot stop; the dot
   stays yellow (tooltip "Waiting for input (seen)") because the agent still waits.
   As soon as the session stops waiting it's forgotten, so its next wait pulses again.

## Decisions (not in spec)
- Renderer-only state (not persisted): a restart shows unseen waits again.
- A seen waiting session keeps its place at the top of the sidebar: un-floating it
  would move the row under the mouse right after you clicked it.
- "Seen" needs the window focus: being in the tile while another app is in front
  doesn't count.

## Friction
- Two existing e2e tests typed into a session right before it started waiting, so
  under the new rule the wait was already seen: `status.spec` now moves into another
  tile first, `pages.spec` leaves the page before the question appears (closer to
  what that test means to check).
- The fake agent idles in the foreground after an answer: a second `cycle` needs a
  Ctrl-C first.

## Result
- Shipped: `nextSeen` in `src/shared/attention.ts` (unit tests); App/Tile/Sidebar
  wiring; e2e `round5.spec.ts` (3 tests).
- Deferred: none.
- Harness changes: none. No IPC/preload/web-view change: no security review needed.
