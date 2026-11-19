// Agent presets (SPEC §2): sugar that types an agent's command into the agent pane.
// The agent list is the user's (Agents dialog); main validates it before storing it,
// and only ever types a command into the agent pane's own shell.
import { basename, isAbsolute, normalize, relative } from "node:path";
import { DEFAULT_AGENTS, SHELL_AGENT } from "@shared/agents";
import type { AgentConfig, Result } from "@shared/types";

export const MAX_AGENTS = 20;
export const MAX_COMMAND = 500;
export const MAX_AGENT_NAME = 40;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const err = <T>(error: string): Result<T> => ({ ok: false, error });
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export function isAgentId(x: unknown): x is string {
  return typeof x === "string" && ID.test(x) && x !== SHELL_AGENT;
}

/** A session's agent: a configured id or "shell". Stored sessions keep removed ids. */
export function isSessionAgent(x: unknown): x is string {
  return x === SHELL_AGENT || isAgentId(x);
}

/** One line of printable text, no control characters (it's typed into a shell). */
export function commandError(command: unknown): string | null {
  if (typeof command !== "string" || command.trim() === "") return "a command is required";
  if (command.length > MAX_COMMAND) return `commands are at most ${MAX_COMMAND} characters`;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(command)) return "a command is one line, without control characters";
  return null;
}

/** `~/.claude`, `~/.claude-work`, `~/claude-personal`: a folder named for Claude Code. */
export function isClaudeFolderName(dir: string): boolean {
  return /^\.?claude/.test(basename(dir));
}

/**
 * A Claude Code account folder: `~` expanded, absolute, normalised, inside the home
 * folder and not the home folder itself (CLAUDE_CONFIG_DIR; SPEC §2).
 */
export function resolveConfigDir(input: string, home: string): Result<string> {
  const raw = input.trim();
  if (raw === "") return err("the account folder is empty");
  if (raw.length > 1024) return err("that folder name is too long");
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(raw)) return err("an account folder can't contain control characters");
  const expanded = raw === "~" ? home : raw.startsWith("~/") ? `${home}/${raw.slice(2)}` : raw;
  if (!isAbsolute(expanded)) return err('an account folder starts with "~/" or "/"');
  if (expanded.split("/").includes("..")) return err('an account folder can\'t contain ".."');
  const dir = normalize(expanded).replace(/\/+$/, "");
  const rel = relative(home, dir);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return err(`the account folder must be inside ${home} (e.g. ~/.claude-work)`);
  // A Claude Code folder by name: never ~/.ssh, ~/Documents… by mistake.
  if (!isClaudeFolderName(dir)) return err('an account folder\'s name starts with ".claude" (e.g. ~/.claude-work)');
  return ok(dir);
}

/** One agent from the dialog or state.json. `builtin` and built-ins' kind are decided here. */
export function parseAgent(x: unknown, home: string): Result<AgentConfig> {
  if (!isRecord(x)) return err("bad agent");
  if (!isAgentId(x.id)) return err("bad agent id");
  const name = typeof x.name === "string" ? x.name.trim() : "";
  // eslint-disable-next-line no-control-regex
  if (name === "" || name.length > MAX_AGENT_NAME || /[\x00-\x1f\x7f]/.test(name)) return err(`a name is 1–${MAX_AGENT_NAME} characters`);
  const bad = commandError(x.command);
  if (bad) return err(`${name}: ${bad}`);
  const builtin = DEFAULT_AGENTS.find((d) => d.id === x.id);
  const kind = builtin ? builtin.kind : x.kind === "claude" ? "claude" : "other";
  let claudeConfigDir: string | null = null;
  if (kind === "claude" && typeof x.claudeConfigDir === "string" && x.claudeConfigDir.trim() !== "") {
    const dir = resolveConfigDir(x.claudeConfigDir, home);
    if (!dir.ok) return err(`${name}: ${dir.error}`);
    claudeConfigDir = dir.value;
  }
  return ok({ id: x.id, name, command: (x.command as string).trim(), kind, claudeConfigDir, builtin: !!builtin });
}

/** Validates the whole list the Agents dialog saves: unique ids and names, built-ins kept. */
export function parseAgentList(raw: unknown, home: string): Result<AgentConfig[]> {
  if (!Array.isArray(raw)) return err("agents must be a list");
  if (raw.length > MAX_AGENTS) return err(`at most ${MAX_AGENTS} agents`);
  const out: AgentConfig[] = [];
  for (const x of raw) {
    const agent = parseAgent(x, home);
    if (!agent.ok) return agent;
    if (out.some((a) => a.id === agent.value.id)) return err(`two agents have the id ${agent.value.id}`);
    if (out.some((a) => a.name.toLowerCase() === agent.value.name.toLowerCase())) return err(`two agents are called "${agent.value.name}"`);
    out.push(agent.value);
  }
  const missing = DEFAULT_AGENTS.filter((d) => !out.some((a) => a.id === d.id));
  if (missing.length) return err(`${missing.map((d) => d.name).join(", ")} can't be removed (you can rename it or change its command)`);
  return ok(out);
}

/** The agents stored in state.json: the valid ones, plus any missing built-in (first run too). */
export function loadAgents(raw: unknown, home: string): AgentConfig[] {
  const kept: AgentConfig[] = [];
  for (const x of Array.isArray(raw) ? raw.slice(0, MAX_AGENTS) : []) {
    const a = parseAgent(x, home);
    if (a.ok && !kept.some((k) => k.id === a.value.id || k.name.toLowerCase() === a.value.name.toLowerCase())) kept.push(a.value);
  }
  const missing = DEFAULT_AGENTS.filter((d) => !kept.some((k) => k.id === d.id));
  return [...missing, ...kept];
}

/**
 * What's at an account folder, for the hook consent dialog: nothing yet, a Claude Code
 * folder (has its usual files), or an existing folder that doesn't look like one.
 */
export function accountFolderKind(entries: readonly string[] | null): "new" | "claude" | "other" {
  if (entries === null) return "new";
  return entries.some((e) => e === "settings.json" || e === ".claude.json" || e === "projects" || e === ".credentials.json") ? "claude" : entries.length === 0 ? "new" : "other";
}

/** POSIX single-quoting: safe to put any path into a typed command line. */
export function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * What the preset types. An account folder becomes a `CLAUDE_CONFIG_DIR=… ` prefix, so
 * it only applies to that command. Under test the command itself is always replaced
 * (an override or a harmless echo): a test never starts a real agent CLI.
 */
export function launchCommand(agent: AgentConfig, overrides: Readonly<Record<string, string>>, testMode: boolean): string {
  const prefix = agent.claudeConfigDir ? `CLAUDE_CONFIG_DIR=${shQuote(agent.claudeConfigDir)} ` : "";
  const command = testMode ? (overrides[agent.id] ?? `echo "agentmob-test: the real ${agent.id} agent is never started in tests"`) : agent.command;
  return prefix + command;
}

/**
 * Parses `AGENTMOB_PRESET_COMMANDS` (dev/test only), e.g. `{"claude":"echo fake"}`.
 * Keys must be agent ids; non-strings and multi-line commands are ignored.
 */
export function parsePresetOverrides(json: string | undefined): Record<string, string> {
  if (!json) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return {};
  }
  if (!isRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [id, v] of Object.entries(raw)) if (isAgentId(id) && commandError(v) === null) out[id] = v as string;
  return out;
}
