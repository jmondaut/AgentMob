# AgentMob — Product spec

Status: decisions agreed with the user on 2026-11-18. Change only with the user's OK,
and record the change at the bottom.

## 1. Purpose
Run 3–4 Claude Code sessions and 2–3 GitHub Copilot CLI sessions (and others such as
Codex) in parallel, each on its own git worktree, from one window — without losing
track of which one needs attention.

## 2. Model: terminal-first
- A session is **a real shell in a worktree**, not a wrapped agent process.
- The user can type anything: `make install`, `claude --worktree …`, `copilot`, tests…
- "Launch Claude / Copilot / Codex" buttons are **presets that type a command into
  the agent pane's shell**. They are sugar, not the model.
- Agents are never required to be launched by AgentMob for the session to work.
- **Agents are configurable** (status bar → "Agents…"): name + command; Claude Code,
  Copilot and Codex are built in (editable, not removable). A **Claude Code account**
  is a Claude agent with its own folder (`CLAUDE_CONFIG_DIR`, inside the home folder,
  named `.claude…` / `claude…`):
  its preset types `CLAUDE_CONFIG_DIR='<folder>' <command>`, so work and personal
  accounts run side by side; its status hook is installed in that folder's
  settings.json from the dialog (consent asked by main). The dialog also **signs the
  account in and out**: main runs `claude auth status|login|logout` with
  `CLAUDE_CONFIG_DIR` set to the account's folder (resolved from the agent id inside
  the home folder, created 0700, its name still checked after following links; only the
  `claude` program itself — bare name or an absolute path ending in `/claude` — is supported), so the
  login lands in that folder. AgentMob never sees a credential; sign-in and sign-out each
  ask first (native dialog from main, naming the account and its folder).
  Removing an agent never removes sessions.

## 3. Layout (from the user's sketch)
```
┌ AgentMob ───────────────────────────────────────────────────────────────┐
│ Sidebar             │ ┌ Session 1 – Claude Code – <branch> ┐ ┌ Session 2 … ┐ │
│ ● Session 1 Claude 👁 │ │ ┌ Agent pane ┐ ┌ [Diff|Preview] ──┐ │ │             │ │
│ ● Session 2 Claude 👁 │ │ │            │ │ ← → ⟳ [url] ⧉ ⚙ │ │ │             │ │
│ ◐ Session 3 Copilot👁 │ │ └────────────┘ │                  │ │ │             │ │
│ ○ Session 4 Claude 👁 │ │ ┌ Shell pane ┐ │                  │ │ │             │ │
│ ● Session 5 Codex  ⊘ │ │ └────────────┘ └──────────────────┘ │ │             │ │
│                     │ └─────────────────────────────────────┘ └─────────────┘ │
│                     │ ┌ Session 3 … ┐ ┌ Session 4 … ┐                         │
└─────────────────────────────────────────────────────────────────────────────┘
```
- **Sidebar**: one row per session — status dot, name, agent, eye toggle, and where
  its files live (the repo folder or its worktree folder).
  Eye on = tile shown in the grid. Eye off = hidden, keeps running.
  A **repo folds** (click its name or ▾/▸) to one line — its first session's status dot
  and the session count; "+ Session" stays reachable. Remembered across launches.
  Sessions waiting for input float to the top / flash, especially when hidden.
  Once seen — you're in its tile (clicked or typing), on screen, with AgentMob in
  front — the pulse, highlight and page-tab dot stop; the dot stays yellow while it
  waits. Its next wait asks for attention again.
  Resizable: drag its right edge (or ←/→ on the focused edge), 180–640 px and at most
  60% of the window, remembered; double-click resets to 240 px.
- **Grid**: open sessions as tiles, in **pages**. "Tiles per page" is a setting
  (1–9, default 4). A page's layout grows with its tile count: 1 = full, 2 = side by
  side, 3 = 2 + 1, 4 = 2×2, 5 = 3 + 2, … 9 = 3×3 (fuller rows first, each row's tiles
  share its width). Past the setting, tiles go on the next page. Sessions on other
  pages keep running (terminals attached, previews loaded); page tabs show which
  page has a session waiting. Tiles are reordered by dragging a tile's header onto
  another tile or onto a page tab. Each tile:
  - header: `<name> · <agent>` + the branch when the name differs + `:<PORT>`. The
    name defaults to the branch (folder name when detached) and can be renamed.
  - **agent pane** (large) and **shell pane** (small) stacked on the left,
    both opened in the session's worktree
  - **preview pane** on the right
  - panes resizable / collapsible inside the tile. A session with an agent opens on
    the agent pane alone (Shell and Preview hidden, one click on their header chips;
    a link clicked in a terminal still opens the preview); a Shell session opens with
    all three
  - **extra terminals**: the shell area is a row of terminals, each with a title bar.
    "+" next to the Shell label adds one (a plain shell in the worktree, up to 6, focused);
    "✕" on its bar kills it and whatever runs in it; `exit` closes it too. For a
    server next to its client, a frontend next to its backend. They are tmux
    sessions, so they survive closing the app; End / Remove stop them too.
