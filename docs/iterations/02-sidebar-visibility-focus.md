# Iteration 02 — Sidebar, visibility, focus

Run autonomously (see iteration 01); decisions listed for review.

## Plan
- Goal (from ROADMAP): sidebar built from `git worktree list --porcelain` with periodic
  refresh (worktrees made outside AgentMob appear); eye toggle (hidden sessions keep
  running); focus/maximise key; resizable panes; launch presets that type into the
  agent pane.
- Files to create / change:
  - `src/main/core/sync.ts` (pure): merge discovered worktrees into stored sessions
    (add new, refresh branch labels, drop sessions whose worktree is gone from git
    *and* disk), with tests.
  - `src/main/core/visibility.ts` (pure): show/hide with the 4-tile cap.
  - `src/main/core/presets.ts` (pure): preset → command line, env override parsing.
  - `src/main/sessions.ts`: `sync()`, `setVisible()`, `launch()`; `create()` on an
    existing worktree adopts its (auto-discovered) session.
  - `src/main/tmuxHost.ts`: `sendKeys()` (literal text + Enter) for presets.
  - main: refresh timer (`AGENTMOB_REFRESH_MS`, default 3000 ms) + on window focus.
  - Renderer: sidebar rows with eye toggle + click-to-focus, tile header with preset
    buttons, maximise button, shell/preview collapse; `Split` component (draggable
    divider, ratios kept per session in localStorage); Cmd+Enter focus key.
- Pure modules + unit tests: `sync`, `visibility`, `presets`, `split` ratio clamp.
- E2E checks proving each "Done when" (`e2e/sidebar.spec.ts`):
  - add repo → main worktree appears in the sidebar, hidden;
  - `git worktree add` run by the test (outside the app) → row appears within the
    refresh interval (500 ms in e2e);
  - eye on → tile; print a marker; eye off → tile gone but its tmux sessions still
    exist; eye on → the marker is back in the pane;
  - Cmd+Enter maximises the focused tile (others not rendered), again restores;
  - preset button types the (fake, env-overridden) command into the agent pane and
    the header shows the agent; screenshot `sidebar-focus.png`, `sidebar-grid.png`.

## Decisions (not in spec)
- Discovered worktrees become sessions automatically (agent "Shell"), **hidden** —
  AgentMob never starts shells in worktrees the user didn't ask to see. Showing one
  starts its panes. Prunable/bare worktrees are skipped.
- Showing a 5th session hides the least recently shown visible one (the cap stays 4).
- A session whose worktree vanished from git *and* disk is dropped from the list; its
  tmux sessions are left alone (removal/cleanup is in "Later").
- Focus key: **Cmd+Enter** (terminal apps never see Cmd); also a ⤢ button per tile.
  It maximises the tile that last had focus.
- Presets type `claude`, `copilot`, `codex` + Enter via `tmux send-keys`, so they
  work even when the tile is hidden, and set the session's agent label.
  `AGENTMOB_PRESET_COMMANDS` (JSON, dev/test only) overrides the commands so e2e
  never launches a real agent.
- Pane sizes are UI state: kept in the renderer's localStorage per session id.

## Friction

## Result
- Shipped:
- Deferred (→ ROADMAP "Later"):
- Harness changes (→ docs/HARNESS.md):
