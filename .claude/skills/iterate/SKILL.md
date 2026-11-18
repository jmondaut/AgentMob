---
name: iterate
description: Run the next AgentMob roadmap iteration end to end — plan, build, verify, retro, commit.
argument-hint: "[iteration number, optional]"
disable-model-invocation: true
---

Run one iteration of AgentMob. Target: iteration $ARGUMENTS if given, otherwise the
first iteration in `docs/ROADMAP.md` whose status isn't `done`.

## 1. Plan (stop for the user's OK)
1. Read `docs/SPEC.md`, the iteration's section in `docs/ROADMAP.md`, and the latest
   file in `docs/iterations/` (last retro).
2. Copy `docs/iterations/TEMPLATE.md` to `docs/iterations/NN-<slug>.md` and fill the
   Plan section: files to create/change, pure modules + their unit tests, e2e checks
   that prove the "Done when" criteria, risks.
3. Anything the spec doesn't decide → list it as a question. Show the plan and the
   questions to the user and **wait for their answer** before writing code.
4. Set the iteration status to `in progress` in `docs/ROADMAP.md`.

## 2. Build
- Pure logic first, in `src/main/core/`, with Vitest tests written alongside.
- Then the Electron / pty / UI glue, kept thin. Add `data-testid`s to anything the
  e2e test needs.
- Small steps. The PostToolUse hook typechecks after every TS edit — fix errors as
  they appear, don't batch them.
- Hit something the harness blocks or that feels like a missing tool? Note it in the
  iteration file under "Friction" right away; the retro uses it.

## 3. Verify
- Run `/verify`. Fix and re-run until green, and Read the screenshots it produces.
- If the iteration touched web views, IPC, preload or `openExternal`, run the
  `electron-security-reviewer` agent and address its findings.
- Run the `e2e-verifier` agent with the iteration's "Done when" list. It checks
  independently; treat anything it marks unmet as not done.

## 4. Close
1. Run `/harness-retro`.
2. Fill the iteration file's Result section (what shipped, what was deferred).
3. Set status to `done` in `docs/ROADMAP.md` (add deferred items to "Later").
4. `git add -A && git commit -m "iter-NN: <summary>"`.
5. Tell the user in 3–5 lines: what works now, how to try it (`npm run dev` + what to
   click), what changed in the harness.