- **Focus mode**: one key maximises a tile to the whole grid area, same key restores
  the page as it was. Nothing else is stopped or reloaded meanwhile.

## 4. Status detection
States: `busy`, `waiting` (needs input), `idle`, `unknown`, and `stopped` when neither
pane is running (Stop is then disabled).
- **Claude Code**: hooks. AgentMob sets `AGENTMOB_SESSION_ID` and
  `AGENTMOB_STATUS_URL` in each pane's environment. A user-level Claude Code hook
  (installed by AgentMob with consent, no-op when the env var is absent) posts the
  state to the local status server:
  `UserPromptSubmit`/`PreToolUse` → busy, `Notification` → waiting, `Stop` → idle.
- **Copilot CLI / Codex / others**: hooks if the CLI supports them (check the installed
  version), otherwise a heuristic: output quiet for N seconds + last line looks like a
  prompt → waiting; streaming output → busy.
- No LLM-based classification.

## 5. Sessions & worktrees
- Adding a folder that isn't a git repository offers, in a native dialog, to run
  `git init` with a first commit (of the current files, or empty); cancel changes nothing.
- A repo can be removed from AgentMob (repo ⋯ menu, native confirm): its sessions are
  stopped (terminal history saved first by default) and leave the sidebar; nothing on
  disk changes, and adding the folder again brings its sessions back.
- Sidebar is built from `git worktree list --porcelain` of each added repo, refreshed
  periodically and on focus. Worktrees created outside AgentMob appear automatically.
- The agent picked in the New session dialog starts right away in the agent pane (its
  preset, as if its button were clicked); "Shell" starts nothing.
