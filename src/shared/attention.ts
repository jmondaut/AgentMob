import type { AgentStatus } from "./types";

/** Sidebar order (SPEC §3): sessions waiting for input float to the top, then by slot. */
export function attentionOrder<T extends { slot: number }>(items: readonly T[], status: (item: T) => AgentStatus): T[] {
  return [...items].sort((a, b) => Number(status(b) === "waiting") - Number(status(a) === "waiting") || a.slot - b.slot);
}

/**
 * Waiting sessions the user has already seen in their current wait (SPEC §3): the
 * pulse, highlight and page dot stop; the dot stays yellow. `looking` is the session
 * the user is in right now — its tile focused and on screen, AgentMob in front — or
 * null. A session leaves the set as soon as it stops waiting, so its next wait asks
 * for attention again. Returns `prev` itself when nothing changed.
 */
export function nextSeen(prev: ReadonlySet<string>, status: (id: string) => AgentStatus | undefined, looking: string | null): ReadonlySet<string> {
  const next = new Set([...prev].filter((id) => status(id) === "waiting"));
  if (looking !== null && status(looking) === "waiting") next.add(looking);
  return next.size === prev.size && [...next].every((id) => prev.has(id)) ? prev : next;
}
