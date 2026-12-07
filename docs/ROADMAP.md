# Roadmap

Status values: `todo` · `in progress` · `done`. `/iterate` picks the first
iteration that isn't `done`. Each iteration lists what "done" means; `/verify` and the
`e2e-verifier` agent check against it.

## Iteration 0 — Scaffold  · status: done
- `git init`, electron-vite + React + TypeScript (strict) project in this folder,
  keeping the existing `CLAUDE.md`, `docs/`, `.claude/`, `scripts/`.
- Scripts with the exact names from CLAUDE.md: `dev`, `typecheck`, `lint`, `test`,
  `test:e2e`, `build`.
- Vitest with one trivial test. Playwright `_electron` smoke test that launches the
  built app, waits for `[data-testid=app-root]` and saves
  `.artifacts/screens/smoke.png`.
- `node-pty` installed and rebuilt for Electron (`@electron/rebuild` or
  electron-vite's native module handling); `@xterm/xterm`, `@xterm/addon-fit`,
  `@xterm/addon-web-links`.
- Security defaults in place on the main window (see CLAUDE.md). Remove the
  template's `contextBridge.exposeInMainWorld('electron', electronAPI)` and expose a
  small typed `window.agentmob` API instead — `node scripts/check-security.mjs` must pass.
**Done when:** all six scripts pass; the screenshot shows an empty window titled
AgentMob; hooks in `.claude/` run without errors.

## Iteration 1 — Sessions with real terminals  · status: done
- Add a repo (folder picker). Create a session on a new or existing worktree.
- Tile with agent pane + shell pane, both xterm.js ↔ node-pty ↔ tmux on the
  `agentmob` socket, cwd = worktree, `PORT` and `AGENTMOB_SESSION_ID` exported.
- Sessions survive an app restart (reattach to tmux).
- tmux socket name comes from `AGENTMOB_TMUX_SOCKET` (default `agentmob`); e2e tests
  set it to `agentmob-test` and use a temp repo + temp `userData` dir.
- Grid layout (1–4 visible tiles), tile header with branch name.
**Done when:** you can type `pwd`, `echo $PORT` in both panes and get the worktree
and the session's port; quit + relaunch reattaches with scrollback intact;
screenshot of 2 tiles.

## Iteration 2 — Sidebar, visibility, focus  · status: done
- Sidebar from `git worktree list --porcelain` (pure parser, unit-tested), periodic
  refresh; worktrees created outside AgentMob appear.
- Eye toggle (hidden sessions keep running), focus/maximise key, resizable panes,
  launch presets (Claude / Copilot / Codex) that type into the agent pane.
**Done when:** a worktree created with `git worktree add` in a shell shows up within
the refresh interval; hiding then showing a tile keeps its terminal state.

## Iteration 3 — Status detection  · status: done
- Local status server in main (localhost, random port, token).
- `scripts/fake-agent.sh` to simulate busy / waiting / idle output and hook calls,
  used by tests instead of real agents.
- Claude Code hook installer (user-level settings, with consent, no-op without
  `AGENTMOB_SESSION_ID`). Heuristic detector for other CLIs (pure, unit-tested).
- Status dots in sidebar + tile header; waiting sessions float/flash.
**Done when:** fake agent drives all three states for both the hook path and the
heuristic path in e2e; unit tests cover the heuristic edge cases.

## Iteration 4 — Diff tab  · status: done
- Diff | Preview tabs; Monaco diff of the worktree vs its base branch, file list,
  live refresh on file changes.
**Done when:** editing a file in the shell pane updates the diff within ~1 s.

## Iteration 5 — Preview tab  · status: done
- `WebContentsView` per visible session, partition `persist:agentmob-<id>`, browser bar
  (← → ⟳ URL, open in Chrome, DevTools), URL normalisation (pure, unit-tested).
- Link clicks in agent/shell panes → preview; Cmd/Ctrl+click → Chrome.
- Views dropped for hidden sessions.
- Main's `web-contents-created` handler keeps every webContents on the app's own URL
  (`keepOnAppUrl`). Preview views need their own policy there (registry of preview
  webContents ids) — never loosen the main window's check. Route xterm web-links
  through it too (the addon's default `window.open` is denied).
**Done when:** clicking a `http://localhost:<PORT>` link printed in the shell opens
it in that tile; two sessions keep separate cookies (e2e with a tiny local server).

## Iteration 6 — Pop-ups  · status: done
- `setWindowOpenHandler` + `createWindow` → pop-up as second panel under the main
  page, same partition, `window.opener` kept; max one, new replaces old; auto-collapse
  on `window.close()`.
**Done when:** an e2e fixture page opens a pop-up that `postMessage`s to its opener and
closes itself; the main page receives the message without reloading; a second pop-up
replaces the first; other sessions are unaffected.

## Iteration 7 — Pages and adaptive grid  · status: done
- "Tiles per page" setting (1–9, default 4), persisted; the page layout adapts to its
  tile count (rows of equal tiles, fuller rows first).
- Past the setting → more pages (no more hiding the least recently shown). Page tabs
  in the status bar, ⌘⇧[ / ⌘⇧] to switch, a dot on pages with a waiting session.
- Drag a tile header onto another tile (take its place) or a page tab (move there).
- Sessions on other pages stay mounted: terminals attached, previews kept.
- ⌘↵ focus mode keeps the rest alive and restores the same page.
**Done when:** with 1–5 tiles per page the grid shows the expected rows; a 6th open
session (per page 4) lands on page 2 and page 1's tiles keep their terminal output and
preview page; dragging a tile to page 2 moves it; ⌘↵ and back restores the page.

## Iteration 8 — End and remove sessions  · status: done
- Sidebar row menu: **End session** (stops both tmux panes; files, branch kept) and
  **Remove session…** (dialog with safety checks: uncommitted/untracked files,
  ignored files that would be lost, commits not on the base branch / not pushed).
- Remove options: worktree (default on, never `--force`), branch (default off, never
  when unmerged), preview storage (default off), save the agent scrollback first.
- The main checkout can be ended, never removed.
**Done when:** ending a session kills exactly its two tmux sessions; removing a clean
worktree deletes it and its sidebar row; a dirty or unmerged one is refused with the
reason shown; nothing is removed that the dialog didn't list.

## Iteration 9 — Feedback round 1  · status: done
Logo; focus follows the clicked session; clearer diff base; Stop / Delete wording
with a what-happens summary; branch-named, renamable sessions; worktree help;
New branch / Existing branch dialog. Details: docs/iterations/09-feedback-1.md.
**Done when:** each of the seven points has an e2e check or a screenshot that shows it.

## Iteration 10 — Feedback round 2  · status: done
A stopped session shows a hollow dot and "Stop agent & shell" is disabled; adding a
folder without git offers `git init` + a first commit. Details:
docs/iterations/10-feedback-2.md.
**Done when:** stopping twice isn't possible; a plain folder can be added (files
committed, empty commit, or cancelled with nothing changed) — e2e round2.spec.

## Iteration 11 — Feedback round 3  · status: done
Native dialogs show AgentMob's icon; "Remove from AgentMob…" on each repo (sessions
stopped, nothing deleted); History tab with the session's commits and their diffs.
Details: docs/iterations/11-feedback-3.md.
**Done when:** e2e round3.spec: the git-init box gets a non-empty icon; History lists
branch commits marked, shows each commit's files and diff, picks up a new commit;
removing a repo stops its panes, keeps worktree + branch, and re-adding restores it.

