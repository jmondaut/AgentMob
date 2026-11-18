# Iteration 10 — Second round of user feedback

Two issues from the user's testing (with screenshots); run autonomously.

## Feedback → fix
1. **"I can close a closed session again and again."** AgentMob didn't know whether a
   session was running. New status `stopped`: neither tmux pane exists (never
   opened, stopped, or the shells exited). The dot is a hollow ring ("Stopped —
   nothing is running"), and the ⋯ menu's "Stop agent & shell" is disabled with
   "Already stopped". If a stop is requested anyway, main says "Nothing was running"
   instead of claiming it stopped something. A stopped session also forgets its last
   Claude hook state (stale).
2. **"I can't add a repository that isn't initialized with git."** Adding such a
   folder now asks, in a native dialog, to initialize git:
   - **Initialize and commit the files** (default): `git init`, `git add --all`,
     first commit — new sessions' folders start with a copy of the files;
   - **Initialize with an empty first commit**: files stay untracked (only the repo
     folder session sees them);
   - **Cancel**: nothing changes.
   Without a `.gitignore`, the dialog warns about `node_modules`, `.env*`, `dist`,
   `build`, virtualenvs… that would be committed. An empty folder only offers git
   init. If the commit fails (no git name/email), the message says how to fix it.

## Decisions (not in spec)
- `stopped` is never accepted from hook POSTs (only busy / waiting / idle).
- The commit uses the user's own git identity; AgentMob never sets one.
- The commit message is "Initial commit".

## Friction
- One existing e2e expected `unknown` for a never-opened shell session; it's
  `stopped` now by design (test updated to cover both).

## Security review
0 critical/high. Fixed:
- medium: a failed `git add` / commit left a half-made repository that a second
  attempt would register without commits → the `.git` this call created is removed
  on failure ("Nothing was changed"), and a repository with no commits is offered
  its first commit when added;
- lows: `/`, the home folder and its parents are never initialised; only git's own
  "not a git repository" counts as "no git" (dubious ownership / broken .git are
  reported, never re-initialised); folder resolved with realpath first; errors
  come back as messages, not failed calls; the failure hint mentions signing too.

## Result
- Shipped: both fixes plus the hardening; unit tests for `withLiveness`,
  `initPrompt`/`riskyEntries`/`isUnsafeInitRoot`; e2e `round2.spec.ts` (4 tests,
  including the rollback with an unreadable file). 63 e2e tests in all.
- Deferred: none.
- Harness changes: none.
