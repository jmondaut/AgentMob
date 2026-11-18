---
name: harness-retro
description: End-of-iteration retrospective that evolves the AgentMob Claude Code harness (CLAUDE.md, hooks, skills, agents) from what actually went wrong.
---

Evolve the harness from evidence, not from ideas. Inputs:
- `.artifacts/harness-log.jsonl` — guard blocks, tool failures, typecheck and
  stop-gate failures logged by the hooks during this iteration.
- The "Friction" section of the current `docs/iterations/NN-*.md`.
- Corrections the user made in this conversation ("no, not like that", repeated
  instructions, things they had to tell you twice).

## Steps
1. Summarise the evidence into at most 5 friction points, each with a count or
   example. Ignore one-off noise.
2. For each, pick the **smallest durable fix**, in this order of preference:
   - **Hook** — a rule that must always hold, or a check that should run
     automatically. Deterministic beats remembered.
   - **Skill** — a multi-step procedure that was done by hand more than once.
   - **Agent** — a review that benefits from a fresh context (security, UX vs spec).
   - **CLAUDE.md line** — missing context. One line, in the right section.
   - **Remove** — a hook that fired falsely, a rule nobody needed, a skill never
     used. Pruning is evolution too.
3. Show the proposed changes to the user as a short list and wait for their OK.
4. Apply them. For hooks: add cases to `scripts/check-hooks.mjs` — at least one that
   should pass and one that should block — and run it until green.
5. Add an entry to `docs/HARNESS.md` › Changelog:
   `vN — iter-NN — <change> — because <evidence>`. Update the inventory table.
6. Archive the log: move `.artifacts/harness-log.jsonl` to
   `.artifacts/harness-log-iter-NN.jsonl` so the next iteration starts clean.
7. Keep CLAUDE.md under ~150 lines. If it's growing, move detail into `docs/`.