## Iteration 12 — Feedback round 4  · status: done
Resizable sidebar (drag its edge, arrow keys, double-click resets; remembered).
Details: docs/iterations/12-feedback-4.md.
**Done when:** e2e round4.spec: a long name cut at 240 px shows in full after dragging
to 560 px, the grid follows, the width survives a reload, clamps at 180, resets.

## Iteration 13 — Feedback round 5  · status: done
A waiting session you've seen stops pulsing (dot stays yellow) until its next wait.
Details: docs/iterations/13-feedback-5.md.
**Done when:** e2e round5.spec: waiting + not looked at pulses and is highlighted;
clicking into its tile stops both while the status stays waiting; looking away keeps
it quiet; its next wait pulses again; nothing counts while AgentMob isn't in front.

## Iteration 14 — Feedback round 6  · status: done
The agent chosen in the New session dialog starts right away (was only a label).
Tests can never start a real agent CLI. Details: docs/iterations/14-feedback-6.md.
**Done when:** e2e round6.spec: Copilot / Codex / Claude sessions show their (fake)
preset running in the agent pane without a click; Shell runs nothing.

## Iteration 15 — Feedback round 7  · status: done
A session with an agent opens on its agent pane alone; Shell and Preview are one click
away. Details: docs/iterations/15-feedback-7.md.
**Done when:** e2e round7.spec: an agent session shows only its agent pane (full tile
width), both chips open their pane; a link in the agent pane opens the preview; a
Shell session opens with all three.

