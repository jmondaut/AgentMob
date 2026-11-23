# AgentMob

Run several coding-agent CLIs (Claude Code, Copilot CLI, Codex…) side by side on
separate git worktrees — each with its own shell, status, diff and browser preview.

## Run it
AgentMob runs on **macOS** (13 or later; built and tested on Apple Silicon). You need
Node ≥ 24, `git` (Xcode Command Line Tools: `xcode-select --install`) and `tmux`
(`brew install tmux`).

From source, with hot reload:
```bash
git clone https://github.com/jmondaut/AgentMob.git
cd AgentMob
npm install
npm run dev
```
Or build the app once and put it in Applications: see [Build the app yourself](#build-the-app-yourself).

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

## Build the app yourself
AgentMob is open source, so you can build your own copy. It has to be built **on a
Mac**: a Mac app can't be made on Windows or Linux.

```bash
npm ci
npm run package -- --unsigned
```

This makes `release/mac-arm64/AgentMob.app` plus a `.dmg` and a `.zip` in `release/`
(named `…-unsigned`). Drag the app to Applications. Add `--dir` to make only the app,
which is much quicker. The build is signed "ad hoc" (no Apple account needed):
it opens normally on the Mac that built it. On another Mac, macOS blocks it the first
time; right-click it → **Open**, or allow it in System Settings → Privacy & Security.

- **Intel Mac:** `npm run package -- --unsigned --x64` (makes `release/mac/AgentMob.app`;
  not tested on Intel yet).
- **Check a build:** `npm run check:package` inspects the bundle and launches it in a
  throwaway profile, home folder and tmux server (your sessions are never touched),
  then runs a command in a session's shell.
- Opened from Finder, the app reads `PATH` from your login shell once (3 s at most), so
  agent CLIs installed with Homebrew, nvm, mise… are found. Your shell's rc files see
  `AGENTMOB_RESOLVING_ENVIRONMENT=1` and can skip slow work.
- The packaged app and `npm run dev` share the same profile and tmux server, so your
  sessions carry over. Only one of them runs at a time; opening a second one brings
  the first to the front.

### Windows and Linux
Not supported yet. AgentMob keeps every agent alive in tmux, which doesn't exist on
Windows, and parts of it assume macOS (where it looks for tools, how links open in
Chrome). Linux is closer but untested. Both are out of scope for now (SPEC §7).

### Package a signed app (Apple Developer ID)
To share builds that open on any Mac without a warning, sign them with a Developer ID
certificate and have Apple notarise them. One-time setup:

1. In Xcode › Settings › Accounts, select your team → **Manage Certificates** → **+** →
   **Developer ID Application**. Check it's there:
   ```bash
   security find-identity -v -p codesigning
   ```
2. Create an app-specific password at [account.apple.com](https://account.apple.com)
   (Sign-In and Security → App-Specific Passwords), then store it in your Keychain as a
   notarytool profile (it asks for the password; nothing is written to a file):
   ```bash
   xcrun notarytool store-credentials agentmob-notary --apple-id <your Apple ID> --team-id <your team ID>
   ```

Then build, sign and notarise in one go:
```bash
APPLE_KEYCHAIN_PROFILE=agentmob-notary npm run package
```

`npm run package` uses the Developer ID certificate from your Keychain and stops if
there's none. Without `APPLE_KEYCHAIN_PROFILE` it signs but doesn't notarise. An App
Store Connect API key works too (`APPLE_API_KEY`, `APPLE_API_KEY_ID`,
`APPLE_API_ISSUER`). Notarising takes a few minutes; `npm run check:package` then also
checks that Gatekeeper accepts the app and that the ticket is stapled.

## Develop
`npm run verify` runs everything (typecheck, lint, security scan, hook self-test,
unit, dev launch, build, Electron e2e). Tests never touch your tmux server, repos,
`~/.claude` or a real agent.

- Product spec: [docs/SPEC.md](docs/SPEC.md)
- Roadmap and per-iteration notes: [docs/ROADMAP.md](docs/ROADMAP.md),
  [docs/iterations/](docs/iterations/)
- How it's built (the Claude Code harness): [docs/HARNESS.md](docs/HARNESS.md)

## Security
Agents and shells run with your user permissions, as in any terminal. Only add
repositories you trust: AgentMob runs git on them every few seconds, and asks first when
a repository's own git settings name programs to run. Sites you sign in to inside a
preview keep their cookies unencrypted in AgentMob's profile. The
full picture, and how to report a vulnerability privately: [SECURITY.md](SECURITY.md).

## License
Copyright (C) 2026 the AgentMob authors.

AgentMob is free software: you can redistribute it and/or modify it under the terms of
the [GNU Affero General Public License v3.0 only](LICENSE) (AGPL-3.0-only). It comes
with ABSOLUTELY NO WARRANTY. See [CONTRIBUTING.md](CONTRIBUTING.md) for contributions
and the name.

### Third-party software
AgentMob includes these open-source packages. Their code is part of the built app, and
each keeps its own license. A packaged app carries every license text in
`AgentMob.app/Contents/Resources/THIRD_PARTY_NOTICES.txt` (from source: each package
under `node_modules/`); **AgentMob → About AgentMob** shows the notice.

| Package | Used for | License |
|---|---|---|
| [xterm.js](https://github.com/xtermjs/xterm.js) (`@xterm/xterm`, `addon-fit`, `addon-web-links`) | Terminal panes | MIT |
| [Monaco Editor](https://github.com/microsoft/monaco-editor) | Diff view | MIT (its own bundled parts: `ThirdPartyNotices.txt` in the package) |
| [DOMPurify](https://github.com/cure53/DOMPurify), [marked](https://github.com/markedjs/marked) | Used inside Monaco | MPL-2.0 or Apache-2.0; MIT |
| [node-pty](https://github.com/microsoft/node-pty) | Pseudo-terminals | MIT |
| [React](https://react.dev/) (`react`, `react-dom`) | User interface | MIT |
| [Electron](https://www.electronjs.org/) | App runtime | MIT (Chromium and its components carry their own licenses, shipped with Electron) |

AgentMob doesn't include these. It runs the copies installed on your machine, as
separate programs:

- [tmux](https://github.com/tmux/tmux) (ISC) and [git](https://git-scm.com/) (GPL-2.0)
  are required.
- The coding-agent CLIs you run in it (Claude Code, GitHub Copilot CLI, Codex, …) are
  installed separately and used under their own terms.
