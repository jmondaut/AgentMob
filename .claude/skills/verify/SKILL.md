---
name: verify
description: Run AgentMob's full verification — typecheck, lint, security scan, hook self-test, unit tests, dev launch, Electron e2e — and look at the screenshots. Use before calling any UI or main-process change done.
allowed-tools: Bash(npm run *) Bash(npm test*) Bash(node scripts/*) Read
---

1. `node scripts/verify.mjs` — runs, in order, and stops at the first failure:
   typecheck · lint · `check-security.mjs` (Electron security rules over `src/`) ·
   `check-hooks.mjs` (hook self-test: add a case when a hook changes) · Vitest ·
   `check-dev.mjs` (`npm run dev` comes up) · build · `test:e2e` (node-pty check +
   Playwright `_electron`). It always kills the `agentmob-test` tmux server at the end.
   On failure, fix and resume with `node scripts/verify.mjs --from <step>`.
   Don't hand-chain the steps with `set -e` — it didn't stop on failure in the agent
   shell (iter-01).
2. e2e rules: tests use a temp repo, temp userData and `tmux -L agentmob-test`,
   never real agent CLIs (use `scripts/fake-agent.sh` once it exists) and never the
   user's repos.
3. **Look at the result.** List `.artifacts/screens/` and Read every screenshot from
   this run. Compare against `docs/SPEC.md` §3 layout and the iteration's "Done when".
   Describe what you see in one or two lines per screenshot. A blank, cropped or
   overlapping UI is a failure even if tests pass.

Report as a short table: step · result · note (verify.mjs prints it).
