# Iteration 17 — Custom agents and Claude Code accounts

## The user's request
- "For now we are constrained to built-in agents, we need to think how to configure
  additional freely." → chose: **a settings dialog** (over a config file).
- "Having multiple Claude Code accounts … your version for personal use, and your
  version for work/business use, we can configure them easily and helping you to
  create this configuration with login [and] hooks included." (Pasted: Claude Code
  keeps login, settings, history and MCP config in `CLAUDE_CONFIG_DIR`, default
  `~/.claude`; one folder per account.)

## Plan
- **Model.** `AgentConfig { id, name, command, kind: "claude" | "other",
  claudeConfigDir: string | null, builtin }`, in `AppState.agents`, persisted in
  state.json. Seeded: Claude Code (`claude`), Copilot (`copilot`), Codex (`codex`).
  Built-ins can be renamed / re-commanded, not deleted. `Session.agent` is an agent id
  (`"shell"` reserved = no agent).
- **Accounts.** A Claude Code account = a `kind: "claude"` agent with a config folder
  (e.g. `~/.claude-work`). Its preset types
  `CLAUDE_CONFIG_DIR='<folder>' <command>`, so the variable only applies to that
  agent (as in the user's notes). The first session in a new folder asks to sign in
  (Claude Code's own onboarding / `/login`).
- **Status hook per account.** The Agents dialog shows, per Claude agent, whether
  AgentMob's status hook is in that folder's `settings.json`, with "Install status
  hook…" (native consent dialog in main; creates the folder 0700 if missing). Status
  for any `kind: "claude"` agent comes from the hook when it reports, else the
  heuristic.
- **Dialog.** Status bar → "Agents…": rows (name, command, account folder for Claude
  agents, hook status), "+ Add agent", "+ Add Claude Code account", delete for custom
  ones, Save / Cancel. Agents appear in the New session dialog and as tile buttons.
- **Validation (main).** ids are slugs; names 1–40 chars; commands 1–500 chars, one
  line, no control characters; ≤ 20 agents; account folders: `~` expanded, absolute,
  inside the home folder, not the home folder itself, no `..`. Hook install only for
  a folder that belongs to a saved agent (main resolves it from the agent id).
- **Tests never start a real CLI.** On the e2e socket every agent's command is
  replaced (override or harmless echo); only the `CLAUDE_CONFIG_DIR=` prefix stays,
  so tests can check the account folder reaches the agent. e2e sets
  `AGENTMOB_HOME_DIR` so "inside the home folder" and `~` mean a temp folder.
- **Stored sessions** with an id that's no longer configured are kept (label
  "<id> (removed)", heuristic status) — never dropped.

## Decisions (not in spec)
- Built-in agents can't be deleted (they're the safe defaults); everything else can.
- Changing an agent never touches running sessions; the next launch uses the new
  command.
- Commands now come from the user (via the renderer) instead of a fixed allowlist.
  The renderer can already type into every terminal, so this grants nothing new;
  main still validates them and they're only ever typed into the agent pane's shell.

## Friction
- The dialog first fixed a new agent's id when the row was added ("New agent" →
  `new-agent`), so renaming it kept the old id: new rows now take their id from the
  name they're saved with (caught by round9.spec).
- `preview.spec`'s terminal-link click was flaky under a slow full run (the click came
  before xterm detected the hovered link): `clickLinkRow()` moved to `e2e/helpers.ts`
  and now waits for xterm's pointer cursor first.

- verify's guard on the real `~/.claude/settings.json` failed on a write by the user's
  own Claude Code (a setting changed in a running session, no test path in the file).
  The guard now fails only when the file points at a test folder; otherwise it warns.

## Security review
0 critical/high. Fixed:
- medium: account folders could hold control characters (typed into the shell, shown
  in the consent dialog) → refused, like commands;
- medium: an account folder could be any folder in home (`~/.ssh`…) or a symlink out of
  it → its name must start with `.claude` / `claude`; before the hook install main
  resolves symlinks, refuses a non-folder or a target outside home, and the consent
  dialog warns when an existing folder doesn't look like Claude Code's;
- low: a file / broken link at the folder path → a clear message.
- Accepted: `VAR=value cmd` needs a POSIX-style shell (zsh, bash; fish ≥ 3.1).

## Verifier notes
- Signing in to a new account is Claude Code's own first-run flow (`/login`); AgentMob
  explains it in the dialog and the consent box but has no login feature of its own.
- No e2e loads an old-format state.json end to end (unit tests cover `loadAgents`).

## Result
- Shipped: `AgentConfig` in AppState/state.json; `core/presets.ts` (validation, account
  folders, launch command, test stand-ins — unit tests); per-account hook IPC; Agents
  dialog; dialog / tile / sidebar from the configured list; status by agent kind;
  e2e `round9.spec.ts` (7 tests).
- Deferred: the dialog shows a saved folder as an absolute path (not `~/…`).
- Harness changes: `AGENTMOB_HOME_DIR` (dev/test) — e2e account folders live in a
  temp home; `clickLinkRow()` shared helper.
