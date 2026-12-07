# AgentMob harness

The Claude Code setup used to build AgentMob. It's versioned with the code and evolves
at the end of every iteration through `/harness-retro`, based on what actually went
wrong (logged in `.artifacts/harness-log.jsonl`).

## Inventory

| Piece | Kind | What it does |
|---|---|---|
| `CLAUDE.md` | context | Stack, architecture rules, security invariants, workflow |
| `docs/SPEC.md` | context | Product decisions — source of truth |
| `docs/ROADMAP.md` | context | Iterations with status + "Done when" criteria |
| `SessionStart` → `session-start.mjs` | hook | Prints current iteration, progress and pending friction at session start; says `npm ci` when `node_modules` is missing (fresh worktree) |
| `PreToolUse` → `guard.mjs` | hook | Blocks edits that break Electron security invariants; blocks raw U+00A0 in source writes; blocks `tmux` commands not on an `agentmob*` socket (heredoc bodies and quoted strings count as data unless a shell runs them; `tmux -V` allowed) |
| `PostToolUse` → `typecheck-on-edit.mjs` | hook | Typechecks after each TS edit, reports errors to Claude (an identical error list within 2 min is summarised in one line) |
| `PostToolUseFailure` → `friction-log.mjs` | hook | Logs failed tool calls for the retro |
| `Stop` → `stop-gate.mjs` | hook | If `src/` changed, typecheck + unit tests must pass before Claude stops |
| `scripts/check-security.mjs` | script | Whole-tree scan for the same security rules (used by `/verify`) |
| `scripts/verify.mjs` (`npm run verify`) | script | All verification steps in order, stops at the first failure, `--from <step>` to resume, always kills the `agentmob-test` tmux server, fails if the real `~/.claude/settings.json` changed during the run |
| `scripts/check-hooks.mjs` | script | Hook self-test: sample payloads → expected allow/block exit codes (used by `/verify`, `/harness-retro`) |
| `scripts/check-dev.mjs` | script | `npm run dev` comes up and Electron stays up without errors (used by `/verify`) |
| `e2e/helpers.ts` | test lib | `launchApp` (temp userData, test tmux socket, temp Claude settings), `runInPane` (types at the prompt)/`paneFlatText`, `screenshotWithViews` (window + native preview views), `previewInfo`, `startTestServer`, dialog stubs |
| `scripts/fake-agent.sh` | script | Simulated agent for tests: fires Claude hook events from a settings file, streams output, asks (y/n) |
| `scripts/check-native.mjs` | script | node-pty spawns under Electron's runtime (first step of `test:e2e`) |
| `/iterate` | skill | Plan → build → verify → retro → commit for one roadmap iteration |
| `/verify` | skill | Runs `scripts/verify.mjs`, then reads every screenshot against SPEC §3 and the iteration's "Done when" |
| `/harness-retro` | skill | Turns logged friction into hook / skill / agent / context changes (model-invocable so `/iterate` can run it; still waits for the user's OK) |
| `electron-security-reviewer` | agent | Independent review of windows, views, preload, IPC, pop-ups |
| `e2e-verifier` | agent | Independent check of an iteration's "Done when" with evidence |
| permissions in `settings.json` | config | Denies `tmux kill-server`, `git push`, reading `~/.ssh`. Allow rules are personal, in the git-ignored `settings.local.json` |

## Changelog
- v0 — 2026-11-18 — initial harness, written before any code alongside the spec.
- v1 — iter-00 — guard: heredoc bodies and quoted strings are data unless a shell
  runs them (shell word on the heredoc's line; `sh -c`/`eval`/`xargs` outside
  heredocs), `tmux -V` allowed, `tmux` after a quote/backtick caught — because all
  3 guard blocks in iteration 0 were false positives ("tmux" in file contents and
  docs text, `tmux -V`), and the new self-test showed `bash -c "tmux kill-server"`
  slipped through the old rule.
- v1 — iter-00 — `scripts/check-hooks.mjs` (+ `/verify` step, `/harness-retro` step 4)
  — because hook payload tests were hand-written twice (by me and by e2e-verifier).
- v1 — iter-00 — `scripts/check-dev.mjs` (+ `/verify` step) — because "does `npm run
  dev` start?" was checked by hand three times.
- v1 — iter-00 — CLAUDE.md › Stack: TS pin, node-pty prebuild/exec-bit setup, how e2e
  launches the app and asserts security flags — because each cost a failed attempt.
- v1 — iter-00 — `/harness-retro` no longer `disable-model-invocation` — because
  `/iterate` step 4 tells Claude to run it and it couldn't.
- v2 — iter-01 — `scripts/verify.mjs` + `npm run verify`; `/verify` now runs it —
  because a hand-chained `set -e` verify in the agent shell let a lint failure
  scroll past.
- v2 — iter-01 — CLAUDE.md › Tests: read xterm text via `.xterm-rows` and
  `paneFlatText` (narrow panes wrap); tmux must stay off the alternate screen —
  because both cost a failed e2e run.
- v3 — iter-02 — typecheck-on-edit: identical error list within 2 min → one-line
  pointer — because a 6-file batch printed the same preload error 6 times.
- v4 — iter-03 — `verify.mjs` guards the real `~/.claude/settings.json` (mtime
  must not change) — because iteration 3 added code that edits it and tests must
  only ever touch a temp copy. Failure notes now show the failing line — because a
  failed e2e step was summarised as "19 passed".
- v4 — iter-03 — `scripts/fake-agent.sh` added (planned in CLAUDE.md since v0).
- v5 — iter-04 — guard blocks writes of source files containing a raw U+00A0 (+ a
  check-hooks case); `normalizeSpaces()` in `e2e/helpers.ts` — because an intended
  `\u00a0` escape landed as a raw character twice and only lint caught it, late.
- v5 — iter-04 — e2e asserts Monaco's codicon font reaches `loaded` — because the
  missing icon font was only visible in a screenshot.
- v6 — iter-05 — `screenshotWithViews()` / `previewInfo()` / `startTestServer()` in
  `e2e/helpers.ts` + a CLAUDE.md line — because `page.screenshot()` can't see
  WebContentsViews, so preview UI couldn't be verified by looking.
- v7 — iter-07 — `runInPane()` waits (best effort) for the shell prompt before
  typing — because keys typed before readline started garbled lines in two
  screenshots ("echo m$ echo marker…") and nearly passed for a layout bug.
- v7 — iter-07 — CLAUDE.md line on HTML5 drag-and-drop in e2e — because the first
  drag implementation needed the defer-in-dragstart trick to be reliable.
- v8 — iter-09 — CLAUDE.md line on Electron scripts (no top-level await before
  "ready") — because `scripts/make-icon.mjs` hung until it was restructured.
- v9 — iter-11 — `check-security.mjs` gains scoped rules (pattern allowed only in
  listed files); first one: native message boxes only through
  `src/main/appIcon.ts` › `showMessageBox` — because the git init dialog showed
  Electron's icon, and a new direct `dialog.showMessageBox` would bring it back.
- v10 — iter-12 — `previewInfo()` returns the preview view's bounds — because
  nothing could prove a native preview layer stays aligned with its DOM slot when
  the layout around it moves (resizable sidebar).
- v11 — iter-14 — main gives every agent preset a harmless `echo` stand-in when it
  runs on the e2e tmux socket (`withTestFallbacks`), and `launchApp()` sets fake
  presets for all three agents — because the New session dialog now starts the
  chosen agent (default Claude), and a test must never start a real CLI.
- v12 — iter-17 — `launchApp()` sets `AGENTMOB_HOME_DIR` (Claude account folders in a
  temp home, never the real one); the e2e-socket test mode now replaces *every* agent
  command (user-defined ones too); `clickLinkRow()` in `e2e/helpers.ts` waits for
  xterm's link pointer — because a terminal-link click was flaky under load.
- v13 — iter-17 — verify's real-settings guard fails only when the changed
  `~/.claude/settings.json` points at a test folder (the only way a test can write it is
  the hook installer, with its temp userData path); any other change is a warning —
  because the user's own Claude Code session rewrote the file mid-run (false alarm).
- v14 — iter-20 — `npm run package` / `npm run check:package` (CLAUDE.md › Commands):
  the packaged app ignores the dev overrides and has its inspector fuse off, so its
  check isolates by OS means (temp HOME, `--user-data-dir`, `TMUX_TMPDIR`) and drives
  it over CDP; CLAUDE.md line on quoting globs in zsh — because unquoted
  `--include=*.js` failed twice with "no matches found".
- v15 — publishing — the allow rules (npm, tests, git add/commit, tmux -L agentmob…)
  moved from the shared `.claude/settings.json` to the owner's git-ignored
  `.claude/settings.local.json`; deny rules and hooks stay shared — because anyone
  cloning the public repo would otherwise run a branch's `npm run *` without a prompt.
- v16 — iter-21 — session-start says "run `npm ci`" when `node_modules` is missing
  (check-hooks cases can now set the project dir and expect stdout) — because a fresh
  worktree's first edit failed the typecheck hook with a cryptic TS2688. CLAUDE.md:
  the smoke-test API tripwire and "find the e2e session by branch" — because each cost
  a full e2e cycle this iteration.
