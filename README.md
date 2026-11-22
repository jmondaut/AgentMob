# AgentMob

Run several coding-agent CLIs (Claude Code, Copilot CLI, Codex…) side by side on
separate git worktrees — each with its own shell, status, diff and browser preview.

## Run it
```bash
npm install
npm run dev
```
macOS (Apple Silicon), Node ≥ 24, `tmux` and `git` on the machine.

## Use it
- **+ Add repo** → pick a git repository. Its worktrees (including ones made with
  `git worktree add` or `claude --worktree`) appear in the sidebar, hidden.
- **+ Session** → a new folder (worktree) next to the repo in `<repo>-worktrees/`, for a
  new branch or an existing one; pick the agent. Existing folders are listed to open. The eye opens or hides a tile (hidden keeps running).
- Each tile: agent pane (top) + shell pane, both real shells in the worktree with
  `PORT` (3100 + 100 × slot) and `AGENTMOB_SESSION_ID` set. Panes live in tmux
  (`tmux -L agentmob`), so quitting AgentMob never stops an agent.
- **Claude / Copilot / Codex** buttons type the CLI's command into the agent pane.
- **Pages:** "Tiles per page" (1–9, default 4) in the status bar. The grid grows as
  you open sessions (1, 2, 2+1, 2×2, 3+2…); past the setting they go on page 2, 3…
  (tabs in the status bar, ⌘⇧[ / ⌘⇧]). Every open session keeps running, preview
  included. Drag a tile by its header onto another tile or a page tab to reorder.
- **⌘↵** maximises the focused tile (the others keep running); same key restores.
  Dividers are draggable.
- Sessions are named after their branch; double-click a name (or ⋯ → Rename) to
  rename it. The line under it says where its files live. **?** explains worktrees.
- **⋯ on a sidebar row → Stop agent & shell…** ends its programs (folder kept), or
  **Delete session…** shows what's at stake (uncommitted, untracked and ignored
  files, unmerged / unpushed commits) and removes the worktree without losing
  anything you didn't tick: changes are stashed, the branch is kept unless merged and
  asked for, terminal history can be saved to a file.
- Status dots: green busy · amber waiting (floats to the top, flashes when hidden) ·
  grey idle. Claude Code reports through a hook AgentMob offers to install (it asks
  first, keeps a backup of `~/.claude/settings.json`); other CLIs use a heuristic.
- **Diff** tab: the worktree vs its base branch, live. **Preview** tab: a sandboxed
  browser per session (own cookies); click a URL in a pane to open it there,
  ⌘-click for Chrome. Pop-ups open in a panel under the page.

## Develop
`npm run verify` runs everything (typecheck, lint, security scan, hook self-test,
unit, dev launch, build, Electron e2e). Tests never touch your tmux server, repos,
`~/.claude` or a real agent.

- Product spec: [docs/SPEC.md](docs/SPEC.md)
- Roadmap and per-iteration notes: [docs/ROADMAP.md](docs/ROADMAP.md),
  [docs/iterations/](docs/iterations/)
- How it's built (the Claude Code harness): [docs/HARNESS.md](docs/HARNESS.md)

## License
AgentMob is licensed under the [GNU Affero General Public License v3.0 only](LICENSE)
(AGPL-3.0-only). See [CONTRIBUTING.md](CONTRIBUTING.md) for contributions and the name.

### Third-party software
AgentMob includes these open-source packages. Their code is part of the built app, and
each keeps its own license (the full texts are in each package under `node_modules/`):

| Package | Used for | License |
|---|---|---|
| [xterm.js](https://github.com/xtermjs/xterm.js) (`@xterm/xterm`, `addon-fit`, `addon-web-links`) | Terminal panes | MIT |
| [Monaco Editor](https://github.com/microsoft/monaco-editor) | Diff view | MIT (its own bundled parts: `ThirdPartyNotices.txt` in the package) |
| [node-pty](https://github.com/microsoft/node-pty) | Pseudo-terminals | MIT |
| [React](https://react.dev/) (`react`, `react-dom`) | User interface | MIT |
| [Electron](https://www.electronjs.org/) | App runtime | MIT (Chromium and its components carry their own licenses, shipped with Electron) |

AgentMob doesn't include these. It runs the copies installed on your machine, as
separate programs:

- [tmux](https://github.com/tmux/tmux) (ISC) and [git](https://git-scm.com/) (GPL-2.0)
  are required.
- The coding-agent CLIs you run in it (Claude Code, GitHub Copilot CLI, Codex, …) are
  installed separately and used under their own terms.
