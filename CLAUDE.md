# AgentMob

A macOS desktop app (Electron) for running several coding-agent CLIs (Claude Code,
GitHub Copilot CLI, Codex…) side by side, each in its own git worktree, with a real
shell next to every agent and a per-session preview (diff or live web app).

Built for fun, iteratively. The harness in `.claude/` evolves with every iteration —
see "Harness evolution" below.

## Read first
- `docs/SPEC.md` — product decisions. The source of truth for behaviour. Don't
  re-decide something that is already decided there; ask the user instead.
- `docs/ROADMAP.md` — iterations, their status and acceptance criteria.
- `docs/HARNESS.md` — what the harness contains and its changelog.
- `docs/iterations/` — one plan + retro file per iteration.

## Stack (set up in iteration 0)
- Electron 45 + electron-vite 6, TypeScript strict, React 19 for the renderer.
  TypeScript is pinned `~6.0` — typescript-eslint doesn't support TS 7 yet.
- Terminals: `@xterm/xterm` (+ fit, web-links addons) in the renderer, `node-pty` in main.
  node-pty uses its N-API prebuilds — no `electron-rebuild`. `scripts/postinstall.mjs`
  restores `spawn-helper`'s exec bit; `scripts/check-native.mjs` proves it spawns.
- Persistence: every pane is a tmux session on a dedicated socket (`tmux -L agentmob`),
  attached through node-pty. Closing the app never kills an agent.
- Preview: one `WebContentsView` per visible session, owned by the main process.
- Diff: Monaco diff editor, fed by `git diff` from main.
- Tests: Vitest (unit), Playwright `_electron` (e2e smoke + screenshots). e2e launches
  the project dir (`e2e/helpers.ts` › `launchApp`), not `out/main/index.js`. Electron 45
  can't read `webPreferences` back: assert security flags by their effects.
  Terminal text in e2e: `paneFlatText()` in `e2e/helpers.ts` (DOM `.xterm-rows`, soft
  wraps undone). tmux runs with `smcup@:rmcup@` so xterm.js keeps scrollback.
- Verify with `npm run verify` (stops at first failure; `--from <step>` to resume).
- Tile drag-and-drop is HTML5 DnD: Playwright `dragTo` drives it in Electron. Don't
  change the DOM inside `dragstart` (Chromium cancels the drag) — defer with a timeout.
- Scripts run with `electron <file>.mjs` (e.g. `npm run icon`): no top-level `await` before
  `app.whenReady()` resolves — in an ESM main script it blocks "ready" forever.
- The shell is zsh: quote globs in arguments (`grep --include='*.ts'`), or zsh fails
  with "no matches found" before the command runs.
- Preview views are native layers: `page.screenshot()` can't see them. Use
  `screenshotWithViews()` / `previewInfo()` from `e2e/helpers.ts`.
- New top-level `window.agentmob` API → add its key to the tripwire list in
  `e2e/smoke.spec.ts`. In e2e, `state.sessions` also holds the repo's own folder
  (`main`): find a test's session by branch, not `sessions[0]`.

## Architecture rules
- `src/main/` owns everything privileged: pty/tmux, git, filesystem, web views, the
  local status server. `src/renderer/` is UI only. `src/preload/` exposes a small,
  typed API via `contextBridge` — no generic `ipcRenderer` passthrough, ever.
- Put logic in pure, unit-tested modules under `src/main/core/` (worktree parsing,
  port allocation, status heuristics, URL normalisation, pop-up policy). Electron and
  pty glue stays thin.
- One `Session` = one worktree + agent pane + shell pane + preview. Shape lives in
  `src/shared/types.ts`; keep main and renderer in sync through it.
- Worktrees are discovered from `git worktree list --porcelain`, not owned by us:
  worktrees created by `claude --worktree` or by hand must show up too.

## Security invariants (enforced by a PreToolUse hook — don't fight it)
- Every `BrowserWindow`/`WebContentsView`: `contextIsolation: true`,
  `sandbox: true`, `nodeIntegration: false`, `webSecurity` left on.
- Preview views get no preload script and a per-session partition
  `persist:agentmob-<sessionId>`. Pop-ups reuse the opener's session.
- `shell.openExternal` only for `http:`/`https:` URLs.
- If a rule genuinely blocks a requirement, stop and ask the user. Don't weaken it.

## Commands (standard script names — hooks and skills rely on them)
- `npm run dev` — run the app with hot reload
- `npm run typecheck` · `npm run lint` · `npm test` (Vitest)
- `npm run test:e2e` — Playwright Electron smoke test, screenshots to `.artifacts/screens/`
- `npm run build`
- `npm run package [-- --unsigned --dir --x64]` — AgentMob.app in `release/`;
  `npm run check:package` launches it isolated (temp HOME, profile, TMUX_TMPDIR) over CDP

## How we work
- Work one roadmap iteration at a time with `/iterate`. Each iteration ends with
  `/verify` passing and `/harness-retro` done.
- Verify by looking: after UI work, run the e2e smoke test and Read the screenshots.
  "It compiles" is not done.
- Before closing an iteration that touches web views, IPC or preload, run the
  `electron-security-reviewer` agent.
- Use the `e2e-verifier` agent for the final check of an iteration, so the work
  isn't graded only by the context that wrote it.
- Never launch real Claude Code / Copilot sessions from tests. Use
  `scripts/fake-agent.sh` (added in iteration 3) to simulate agent output and states.
- Commit at the end of each iteration: `iter-NN: <summary>`.

## Harness evolution
The harness is part of the product. At the end of every iteration `/harness-retro`
asks: what went wrong, what was repeated by hand, what did the user have to correct?
Each answer becomes the smallest durable fix:
- a rule that must always hold → a hook (deterministic) rather than a line here;
- a repeated multi-step procedure → a skill;
- a check that benefits from a fresh pair of eyes → an agent;
- context Claude kept missing → one line in this file.
Log every change in `docs/HARNESS.md`. Keep this file under ~150 lines; move detail
into `docs/` and link it.
