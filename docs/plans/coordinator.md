# Plan — Per-repo coordinator (future, not scheduled)

Status: **planned**. Decisions below were made by the user on 2026-11-20. Don't
re-decide them; ask first. Not part of any iteration yet.

## Idea
Many agents work at once. Give each repo an optional **coordinator**: an agent session
that is woken when a worker finishes or asks a question, and drafts the next message
for that worker. The user watches one place instead of N tiles.

## Decisions (user)
1. **One coordinator per repo**, never global. Events and output only flow between
   sessions of the same repo (enforced in main, unit-tested). Reason: work repos need
   work-specific agents/accounts for confidentiality and legal reasons, and a smaller
   context.
2. **The user picks the coordinator's agent/account freely**, even if it differs from
   the workers' (different agents for different tasks). No blocking, no warning: it's
   the user's responsibility. The coordinator's agent is shown in its header.
3. **The trigger is plumbing, not an agent.** A process in main waits for a trigger
   (worker *finished* or *asked a question*) and passes it to the coordinator. The
   coordinator is the LLM; the process is deterministic and unit-tested in
   `src/main/core/`.
4. **Phases:** only phases 1–2 for now. Phase 3 (merge / push / close, gated by a
   dialog the model can't answer) is out of scope.
5. **Approval by default.** The coordinator's reworked reply is shown to the user
   (target, full text; Approve / Edit / Discard) before it is sent to the worker. An
   **auto mode** can be switched on per repo.
6. **"Finished" means the task is done**, not merely idle.

## Scope (phases 1–2)
- Phase 1, read-only: coordinator can list sessions and read status, a bounded output
  tail and a diff summary of its own repo.
- Phase 2, bounded writes: `reply(session, text)` and `create_session(...)`, via a
  narrow tool surface on the local status server (no generic IPC, no preload
  passthrough).
- Events: `finished`, `asked-question`. **Permission prompts never go to the
  coordinator**; they go to the user. When unsure, treat as a permission prompt.

## Design notes
- **Done signal:** Claude Code `Stop` hook = finished, `Notification` hook = needs
  input (the per-account status hooks from iteration 17 already exist). Agents without
  hooks (Copilot, Codex, custom): fallback to idle + debounce, flagged in the UI as
  lower fidelity. A Stop means "the agent believes it's done"; the coordinator judges.
- **Reply path:** coordinator → tool call → pending card in the UI → on approval main
  validates (same repo, target awaiting input) → inject into the pane, tagged in the
  UI as coordinator-originated. Never scrape the coordinator's terminal.
- **Queue & batching:** busy coordinator queues events; several finishes become one
  wake-up. Events caused by the coordinator's own injections don't re-trigger it.
- **Caps:** max injected messages per worker per hour (also in auto mode); per-repo
  off switch.
- **Injection hygiene:** bounded tail, fixed envelope marking worker output as
  untrusted data. Use bracketed paste so multi-line text can't run as separate shell
  commands.

## Risks to keep in mind
- Prompt injection through worker output (biggest). Writes stay narrow; auto mode is
  opt-in.
- "Asked a question" vs permission prompt misdetection → default to the user.
- Runaway loops; cost of extra context (mitigated by event-driven wake-ups).
- Spec tension: SPEC §7 lists "auto-accepting agent prompts" as out of scope. Auto
  mode here approves *coordinator drafts*, never agent permission prompts.

## Done when (draft, refine when scheduled)
e2e with `scripts/fake-agent.sh` only (never a real agent): a fake worker finishing
wakes the repo's coordinator; the draft appears as a pending card; Approve injects it
into that worker only; Discard doesn't; a worker in another repo never receives
events or text; a permission prompt never reaches the coordinator; per-hour cap and
off switch hold; auto mode skips the card but keeps validation.

## Open questions (for when it's scheduled)
- Where the coordinator lives in the UI (own tile / pinned panel per repo).
- Tool surface transport: local HTTP on the status server vs a small MCP server.
- Payload size limits and how the diff summary is produced.
