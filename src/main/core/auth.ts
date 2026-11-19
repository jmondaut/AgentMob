// Claude Code account sign-in state, from `claude auth status --json` (SPEC §2).
import type { AccountAuth } from "@shared/types";

/** Parses the JSON `claude auth status` prints; anything unexpected = signed out. */
export function parseAuthStatus(stdout: string): AccountAuth {
  try {
    const raw: unknown = JSON.parse(stdout);
    if (typeof raw !== "object" || raw === null) return { loggedIn: false };
    const o = raw as Record<string, unknown>;
    if (o.loggedIn !== true) return { loggedIn: false };
    // eslint-disable-next-line no-control-regex
    const str = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\x00-\x1f\x7f]/.test(v) ? v : undefined);
    return { loggedIn: true, email: str(o.email), method: str(o.authMethod) };
  } catch {
    return { loggedIn: false };
  }
}

/**
 * The binary an agent's command starts with, when it is a plain program name or
 * absolute path (no shell syntax): `claude`, `/opt/homebrew/bin/claude`. A wrapper
 * (`env X=1 claude`, `~/bin/x | y`) returns null — AgentMob won't guess how to sign in.
 */
export function authBinary(command: string): string | null {
  const first = command.trim().split(/\s+/)[0] ?? "";
  return /^[A-Za-z0-9_./+-]+$/.test(first) ? first : null;
}
