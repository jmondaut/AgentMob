# Iteration 11 — Third round of user feedback

Three points from the user's testing; run autonomously.

## Feedback → fix
1. **"The git init pop-up has the Electron icon, it should have the app icon."**
   Running from source, macOS shows the Electron bundle's icon in native message
   boxes. Every `dialog.showMessageBox` now goes through one helper that passes
   AgentMob's icon (`build/icon.png`) explicitly; a packaged `.app` uses its own
   bundle icon anyway.
2. **"There's no way to remove a repo."** Each repo row gets a ⋯ menu with
   **Remove from AgentMob…**. A native dialog (consent in main) says what happens:
   its sessions are stopped (with "Save their terminal history first", on by
   default, when any is running) and leave the sidebar; nothing on disk changes —
   folder, worktrees, branches and commits stay; adding the folder again brings the
   sessions back.
3. **"There's no way to see the git commit history."** New read-only **History**
   tab: Diff | History | Preview. The session's commits (newest first, up to 300),
   the ones on its branch since it left the base marked; click one → its message,
   author, date, the files it changed and a Monaco diff of each file against the
   commit's first parent. Refreshes when the worktree's git state changes.

## Decisions (not in spec)
- Removing a repo never clears preview storage and never touches git: re-adding
  gives the same session ids, so sign-ins come back. Custom session names are
  forgotten (said in the dialog).
- A running session's tmux panes are stopped when its repo is removed (hidden
  agents nobody can see would keep running otherwise).
- History is read-only: no checkout, revert, cherry-pick (SPEC §7 still holds).
- Merge commits show their diff against the first parent; the root commit against
  an empty tree.

## Friction
- Adding a second Monaco diff editor per tile (History) broke a diff e2e: its
  `.monaco-diff-editor` locator wasn't scoped to the Diff tab (strict-mode
  violation). Scoped to `[data-testid=diff-view]`.
- The smoke test's API tripwire failed as designed: `history` added on purpose.

## Security review
0 critical/high. Fixed:
- medium: creating a session while its repo is removed → `create` re-checks the repo
  after git's work and says where the worktree is;
- lows: the remove dialog's counts are re-checked after the click (nothing the dialog
  didn't count is stopped) and one removal per repo at a time; overlapping
  `history:log` calls share one run; commit messages capped at 64 KB; the dialog now
  says preview sign-ins come back with the sessions.
- Accepted: any commit of the repo is readable by full hash (same repo the user
  added, read-only); a blob git can't size shows as empty (gitlinks).

## Result
- Shipped: the three fixes; unit tests for `repoRemovalPrompt`, `parseLog` /
  `parseDetail` / `isCommitHash`, `timeAgo`; e2e `round3.spec.ts` (3 tests).
  66 e2e tests in all. `useMonacoDiff` shared by the Diff and History tabs.
- Deferred: none.
- Harness changes: `check-security.mjs` scoped rule — `dialog.showMessageBox` only
  in `src/main/appIcon.ts`, so every native box keeps AgentMob's icon.
