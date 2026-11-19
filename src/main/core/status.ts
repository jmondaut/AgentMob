// Agent status (SPEC §4): busy · waiting (needs input) · idle · unknown.
// Two sources: Claude Code hooks posting to the status server, and a heuristic
// over pane output for CLIs without hooks. No LLM classification.
import type { AgentStatus } from "@shared/types";

/** Claude Code hook event → state (SPEC §4). */
export const HOOK_EVENT_STATES = {
  UserPromptSubmit: "busy",
  PreToolUse: "busy",
  Notification: "waiting",
  Stop: "idle",
} as const satisfies Record<string, AgentStatus>;

export type HookEvent = keyof typeof HOOK_EVENT_STATES;

const STATES: readonly AgentStatus[] = ["busy", "waiting", "idle", "unknown"];

export function isAgentStatus(x: unknown): x is AgentStatus {
  return typeof x === "string" && (STATES as readonly string[]).includes(x);
}

/** Validates a status POST body: `{"session":"<10 hex>","state":"busy|waiting|idle"}`. */
export function parseStatusPost(body: string): { session: string; state: AgentStatus } | null {
  if (body.length > 4096) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const { session, state } = raw as Record<string, unknown>;
  if (typeof session !== "string" || !/^[0-9a-f]{10}$/.test(session)) return null;
  if (!isAgentStatus(state) || state === "unknown") return null;
  return { session, state };
}

// Lines that ask the user something. Bare shell prompts are *not* waiting: an idle
// shell in the agent pane isn't an agent waiting for input.
const PROMPT_PATTERNS: readonly RegExp[] = [
  /\((?:y|yes)\/(?:n|no)\)\s*:?\s*$/i, // (y/n)
  /\[(?:y|yes)\/(?:n|no)\]\s*:?\s*$/i, // [Y/n]
  /\?\s*$/, // ends with a question mark
  /^\s*[│|]?\s*[❯›>](?:\s.*)?$/, // agent input line, maybe boxed, maybe with placeholder
  /\b(?:press enter|hit enter) to continue\b/i,
  /\bdo you want to\b/i,
  /\b(?:approve|allow|confirm)\b.*[:?]\s*$/i,
];

const SHELL_PROMPT = /(?:^|\s)[$%#]\s*$/;

/** True when the last non-empty line of the screen looks like a question to the user. */
export function looksLikePrompt(screen: string): boolean {
  const lines = screen.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  const last = [...lines].reverse().find((l) => l.trim() !== "");
  if (last === undefined) return false;
  if (SHELL_PROMPT.test(last) && !PROMPT_PATTERNS.slice(0, 3).some((p) => p.test(last))) return false;
  return PROMPT_PATTERNS.some((p) => p.test(last));
}

export interface HeuristicInput {
  /** When the pane's content last changed (ms epoch), or null if never seen. */
  readonly lastChangeAt: number | null;
  readonly now: number;
  /** Output quiet for this long → no longer busy. */
  readonly quietMs: number;
  /** Visible screen text. */
  readonly screen: string;
}

export function classifyHeuristic(i: HeuristicInput): AgentStatus {
  if (i.lastChangeAt === null) return "unknown";
  if (i.now - i.lastChangeAt < i.quietMs) return "busy";
  return looksLikePrompt(i.screen) ? "waiting" : "idle";
}

/**
 * A session with neither pane running is "stopped", whatever the last hook or screen
 * said: there's nothing to stop, and showing it starts fresh shells.
 */
export function withLiveness(status: AgentStatus, agentUp: boolean, shellUp: boolean): AgentStatus {
  return agentUp || shellUp ? status : "stopped";
}

/** Which source decides a session's state. */
export function effectiveStatus(kind: "shell" | "claude" | "other", hook: AgentStatus | null, heuristic: AgentStatus): AgentStatus {
  if (kind === "shell") return "unknown";
  if (kind === "claude" && hook) return hook;
  return heuristic;
}