## Iteration 16 — Feedback round 8  · status: done
Shift+Enter in a terminal = new line (ESC CR), not submit. Details:
docs/iterations/16-feedback-8.md.
**Done when:** e2e round8.spec: a raw-mode program in the pane receives `033 \r` for
Shift+Enter and `\r` for Enter.

## Iteration 17 — Custom agents and Claude Code accounts  · status: done
Agents settings dialog (name, command); Claude Code accounts via `CLAUDE_CONFIG_DIR`
(work / personal), with the status hook installed per account. Details:
docs/iterations/17-agents-accounts.md.
**Done when:** e2e round9.spec: built-ins listed and kept; an agent and a Claude
account added and saved; bad folders / duplicate names refused; the account's hook
goes into its own folder (0700) after consent; a session with the account gets
`CLAUDE_CONFIG_DIR` and its hook drives the status; custom commands never run under
test; removing an agent keeps its sessions.

## Iteration 18 — Account sign-in and folding repos  · status: done
Sign a Claude Code account in and out from the Agents dialog (`claude auth …` with the
account's `CLAUDE_CONFIG_DIR`); fold a repo in the sidebar. Recorded after the fact:
docs/iterations/18-signin-fold.md.
**Done when:** e2e round9.spec: an account signs in from the dialog (state signed-out →
signed-in, credentials in its own folder, another account untouched) and signs out
again; a repo folds to a summary line with its session count, "+ Session" still
reachable, and stays folded after a reload.

## Iteration 19 — Extra terminals  · status: done
More than one terminal per session: a server next to its client, a frontend next to its
backend. Details: docs/iterations/19-extra-terminals.md.
**Done when:** e2e round10.spec: "+" adds a terminal beside the shell and focuses it;
each runs its own command; the list survives a reload (read from tmux); "✕" and `exit`
close one and kill its tmux session; the lowest free number is reused; at most 6;
Ending the session stops them all.

## Iteration 20 — Packaging a Mac app  · status: done
`npm run package` builds AgentMob.app (+ .dmg, .zip), signed with a Developer ID and
notarised through a Keychain profile, or ad-hoc with `--unsigned`. Details:
docs/iterations/20-packaging.md.
**Done when:** `npm run check:package` passes on an unsigned build: fuses set, licence
files and notices in the bundle, node-pty unpacked, signature valid; launched with a
temp home, profile and tmux folder and launchd's PATH, a session's shell runs a command
and the login shell's PATH reaches tmux. README explains building it yourself and
signing.

## Iteration 21 — Steady diff, Files tab  · status: done
The Diff tab keeps its scroll while files change; a Files tab finds a worktree file by
typing part of its name and opens it in vim. Details: docs/iterations/21-files-tab.md.
**Done when:** e2e round11.spec: a diff scrolled down stays put when another file
changes and when the file itself grows (fails without the fix); typing suggests files
best-first, ↑/↓ select, Enter opens vim on it; edits saved from vim reach the file and
no swap file appears in the worktree; picking another file with unsaved changes asks;
ignored files and paths outside the worktree can't be opened; vim survives a reload and
`:q` brings back the focused search box.

## Planned (not scheduled) — per-repo coordinator
An agent per repo, woken by finished / asked-question triggers, drafting replies the
user approves (auto mode optional). Decisions and scope: docs/plans/coordinator.md.

## Later (not scheduled)
Preview cookie encryption (fuse + first-run note) · renderer on an `app://` protocol
(then the file-privileges fuse off) · `npm audit` picomatch ReDoS in dev
tooling (re-check when a fixed version ships) · pty output flow control
(pause node-pty when the renderer falls behind) · "Uninstall status hook" button
(`uninstallHooks` exists) · nicer rendering of new files in the Diff tab · show OSC 8 link targets on hover ·
rename / maximise extra terminals, show their running command, ⌘T for a new one · downloads from previews (blocked for now) · Notifications for waiting sessions · PR/CI status via `gh` · bulk cleanup of
ended sessions · "Reveal in Finder" for saved terminal history · command palette · ⌘P to focus the Files search · open a Diff-tab file in vim · Copilot CLI hooks if supported.
