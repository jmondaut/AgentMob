// A repository's own git settings (.git/config, its worktree config and includes) can
// name programs git runs. AgentMob runs `git status`/`diff` on every added repository
// every few seconds, so settings that run a program *during that polling* (or during
// the fetch a new session may do) are shown to the user before the repo is added.
// Settings that only run on things the user does themselves (hooks on commit, their
// own sshCommand or credential helper for a work account…) aren't flagged: they're as
// common in legitimate repos as they'd be in a hostile one.

export interface RiskySetting {
  readonly key: string;
  readonly value: string;
}

const RISKY: readonly RegExp[] = [
  /^filter\..+\.(clean|smudge|process)$/i, // run on status / diff / checkout
  /^core\.fsmonitor$/i, // run on status (AgentMob turns it off; your shell prompt may not)
  /^remote\..+\.(uploadpack|receivepack)$/i, // run on fetch / push
  /^core\.gitproxy$/i, // run on fetch
];

/** git-lfs's own filters: present in many real repositories, not worth a warning. */
const isGitLfs = (key: string, value: string) => /^filter\.lfs\./i.test(key) && /^git-lfs\s/.test(value.trim());

/** `core.fsmonitor=true/false` selects git's built-in daemon, not a program. */
const isBoolean = (value: string) => /^(true|false|yes|no|on|off|1|0)$/i.test(value.trim());

/**
 * Risky settings from `git config --list --show-scope --includes -z` output, keeping only
 * the repository's own scopes (local, worktree) — not the user's global config.
 */
export function riskyRepoSettings(listZ: string): RiskySetting[] {
  // With -z and --show-scope each setting is "scope\0key\nvalue\0".
  const tokens = listZ.split("\0");
  const out: RiskySetting[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const scope = tokens[i] ?? "";
    const rest = tokens[i + 1] ?? "";
    if (!SCOPES.has(scope)) return out; // not the format we asked for: stop, don't guess
    if (scope !== "local" && scope !== "worktree") continue;
    const nl = rest.indexOf("\n");
    const key = nl === -1 ? rest : rest.slice(0, nl);
    const value = nl === -1 ? "" : rest.slice(nl + 1);
    if (!RISKY.some((r) => r.test(key))) continue;
    if (/^core\.fsmonitor$/i.test(key) && isBoolean(value)) continue;
    if (isGitLfs(key, value)) continue;
    out.push({ key, value });
  }
  return out;
}

const SCOPES = new Set(["system", "global", "local", "worktree", "command", "unknown"]);

/** Native dialog before adding such a repository. Button 0 adds, 1 (default, Esc) cancels. */
export function riskyRepoPrompt(name: string, settings: readonly RiskySetting[]): { message: string; detail: string; buttons: string[] } {
  const shown = settings.slice(0, 6).map((s) => `  • ${s.key} = ${oneLine(s.value)}`);
  const more = settings.length - shown.length;
  return {
    message: `${name}'s git settings run programs`,
    detail:
      "This repository's own configuration (.git/config) names programs git will run:\n" +
      shown.join("\n") +
      (more > 0 ? `\n  … and ${more} more` : "") +
      "\n\nAgentMob runs git in each repository every few seconds, so these would run " +
      "as soon as it's added. Add it only if you trust where this repository came from.",
    buttons: ["Add anyway", "Cancel"],
  };
}

function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  const flat = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
}
