# Iteration 21 — Steady diff, Files tab

## The user's request
"The diff file is constantly getting back to the top, maybe for a refresh of the tree
a read or something else. This is annoying when checking up on a diff while the agent
is working."

"I need a very simple file explorer in the preview, not with a tree, but autocompletion
beginning to type the name of the file, I don't want to rebuild a full IDE […] I can use
up and down arrow to select and open one file to review it, opening with vim and I can
edit it from there."

## Root cause (diff jumping to the top)
`DiffService` pushes a new summary on *any* write in the worktree (60 ms debounce).
`DiffView` then bumped `revision`, fetched the selected file again and stored the new
object even when its text was identical; `useMonacoDiff` replaced both Monaco models
on every new object, and a new model starts at line 1. Reproduced by e2e (scrolled to
line 55 → back to line 1 after `echo other > other.txt`).

Fix, two layers: an identical refetch keeps the previous object (the editor isn't
touched at all); a real change to the *same* file swaps the models but saves and
restores Monaco's view state (scroll + cursor) around it.

## Plan
- Pure modules + unit tests: `shared/fileMatch.ts` (ranking), `main/core/files.ts`
  (`git ls-files` parsing, offerable paths, vim command and `:edit` line),
  `core/tmux.ts` `vimCommandArgs`, `core/validate.ts` (pane `files`).
- Main: `files.ts` (`FileBrowser`: list / open / kill), IPC `files:list`, `files:open`,
  `terminals.ts` (no attach-creates for `files`), `removal.ts` (End stops vim).
- Renderer: `FilesView.tsx`, a fourth tab in `PreviewPane`; `DiffView` + `useMonacoDiff`.
- E2E: `round11.spec.ts` (see ROADMAP).

## Decisions (not in spec)
- **vim inside the Files tab, not in the shell pane.** The shell may be busy (a dev
  server); a terminal of its own under the search box keeps "find → read → edit" in one
  place. It is a tmux session `agentmob-<id>-files` whose command *is* vim: it exists
  only while vim runs, so `:q` ends it and the tab shows the search box again. It
  survives an app restart like every pane.
- **The search box stays above vim.** Picking another file while vim is open types
  `CTRL-\ CTRL-N` then `:execute 'confirm edit ' . fnameescape('…')` into vim:
  Normal mode from any mode, the name escaped by vim itself, and unsaved changes ask
  (save / discard / cancel) instead of being lost or refused with E37. If something
  other than vim is in the foreground (`:!`…), the open is refused with a message.
- **Which files:** `git ls-files --cached --others --exclude-standard` — tracked files
  plus new ones not ignored, i.e. what the agent works on, without `node_modules` or
  build output. Nested repos and names with control characters are left out; capped at
  50 000 (the tab says so). Read again when the tab is shown and when the box is focused.
- **Ranking** (no library): every space-separated word must match; per word, file name
  starts with it < file name contains it < path contains it < letters in order (3+
  letters only: two letters in order match almost everything). A word with `/` matches
  the whole path. Ties: shorter file name, shorter path, A→Z. 50 suggestions shown.
- **Keys:** ↑/↓ wrap around, Enter opens the highlighted one (the first by default),
  Esc clears the box, or if empty goes back to vim. Mouse: click a suggestion.
- **Swap files out of the worktree.** vim's default puts `.name.swp` next to the file:
  it would show in the Diff tab and an agent's `git add -A` could commit it. vim starts
  with `--cmd 'set directory^=$AGENTMOB_VIM_SWAP//'` (AgentMob's `vim-swap` folder,
  0700); the user's vimrc runs after and can still change it.
- **Security:** main opens only a path that is in the worktree's fresh `git ls-files`
  list (relative, no `..`, no control characters); vim gets `--` before it. Nothing new
  reaches the renderer that a shell pane couldn't already show.
- **Symlinks and odd entries** (security review): main resolves the path first and
  opens it only if it is a regular file inside the worktree — a link git lists to
  `~/.ssh/…` is suggested but refused with a message; a submodule folder (vim would
  browse and could rename in it) or a FIFO is refused too.
- Accepted (review, low): a vim quitting exactly while the tab re-attaches could leave a
  plain shell named `…-files` (no privilege gained: same as the shell pane; the next
  open says "not vim" until it's exited). A user vimrc that turns `exrc` on would read a
  repo's `.exrc` — that is the user's setting, honoured like in any terminal.
- **`vim`, not `$EDITOR`.** The user asked for vim.
- Links clicked inside vim behave like in any pane (Preview, Cmd+click → Chrome).

## Friction
- A Bash call with a Python heredoc containing `$$…` was blocked by Claude Code's
  removal check (nothing was deleted); moved the script to a file.
- The worktree had no `node_modules` (fresh worktree): the typecheck hook failed until
  `npm ci`.
- e2e: `sessions[0]` is the repo's own `main` session, not the new one — pick by branch.

## Result
- Shipped: steady Diff tab; Files tab with suggestions and vim.
- Deferred (→ ROADMAP "Later"): a shortcut to focus the Files search (⌘P); opening a
  file from the Diff tab's list in vim.
- Harness changes (→ docs/HARNESS.md): v16 — session-start flags a missing
  `node_modules`; CLAUDE.md notes the smoke API tripwire and finding e2e sessions by branch.
