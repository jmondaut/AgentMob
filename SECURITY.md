# Security policy

## Reporting a vulnerability
Please **don't open a public issue** for a security problem. Use GitHub's private
reporting instead: [report a vulnerability](https://github.com/jmondaut/AgentMob/security/advisories/new)
(the repository's **Security** tab → **Report a vulnerability**).
Include what you found, how to reproduce it, and the AgentMob version (About AgentMob).
You'll get an answer as soon as possible; fixes go into the next release.

Only the latest release is supported.

## How AgentMob is built to be safe
- **The window and previews are locked down.** Every Electron window and web view runs
  sandboxed with context isolation, no Node.js and web security on. The app's page only
  reaches the main process through a small typed API, and the main process checks every
  request comes from that page and validates every value.
- **Each preview is its own browser profile** (cookies, storage), with no access to the
  app, your files or other sessions. Pop-ups share their opener's profile.
- **Links open in a browser only if they're `http:` or `https:`.**
- **The status server** (agents report "busy / waiting") listens on `127.0.0.1` only,
  requires a random token, and rejects browser requests (Origin and Host checks).
- **Nothing is deleted without a check.** Deleting a session stashes uncommitted work,
  never forces `git worktree remove` or `git branch -D`, and macOS asks again before
  ignored files (like `.env`) are deleted.
- **Packaged builds** disable Electron's run-as-node, `NODE_OPTIONS` and `--inspect`
  switches and verify the app archive's integrity; release builds are signed and
  notarised.

## What AgentMob trusts, and known limitations
- **Agents run as you.** Claude Code, Copilot CLI, Codex and the shells next to them
  have your full user permissions, exactly as in a terminal. AgentMob doesn't sandbox
  them.
- **Treat a repository like code you run.** AgentMob runs git on a repository every few
  seconds once it's added. Its git calls ignore `core.fsmonitor`, `ext::` remotes and
  `log.showSignature`, and adding a repository whose own `.git/config` names programs
  git runs during that polling (filters, an fsmonitor program, fetch-time programs)
  shows them and asks first. Its hooks, SSH, credential and signing settings still run
  when you (or a new session) commit, fetch or check out, as when you run git yourself,
  and the shells in a session run whatever your prompt runs.
- **Preview cookies aren't encrypted on disk.** Sites you sign in to inside a preview
  keep their cookies in AgentMob's profile folder
  (`~/Library/Application Support/AgentMob/Partitions/`), readable by programs running
  as you.
- **The Claude Code status hook** is only installed when you accept it; AgentMob backs
  up `~/.claude/settings.json` first and only ever adds or removes its own entries.
- **Session status can be spoofed from inside a session.** Any program in a session's
  panes can report that session as busy, waiting or idle. That changes the status dot only.
- **Opened from Finder, AgentMob reads `PATH` from your login shell** to find your tools
  (folders others can write to are skipped).
