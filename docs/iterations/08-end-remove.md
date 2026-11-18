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

## Friction

## Result
- Shipped:
- Deferred (→ ROADMAP "Later"):
- Harness changes (→ docs/HARNESS.md):
