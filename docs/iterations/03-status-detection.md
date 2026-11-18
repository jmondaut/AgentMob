# Iteration 03 — Status detection

Run autonomously; decisions listed for review.

## Plan
- Goal (from ROADMAP): local status server (localhost, random port, token);
  `scripts/fake-agent.sh`; Claude Code hook installer (user-level settings, with
  consent, no-op without `AGENTMOB_SESSION_ID`); heuristic detector for other CLIs
  (pure, unit-tested); status dots in sidebar + tile header; waiting sessions
  float/flash.
- Files to create / change:
  - `src/main/core/status.ts` (pure): hook event → state, prompt detection,
    heuristic classification, effective state per agent, status POST parsing.
  - `src/main/core/claudeHooks.ts` (pure): merge/detect AgentMob hooks in a Claude
    Code `settings.json` without touching the user's own hooks.
  - `src/main/statusServer.ts`: `http` on 127.0.0.1, random port, random token in
    the path, Host/Origin checks, writes `<userData>/status-endpoint` (0600).
  - `src/main/statusTracker.ts`: hook states + heuristic poller (tmux
    `capture-pane` of the visible screen, content-hash → last activity).
  - `src/main/hookInstaller.ts`: writes `<userData>/agentmob-status-hook.sh`,
    installs into `~/.claude/settings.json` after a native confirmation dialog.
  - IPC: `status:get`, `status:changed`, `hooks:status`, `hooks:install`.
  - Renderer: coloured dots (sidebar + tile header), waiting rows first + flashing,
    hidden waiting rows highlighted; "Install Claude Code status hook" banner.
  - `scripts/fake-agent.sh`: `hook <Event> <settings>`, `stream <s>`, `ask`, `cycle`.
- Pure modules + unit tests: `status`, `claudeHooks`.
- E2E checks proving each "Done when" (`e2e/status.spec.ts`):
  - hook path: install via the banner (dialog stubbed, settings in a temp file that
    already has a user hook → preserved), then `fake-agent.sh hook …` drives
    busy → waiting → idle on a Claude session's dot;
  - heuristic path: `fake-agent.sh cycle` in a Copilot session drives busy → waiting
    → (answer `y`) idle;
  - waiting row floats to the top and flashes; hidden + waiting is highlighted;
  - status server rejects a wrong token, a foreign Host, and a browser Origin;
  - screenshot `status-waiting.png`.

## Decisions (not in spec)
- The hook script finds the server through `status-endpoint` next to itself (the
  file is rewritten at every app start), falling back to `AGENTMOB_STATUS_URL`.
  Reason: tmux panes outlive the app, so a URL exported at pane creation goes stale
  after a restart. `AGENTMOB_STATUS_URL` is still exported (SPEC §4).
- Consent = a native confirmation dialog shown by main (the renderer can only ask
  main to show it). The first install backs up `settings.json` next to it.
- Heuristic: output changed in the last 2 s → busy; else last non-empty line looks
  like a question/agent prompt (`(y/n)`, `[Y/n]`, ends with `?`, `❯`/`>` input
  line) → waiting; else idle. A bare shell prompt (`$`, `%`, `#`) is idle.
- Which source wins: Claude → hook state once a hook event arrived for that
  session, heuristic before that; Copilot/Codex → heuristic; Shell → `unknown`.
- "Float to the top": waiting sessions sort first within their repo in the sidebar;
  their dot pulses; a hidden waiting session's row is highlighted.

## Friction
- The typecheck dedupe from the iter-02 retro paid off at once: 3-file batches now
  print one full error list and one-line pointers after it.
- `verify.mjs` showed "19 passed" as the note of a *failed* e2e step (the failing
  test was the API tripwire in smoke.spec) → the note now shows the failure line.
- Risk specific to this iteration: the hook installer edits the user's real
  `~/.claude/settings.json`. e2e helpers now default `AGENTMOB_CLAUDE_SETTINGS` to a
  temp file, and `verify.mjs` fails if the real file's mtime changes during a run.

- `AGENTMOB_STATUS_URL` stays in the pane env (SPEC §4) even though it carries the
  token: the token only lets a process post busy/waiting/idle for a known session
  (status spoofing at most), and the hook prefers the 0600 endpoint file anyway.

## Result
- Shipped:
  - Status server on 127.0.0.1 (random port, 192-bit token in the path, Host/Origin
    checks, 4 KiB byte cap with 413, request timeouts), endpoint file 0600.
  - Claude Code hook installer: native consent dialog in main, merges 4 hooks into
    the user-level settings.json (other settings/hooks kept, one-time backup,
    writes through symlinks, keeps file mode, aborts if the file changed meanwhile).
    Hook script is a no-op without `AGENTMOB_SESSION_ID`.
  - Heuristic detector (screen hash → last change; prompt patterns) for
    Copilot/Codex; Claude uses hook state once it has one; Shell = unknown.
  - Status dots in sidebar + tile header; waiting sessions sort first and pulse;
    hidden + waiting rows flash.
  - `scripts/fake-agent.sh` (hook events, stream, ask, cycle).
  - Unit: 81 tests. e2e: 5 new (installer consent/merge, hook path, heuristic path,
    shell = unknown, status server rejections).
  - Security review: 0 critical/high; both mediums and 4 lows fixed (atomic,
    symlink-safe writes everywhere, byte cap, exact hook ownership match).
  - e2e-verifier: DONE (real ~/.claude/settings.json mtime unchanged by the run).
- Deferred (→ ROADMAP "Later"): uninstall button for the hook (the pure
  `uninstallHooks` exists); notifications for waiting sessions (already in Later).
- Harness changes (→ docs/HARNESS.md v4): `verify.mjs` fails if the real Claude
  settings file changes during a run; failure notes show the failing line.
