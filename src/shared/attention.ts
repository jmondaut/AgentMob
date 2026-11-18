import type { AgentStatus } from "./types";

/** Sidebar order (SPEC §3): sessions waiting for input float to the top, then by slot. */
export function attentionOrder<T extends { slot: number }>(items: readonly T[], status: (item: T) => AgentStatus): T[] {
  return [...items].sort((a, b) => Number(status(b) === "waiting") - Number(status(a) === "waiting") || a.slot - b.slot);
}
