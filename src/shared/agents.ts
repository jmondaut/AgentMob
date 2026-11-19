// Configurable agents (SPEC §2): defaults and lookups shared by main and renderer.
import type { AgentConfig } from "./types";

/** The reserved agent id for "no agent": the agent pane is a plain shell. */
export const SHELL_AGENT = "shell";

export const DEFAULT_AGENTS: readonly AgentConfig[] = [
  { id: "claude", name: "Claude Code", command: "claude", kind: "claude", claudeConfigDir: null, builtin: true },
  { id: "copilot", name: "Copilot", command: "copilot", kind: "other", claudeConfigDir: null, builtin: true },
  { id: "codex", name: "Codex", command: "codex", kind: "other", claudeConfigDir: null, builtin: true },
];

export function findAgent(agents: readonly AgentConfig[], id: string): AgentConfig | undefined {
  return agents.find((a) => a.id === id);
}

/** What a session's agent is called: "Shell", its name, or "<id> (removed)". */
export function agentLabel(agents: readonly AgentConfig[], id: string): string {
  if (id === SHELL_AGENT) return "Shell";
  return findAgent(agents, id)?.name ?? `${id} (removed)`;
}

/** A new, unused id from a name: "Claude (work)" → "claude-work", then "-2", "-3"… */
export function newAgentId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "") // accents: "é" → "e"
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "agent";
  const used = new Set([...taken, SHELL_AGENT]);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}
