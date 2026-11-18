# Iteration 01 — Sessions with real terminals

Run autonomously (user, 2026-11-18: "just finish it autonomously") — no plan-approval
stop; open questions decided below and listed for review.

## Plan
- Goal (from ROADMAP): add a repo, create a session on a new or existing worktree,
  tile with agent + shell panes (xterm ↔ node-pty ↔ tmux on the AgentMob socket,
  cwd = worktree, `PORT` + `AGENTMOB_SESSION_ID` exported), sessions survive an app
  restart with scrollback, 1–4 tile grid with branch in the header.
- Files to create / change:
  - `src/shared/types.ts` (Repo, Session, Worktree, requests, `AgentmobApi`),
    `src/shared/ipc.ts` (channel names), `src/shared/layout.ts` (grid shape).
  - `src/main/core/`: `worktrees.ts` (porcelain parser), `sessionId.ts`,
    `slots.ts`, `branch.ts` (validation + worktree path), `tmux.ts` (args, names,
    config, env), `history.ts` (scrollback replay).
  - `src/main/`: `store.ts` (state.json in userData), `git.ts`, `tmuxHost.ts`
    (binary lookup, capture, attach via node-pty), `terminals.ts` (pty registry +
    batched data), `sessions.ts`, `ipc.ts` (handlers with sender validation).
  - `src/preload/index.ts` — typed functions per channel.
  - Renderer: `Sidebar`, `NewSessionDialog`, `Grid`, `Tile`, `TerminalPane`.
- Pure modules + unit tests: all of `core/*` above + `shared/layout.ts`.
- E2E checks proving each "Done when" (`e2e/sessions.spec.ts`):
  - temp git repo, temp userData, `AGENTMOB_TMUX_SOCKET=agentmob-test`,
    `AGENTMOB_SHELL` = plain bash; folder picker stubbed in main via
    `electronApp.evaluate` (no native dialog).
  - create 2 sessions (new branch + existing main worktree) → 2 tiles, headers show
    branches; in both panes `pwd` prints the worktree, `echo $PORT` prints 3100/3200
    and `echo $AGENTMOB_SESSION_ID` the id → screenshot `sessions-2-tiles.png`.
  - print 80 numbered lines, quit, relaunch with same userData → tiles come back,
    wheel-scroll up shows `line-1` (scrollback replayed) → `sessions-reattached.png`.
  - afterAll kills only the `agentmob-test` tmux server.

## Decisions (not in spec)
- New worktrees go to `<repo-parent>/<repo-name>-worktrees/<branch-slug>`, branched
  from the repo's current HEAD. Keeps the repo itself clean.
- Session id = first 10 hex of sha1(worktree path): stable, so iteration 2 can
  match discovered worktrees to stored sessions.
- Slot = smallest free slot; `Session N` = slot + 1; port = 3100 + 100 × slot.
- The agent is picked when the session is created (Claude Code / Copilot / Codex /
  Shell) and shown in the header; iteration 2's presets type the command.
- tmux config: status off, `prefix None` (never clashes with the user's tmux or the
  agent's keys), `escape-time 0`, 50k history, hyperlinks feature on.
- Scrollback after restart: before re-attaching to an existing tmux session, main
  replays `capture-pane -e -S - -E -1` (history above the visible screen) into the
  terminal, then attaches (tmux redraws the screen).
- More than 4 sessions: new ones start hidden (eye toggle arrives in iteration 2).
- `AGENTMOB_SHELL` (dev/test only) overrides the pane command so e2e doesn't run the
  user's zsh config.

## Friction
- e2e matched `pwd` output against the full path, but panes are ~36 columns wide
  (2 tiles + preview column), so the path wrapped. Added `paneFlatText` (soft wraps
  undone) to the helpers.
- Scrollback after relaunch was empty: tmux drew on xterm's *alternate* screen, which
  has no scrollback. Fixed in the tmux config (`terminal-overrides …smcup@:rmcup@`).
  Not obvious; noted in CLAUDE.md.
- A literal non-breaking space ended up in a regex (`/\u00a0/` became the raw char
  when written) → lint `no-irregular-whitespace`.
- That lint failure scrolled past: a hand-chained `set -e; …` verify run in the
  agent shell did not stop on the failing step. → `scripts/verify.mjs`.
- `no-control-regex` on the branch-name check (intentional control chars) — inline
  eslint-disable with a reason.

- Adding a repo trusts that repo's own git config and hooks (e.g. `post-checkout`
  runs on `git worktree add`) — inherent to running git in it, same as a terminal.

## Result
- Shipped:
  - Add repo (folder picker → main worktree), new-branch and existing-worktree
    sessions, sidebar list, 1–4 tile grid, `Session N – <agent> – <branch>` header.
  - Agent + shell panes: xterm.js ↔ node-pty ↔ `tmux -L agentmob new-session -A`,
    cwd = worktree, `PORT` (3100 + 100 × slot) and `AGENTMOB_SESSION_ID` exported;
    restart reattaches, scrollback replayed from `capture-pane`; "Start a new shell"
    when a pane's shell exits.
  - IPC: 8 channels, every handler sender-checked (window, top frame, app URL), every
    payload validated in `core/validate.ts`; `state.json` sanitized on load.
  - Unit: 41 tests (worktree parser, sessions, tmux, validate, layout, ports, nav).
    e2e: 3 new tests (create 2 sessions, env in both panes, quit/relaunch + scrollback).
  - Security review: 0 critical/high; fixed the medium (terminal cap, one client per
    pane, no orphan pty after window close) and the lows (state validation, absolute
    git + no inherited `GIT_*`, socket env dev-only, tmux passthrough off, 256 KiB
    write cap). Not done: pty flow control (backpressure) — noted for later.
  - e2e-verifier: DONE; 3–4 tile grid only unit-tested → covered in iteration 2 e2e.
- Deferred (→ ROADMAP "Later"): pty output flow control.
- Harness changes (→ docs/HARNESS.md v2): `scripts/verify.mjs` / `npm run verify`,
  `/verify` uses it; CLAUDE.md lines on reading xterm text in e2e and tmux's
  alternate screen.
