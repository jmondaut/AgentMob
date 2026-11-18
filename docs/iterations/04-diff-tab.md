# Iteration 04 — Diff tab

Run autonomously; decisions listed for review.

## Plan
- Goal (from ROADMAP): Diff | Preview tabs; Monaco diff of the worktree vs its base
  branch, file list, live refresh on file changes. Done when: editing a file in the
  shell pane updates the diff within ~1 s.
- Files to create / change:
  - `src/main/core/diff.ts` (pure): base choice, `-z` parsers, merge of tracked +
    untracked, safe relative paths, binary sniff, `.git` churn filter.
  - `src/main/diffService.ts`: per-session watcher (recursive on the worktree,
    non-recursive on its git dir), debounced recompute, file reads limited to the
    current file list.
  - IPC `diff:watch` / `diff:unwatch` / `diff:file` / `diff:changed`.
  - Renderer: `PreviewPane` (tabs), `DiffView` (file list + Monaco diff editor),
    `monaco.ts` (local bundle, editor worker, Monarch grammars, codicon CSS).
- Pure modules + unit tests: `core/diff.ts`.
- E2E (`e2e/diff.spec.ts`): empty diff on a fresh branch; echo into a file in the
  shell pane → file listed + new text in the editor, elapsed time printed and
  asserted < 2 s; untracked → committed (still listed vs merge base) → deleted;
  tab switch keeps the same editor DOM; binary files listed, not shown;
  codicon font loads; screenshot `diff.png`.

## Decisions (not in spec)
- Base = `origin/HEAD`'s branch (local copy if it exists), else the first of
  main / master / trunk / develop that exists, else the main worktree's branch.
  The diff is `git diff <merge-base(base, HEAD)>` + untracked files: committed and
  uncommitted work on the branch together, like a PR would show.
- New/untracked files show as A/U; renames are shown as delete + add
  (`--no-renames`), simpler and always correct.
- Files over 2 MiB or binary (NUL in the first 8 KiB) are listed but not shown.
- The diff editor goes inline automatically below 700 px (Monaco's own switch).
- The Diff tab is the default tab until the Preview exists (iteration 5).

## Friction
- Commits didn't refresh the diff: for a linked worktree, HEAD/index/logs live in
  `<repo>/.git/worktrees/<name>`, outside the watched folder. Now also watched
  (non-recursively).
- Monaco 0.57 changed its ESM layout (`basic-languages` → `languages/definitions`)
  and `editor.api` no longer imports the codicon CSS: gutter icons rendered as
  boxes. Found by reading the screenshot, not by a test → added an e2e check that
  the codicon font reaches `loaded`.
- A `\u00a0` escape written into a spec became a raw non-breaking space again
  (2nd time) → shared `normalizeSpaces()` in `e2e/helpers.ts`.
- My e2e selector `.editor.modified .view-lines` was too specific for inline mode;
  the modified side is the diff editor's last `.monaco-editor`.

## Result
- Shipped:
  - Diff | Preview tabs per tile (hidden, never destroyed). Diff: file list (A / M /
    D / U) + Monaco diff editor (inline below 700 px), vs `merge-base(base, HEAD)`
    plus untracked files, refreshed live: file listed ~310 ms and text shown
    ~440 ms after Enter in e2e.
  - Monaco bundled locally (editor core + worker + lazy Monarch grammars + codicon
    font), no CSP change.
  - Security review: 0 critical/high; medium fixed (symlinks shown as link text,
    never followed; `O_NOFOLLOW`; realpath containment) + 5 lows (shared watch
    setup, node_modules churn filter, 5 000-file cap with "truncated", size check
    before `git show`, `GIT_OPTIONAL_LOCKS=0`).
  - Unit: 89 tests. e2e: 6 new (diff.spec).
  - e2e-verifier: DONE (noted the then-945 ms margin → now measured from Enter).
- Deferred (→ ROADMAP "Later"): new files render as "empty line 1 removed + lines
  added" (Monaco's diff of an empty original) — cosmetic.
- Harness changes (→ docs/HARNESS.md v5): guard blocks raw U+00A0 in source writes;
  `normalizeSpaces()` in e2e helpers; e2e asserts Monaco's icon font loads.
