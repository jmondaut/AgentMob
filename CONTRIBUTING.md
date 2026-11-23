# Contributing to AgentMob

AgentMob is licensed under the [AGPL-3.0](LICENSE). By contributing you agree your
work is released under the same license.

## Not accepting code contributions yet
The maintainer is still deciding the long-term licensing terms, so pull requests with
code are not being merged for now. Bug reports, ideas and feedback via issues are very
welcome. This note will be replaced once contribution terms are settled.

## Sign off your commits (DCO)
(Planned terms, subject to change before any outside code is merged.)
Every commit needs a `Signed-off-by` line, which certifies the
[Developer Certificate of Origin](https://developercertificate.org/): you wrote the
code, or you have the right to submit it under this license (for example, it is not
your employer's code unless they allow it).

    git commit -s -m "your message"

## Security issues
Report them privately, never in a public issue: see [SECURITY.md](SECURITY.md).

## Working with Claude Code in this repo
`.claude/` holds the project's Claude Code harness: hooks run checks after edits and
`.claude/settings.json` denies `git push` and `tmux kill-server`. It pre-approves
nothing: Claude Code asks before running `npm run …` or committing. To skip those
prompts, add your own allow rules in `.claude/settings.local.json` (git-ignored). The
hooks themselves are scripts in the repo, so only open branches you trust with the
harness enabled.

## Before you start
- `docs/SPEC.md` holds product decisions; open an issue before changing behaviour.
- `npm run verify` must pass.
- Security rules in `CLAUDE.md` ("Security invariants") are not negotiable.

## Plugins and integrations
Integrations (including closed-source ones) must talk to AgentMob across a process
boundary (HTTP, socket, stdio, MCP). Code loaded into the AgentMob process is part of
AgentMob and falls under the AGPL.

## Name
"AgentMob" is the maintainer's trademark. Forks are welcome under the AGPL but should
use a different name.
