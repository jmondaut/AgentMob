// Launch presets (SPEC §2): sugar that types a command into the agent pane.
// Commands come only from this allowlist (or a dev/test override), never from the
// renderer.
import type { LaunchableAgent } from "@shared/types";
import { LAUNCHABLE_AGENTS } from "@shared/types";

export const DEFAULT_PRESET_COMMANDS: Readonly<Record<LaunchableAgent, string>> = {
  claude: "claude",
  copilot: "copilot",
  codex: "codex",
};

/**
 * Parses `AGENTMOB_PRESET_COMMANDS` (dev/test only), e.g. `{"claude":"echo fake"}`.
 * Unknown keys, non-strings and multi-line commands are ignored.
 */
export function parsePresetOverrides(json: string | undefined): Partial<Record<LaunchableAgent, string>> {
  if (!json) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return {};
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: Partial<Record<LaunchableAgent, string>> = {};
  for (const agent of LAUNCHABLE_AGENTS) {
    const v = (raw as Record<string, unknown>)[agent];
    if (typeof v === "string" && v.length > 0 && v.length <= 500 && !/[\r\n]/.test(v)) out[agent] = v;
  }
  return out;
}

export function presetCommand(agent: LaunchableAgent, overrides: Partial<Record<LaunchableAgent, string>>): string {
  return overrides[agent] ?? DEFAULT_PRESET_COMMANDS[agent];
}

export function isLaunchableAgent(x: unknown): x is LaunchableAgent {
  return typeof x === "string" && (LAUNCHABLE_AGENTS as readonly string[]).includes(x);
}

/**
 * Under test (the e2e tmux socket), every agent without an override gets a harmless
 * stand-in, so no test can ever start a real Claude Code / Copilot / Codex.
 */
export function withTestFallbacks(
  overrides: Partial<Record<LaunchableAgent, string>>,
  testMode: boolean,
): Partial<Record<LaunchableAgent, string>> {
  if (!testMode) return overrides;
  const out: Partial<Record<LaunchableAgent, string>> = { ...overrides };
  for (const agent of LAUNCHABLE_AGENTS) out[agent] ??= `echo "agentmob-test: the real ${DEFAULT_PRESET_COMMANDS[agent]} is never started in tests"`;
  return out;
}