- Creating a session makes a new worktree folder for a new branch or for an existing
  branch not checked out anywhere; existing worktrees are already in the sidebar
  and are opened from there (or from the dialog's "Already have a folder?" list).
- Every pane is a tmux session on the `agentmob` socket:
  `tmux -L agentmob new-session -A -s agentmob-<sessionId>-<agent|shell|term-N> -c <worktree>`
  with an AgentMob tmux config (status bar off, prefix that doesn't clash with the
  user's own tmux).
- Each session gets a dev-server port: `PORT = 3100 + 100 × slot`, exported in both panes.
- Stopping a session ("Stop agent & shell") ends its tmux panes, nothing else.
  Deleting a session ("Delete session…") removes its worktree folder after showing
  what would be lost; optionally the branch (if merged) and the browser storage.

## 6. Preview pane
- Tabs at the top: **Diff | History | Files | Preview**. Switching hides, never destroys.
- **Diff**: `git diff` of the worktree against its base branch, Monaco diff editor,
  refreshed live when files change — without moving the view: the file being read
  keeps its scroll position while the agent writes.
- **Files**: not a tree, not an IDE. A search box: typing part of a file name suggests
  matching worktree files (tracked, or new and not ignored), ↑/↓ choose, Enter opens
  the file in **vim** in a terminal under the box, to read and edit it. Picking another
  file while vim is open switches file there (unsaved changes ask first); quitting vim
  brings the search box back. vim runs in tmux like every pane.
- **History**: read-only `git log` of the worktree's HEAD (latest 300), commits made on
  the branch since it left its base highlighted; a commit shows its message, author,
  date, files and a Monaco diff of each against its first parent. Live.
- **Preview**: embedded Chromium (`WebContentsView`) with a browser bar:
  ← → ⟳, editable URL field, "open in Chrome", DevTools.
  - Pasting any URL loads it; `localhost:3200` → `http://localhost:3200`.
  - Browsing never affects the agent or shell panes.
- **Shift+Enter** in a terminal sends ESC CR (Option+Enter), which Claude Code reads as
  "new line" instead of "submit" — like its `/terminal-setup` does for iTerm2 / VS Code.
- **Links in the agent or shell pane**: click → open in this tile's Preview and switch
  to the Preview tab. Cmd/Ctrl+click → open in the real Chrome. Covers plain-text URLs
  and OSC 8 hyperlinks.
- **Sign-ins**: each session has its own sandbox — partition
  `persist:agentmob-<sessionId>`. Cleared when the worktree/session is removed.
- **Pop-ups**:
  - Allowed, **max one per session**. A new pop-up **replaces** the open one
    (flash the panel so it's noticed).
  - Shown **inside the preview as a second panel**, stacked under the main page with a
    draggable divider. Header: read-only URL + close button.
  - Created through `setWindowOpenHandler` + `createWindow` so the pop-up keeps its
    `window.opener` link and shares the session's sandbox — sign-in flows can finish
    and update the main page, which is never closed or reloaded in between.
  - When the pop-up closes itself, the panel collapses.
  - Pop-ups never block or affect other sessions.
- Only visible tiles keep a live web view; hidden sessions drop theirs.

## 7. Out of scope (for now)
Built-in commit/push/merge/PR UI (use the shell, `lazygit`, `gh`), auto-accepting
agent prompts, AI-generated names, A/B agent pairs, kanban, MCP server / external API,
Windows/Linux support.

## 8. Platform
macOS on Apple Silicon (13+). Node via nvm. tmux available.
- Distributed as a packaged `AgentMob.app` (electron-builder: `.dmg` + `.zip`), signed
  with the owner's Developer ID and notarised; anyone can build an ad-hoc-signed copy
  (`npm run package -- --unsigned`). Intel builds with `--x64`, untested.
- Opened from Finder, the app adopts the login shell's PATH once at start (3 s cap).
- One instance per profile; dev and packaged builds share the profile and tmux server.
- Electron fuses: no run-as-node, no `NODE_OPTIONS`, no `--inspect`; asar integrity on.
- About AgentMob shows the AGPL notice; the app carries `LICENSE` and
  `THIRD_PARTY_NOTICES.txt`.

## 9. Licensing
- AgentMob is **AGPL-3.0-only** (`LICENSE`). Free to use and modify; distributed or
  hosted modifications must stay open. Dependencies are all MIT-compatible.
- **No outside code is merged yet.** Issues and feedback only, until the contribution
  terms are settled (DCO vs CLA; a CLA keeps the option to relicense later, a DCO
  doesn't). Draft terms: DCO sign-off (`git commit -s`), see `CONTRIBUTING.md`.
- Integrations, closed-source ones included, are **separate endpoints** AgentMob
  connects to over a defined protocol (HTTP / socket / stdio / MCP), never code loaded
  into the AgentMob process (see `CONTRIBUTING.md`).
- Keep "AgentMob" as a trademark of the owner; forks need another name.
- Revisit (possibly more permissive) if there is demand; decide DCO vs CLA before the
  first outside PR is merged.

## Change log
- 2026-11-18 — initial spec from the design conversation.
- 2026-11-18 — user: configurable tiles per page, progressive layout, pages instead of
  hiding past 4, drag to reorder; focus mode keeps every other tile alive (iter 7).
- 2026-11-18 — user: End / Remove session from the UI, losing nothing by default
  (iter 8).
- 2026-11-18 — user feedback (iter 9): sessions named after their branch and
  renamable; New branch / Existing branch; Stop vs Delete wording; worktree help.
- 2026-11-18 — user feedback (iter 10): a stopped session shows it and can't be
  stopped again; non-git folders can be initialised when added.
- 2026-11-19 — user feedback (iter 11): native dialogs show AgentMob's icon; repos can
  be removed from AgentMob; History tab for commits.
- 2026-11-19 — user feedback (iter 12): the sidebar is resizable.
- 2026-11-19 — user feedback (iter 13): a waiting session stops pulsing once seen.
- 2026-11-19 — user feedback (iter 14): the agent chosen for a new session starts.
- 2026-11-19 — user feedback (iter 15): agent sessions open on the agent pane alone.
- 2026-11-19 — user feedback (iter 16): Shift+Enter makes a new line in agents.
- 2026-11-19 — user (iter 17): configurable agents (settings dialog) and Claude Code
  accounts via CLAUDE_CONFIG_DIR, with per-account status hooks.
- 2026-11-19 — user: licensing decided: AGPL-3.0-only, DCO for contributions,
  integrations stay separate endpoints (section 9).
- 2026-11-19 — user: several terminals per session (extra terminals beside the shell,
  "+" to add, "✕" to kill); UX chosen by the assistant, see iteration 19.
- 2026-11-19 — (iter 18, recorded afterwards) Claude Code account sign-in / sign-out
  from the Agents dialog; repos fold in the sidebar.
- 2026-11-20 — user: future plan, not scheduled: a per-repo coordinator (agent chosen
  freely by the user, event-driven, replies approved by default, optional auto mode,
  phases 1–2 only). Decisions in docs/plans/coordinator.md.
- 2026-11-22 — user: a signed, notarised `.app` (they have a Developer ID) and README
  instructions for building it yourself; Windows/Linux stay out of scope. Details in
  iteration 20.
- 2026-11-22 — publishing audit: git run by AgentMob ignores a repo's `core.fsmonitor`,
  `ext::` remotes and `log.showSignature`; adding a repo whose own config names programs
  git runs while polling (filters…) asks first; deleting ignored files is confirmed
  natively by main;
  SECURITY.md added (private reporting, trust model, known limits).
- 2026-12-07 — user (iter 21): the Diff tab no longer jumps to the top on refresh; a
  Files tab finds a file by name (suggestions, ↑/↓, Enter) and opens it in vim.
