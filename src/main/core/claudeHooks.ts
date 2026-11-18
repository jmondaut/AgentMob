// Installs AgentMob's status hooks into a Claude Code settings.json (SPEC §4),
// leaving every other setting and the user's own hooks untouched. Idempotent.
import { HOOK_EVENT_STATES, type HookEvent } from "./status";

export const HOOK_SCRIPT_NAME = "agentmob-status-hook.sh";

interface HookCommand {
  type: "command";
  command: string;
  timeout?: number;
}
interface HookGroup {
  matcher?: string;
  hooks: HookCommand[];
}

type Settings = Record<string, unknown>;

/** Shell-quotes a path for a hook command line. */
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function hookCommand(scriptPath: string, state: string): string {
  return `/bin/sh ${shellQuote(scriptPath)} ${state}`;
}

// Exactly the shape hookCommand() produces — never a user's own hook that merely
// mentions the script name.
const OURS = /^\/bin\/sh '(?:[^']|'\\'')*\/agentmob-status-hook\.sh' (?:busy|waiting|idle)$/;
const isOurs = (h: unknown): boolean =>
  typeof h === "object" && h !== null && typeof (h as HookCommand).command === "string" && OURS.test((h as HookCommand).command);

function asObject(x: unknown): Settings {
  return typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Settings) : {};
}

/** Removes AgentMob's hook commands (and groups left empty by that). */
function withoutOurs(groups: unknown): HookGroup[] {
  if (!Array.isArray(groups)) return [];
  const out: HookGroup[] = [];
  for (const g of groups) {
    const group = asObject(g);
    const hooks = Array.isArray(group.hooks) ? (group.hooks as unknown[]) : [];
    const kept = hooks.filter((h) => !isOurs(h)) as HookCommand[];
    if (kept.length === 0 && hooks.length > 0) continue; // group held only ours
    out.push({ ...(group as unknown as HookGroup), hooks: kept });
  }
  return out;
}

export function installHooks(settings: unknown, scriptPath: string): Settings {
  const s = { ...asObject(settings) };
  const hooks = { ...asObject(s.hooks) };
  for (const [event, state] of Object.entries(HOOK_EVENT_STATES) as [HookEvent, string][]) {
    const groups = withoutOurs(hooks[event]);
    groups.push({ matcher: "", hooks: [{ type: "command", command: hookCommand(scriptPath, state), timeout: 5 }] });
    hooks[event] = groups;
  }
  s.hooks = hooks;
  return s;
}

export function uninstallHooks(settings: unknown): Settings {
  const s = { ...asObject(settings) };
  const events = new Set(Object.keys(HOOK_EVENT_STATES));
  const hooks: Settings = {};
  for (const [event, groups] of Object.entries(asObject(s.hooks))) {
    if (!events.has(event)) {
      hooks[event] = groups;
      continue;
    }
    const kept = withoutOurs(groups);
    if (kept.length > 0) hooks[event] = kept;
  }
  s.hooks = hooks;
  return s;
}

/** Installed = every event has our command pointing at this exact script. */
export function hooksInstalled(settings: unknown, scriptPath: string): boolean {
  const hooks = asObject(asObject(settings).hooks);
  return (Object.entries(HOOK_EVENT_STATES) as [HookEvent, string][]).every(([event, state]) => {
    const groups = hooks[event];
    if (!Array.isArray(groups)) return false;
    return groups.some((g) => {
      const list = asObject(g).hooks;
      return Array.isArray(list) && list.some((h) => isOurs(h) && (h as HookCommand).command === hookCommand(scriptPath, state));
    });
  });
}

/**
 * The hook script. A no-op outside AgentMob; never blocks Claude for long; reads the
 * server address from the file next to itself (rewritten at every app start), so
 * panes that outlived an app restart still report.
 */
export const HOOK_SCRIPT = `#!/bin/sh
# AgentMob status hook for Claude Code. Installed by AgentMob; safe to delete.
# Does nothing unless run inside an AgentMob pane (AGENTMOB_SESSION_ID set).
[ -n "$AGENTMOB_SESSION_ID" ] || exit 0
case "$AGENTMOB_SESSION_ID" in *[!0-9a-f]*) exit 0 ;; esac
state="$1"
case "$state" in busy|waiting|idle) ;; *) exit 0 ;; esac
endpoint_file="$(dirname "$0")/status-endpoint"
if [ -r "$endpoint_file" ]; then url="$(cat "$endpoint_file")"; else url="$AGENTMOB_STATUS_URL"; fi
[ -n "$url" ] || exit 0
/usr/bin/curl -s -m 2 -o /dev/null -X POST -H 'content-type: application/json' \\
  --data "{\\"session\\":\\"$AGENTMOB_SESSION_ID\\",\\"state\\":\\"$state\\"}" "$url" || true
exit 0
`;
