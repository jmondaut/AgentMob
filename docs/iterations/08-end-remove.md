# Iteration 08 — End and remove sessions

Asked by the user ("Yes" to a Remove-session feature, SPEC §5); run autonomously,
decisions listed for review. Principle: **lose nothing unless the user ticks it.**

## Plan
- Goal (from ROADMAP): End session + Remove session… from the sidebar, with safety
  checks shown before anything is deleted.
- Files to create / change:
  - `src/main/core/removal.ts` (pure): parse `git status --porcelain=v1 -z` (changes,
    untracked, ignored), summarise ahead/upstream counts, decide what a removal
    request may do (`planRemoval`), scrollback file names.
  - `src/main/removal.ts`: `check(id)` (runs git, returns a `RemovalCheck`) and
    `remove(req)` (re-checks, then: save scrollback → stash → kill the two tmux
    sessions → close preview → `git worktree remove` (never `--force`) →
    `git branch -d` (never `-D`) → clear preview storage → sync).
  - `src/main/tmuxHost.ts`: `killSession`, `captureAll` (plain text history).
  - `src/main/previewManager.ts`: `clearStorage(sessionId)`.
  - IPC `sessions:end`, `sessions:removal-check`, `sessions:remove`; preload.
  - Renderer: a ⋯ menu on each sidebar row (End session, Remove session…) and
    `RemoveSessionDialog`.
- Pure modules + unit tests: `core/removal.test.ts`, validate tests for the request.
- E2E (`e2e/remove.spec.ts`): End kills exactly the session's two tmux sessions
  and leaves the worktree; a dirty worktree can't be removed without stashing, and
  stashing keeps the changes in `git stash list`; ignored files are listed; removing
  a clean worktree deletes it, keeps the branch by default, and the row disappears;
  deleting an unmerged branch is refused (branch kept, worktree gone, reason shown);
  the main checkout offers End only; scrollback is saved to a file when asked.

## Decisions (not in spec)
- **End session** = stop both tmux sessions and hide the tile. Files, branch,
  stashes, preview storage untouched. Showing it again starts fresh shells.
- **Remove session…** dialog options and defaults:
  - Remove the worktree folder — on. `git worktree remove` without `--force`.
    It runs **before** the panes stop: if git refuses, the agent keeps running.
  - Stash uncommitted changes first — on, shown only when the worktree is dirty;
    without it a dirty worktree can't be removed (button disabled, reason shown).
    The stash belongs to the repo, so it survives the worktree.
  - Ignored files that would be deleted (e.g. `.env`, local DBs) are listed, with
    `node_modules/`-style folders collapsed; the user must tick "I've saved what
    I need" when the list isn't empty.
  - Delete the branch — off. `git branch -d`: git refuses unmerged branches; the
    dialog says how many commits aren't on the base branch / aren't pushed.
  - Clear preview cookies and storage — off.
  - Save the terminal history first — on. Plain text of both panes to
    `<userData>/scrollback/<repo>-<branch-slug>-<timestamp>.txt`; the path is shown.
- The repo's own checkout (main worktree) and locked worktrees: End only.
- Removing re-runs the checks in main right before acting: nothing the dialog
  didn't show can be deleted.
- After stashing, the worktree is checked again: anything stash skipped (a nested
  repository, a submodule) stops the removal before anything is deleted.
- If more ignored files exist at removal time than the dialog showed, it's refused.
- `git branch -d` decides what "merged" means (against the main checkout's HEAD or
  the upstream); the dialog's "commits not on <base>" is information only, and the
  result reports git's own answer.

## Friction
- Escape didn't close the new dialog: nothing inside it had focus (a terminal kept
  it). Fixed with a window-level capture listener, like the focus key.
- The verifier flagged two criteria as weakly proven (git's refusal reason, "nothing
  unlisted is touched"); both got explicit assertions.

## Result
- Shipped:
  - ⋯ menu on every sidebar row: **End session…** and **Remove session…**.
  - End: saves the terminal history (optional), stops both tmux panes, hides the
    tile. Worktree, files, branch, preview untouched.
  - Remove dialog: worktree path, branch facts (commits not on base, upstream /
    unpushed), uncommitted / untracked / ignored lists; options with lossless
    defaults; main re-checks everything before acting and reports each step.
  - The repo's own folder, locked and unlisted worktrees: End only.
  - Unit: 132 tests. e2e: 6 new (remove.spec), 52 in all.
  - Security review: 0 critical/high. Medium fixed (worktree removed before the
    panes stop + post-stash check, with an e2e case using a nested repo). Lows
    fixed: ignored-count re-check, realpath for "is main" + unlisted worktrees
    refused, panes killed before the tile hides, history files never overwrite and
    the folder is 0700, session re-read inside the lock. Accepted: git's own
    definition of "merged" for `branch -d` (reported as git says it).
  - e2e-verifier: NOT DONE on two weakly proven criteria → assertions added.
- Deferred (→ ROADMAP "Later"): "Reveal in Finder" for the saved history file;
  bulk cleanup of ended sessions.
- Harness changes: none — the one new kind of friction (dialog focus) is a
  one-off pattern now shared by both dialogs.
