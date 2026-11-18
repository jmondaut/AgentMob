---
name: verify
description: Run AgentMob's full verification — typecheck, lint, security scan, hook self-test, unit tests, dev launch, Electron e2e smoke test — and look at the screenshots. Use before calling any UI or main-process change done.
allowed-tools: Bash(npm run *) Bash(npm test*) Bash(node scripts/*) Read
---

Run each step, stop at the first failure, fix it, and start again from that step.

1. `npm run -s typecheck`
2. `npm run -s lint`
3. `node scripts/check-security.mjs` — scans `src/` for the Electron security rules
   (also catches code that came from templates, which the edit hook never saw).
4. `node scripts/check-hooks.mjs` — feeds sample payloads to every `.claude/hooks`
   script and checks allow/block exit codes. Add a case here when a hook changes.
5. `npm test --silent` — Vitest.
6. `node scripts/check-dev.mjs` — `npm run dev` comes up and Electron stays up
   without errors (temp userData, process group killed afterwards).
7. `npm run -s build && npm run -s test:e2e` — Playwright `_electron`. Tests must use
   a throwaway repo in a temp dir and `tmux -L agentmob-test`, never real agents
   (use `scripts/fake-agent.sh` once it exists) and never the user's repos.
8. **Look at the result.** List `.artifacts/screens/` and Read every screenshot from
   this run. Compare against `docs/SPEC.md` §3 layout and the iteration's "Done when".
   Describe what you see in one or two lines per screenshot. A blank, cropped or
   overlapping UI is a failure even if tests pass.
9. Clean up: `tmux -L agentmob-test kill-server 2>/dev/null || true`.

Report as a short table: step · result · note. If a step can't run yet (e.g. no
e2e test before iteration 0 is done), say so instead of skipping silently.
