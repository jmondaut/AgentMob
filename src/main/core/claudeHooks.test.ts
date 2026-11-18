import { describe, expect, it } from "vitest";
import { HOOK_SCRIPT, hookCommand, hooksInstalled, installHooks, shellQuote, uninstallHooks } from "./claudeHooks";

const SCRIPT = "/Users/me/Library/Application Support/agentmob/agentmob-status-hook.sh";

const userSettings = {
  model: "opus",
  permissions: { allow: ["Bash(ls)"] },
  hooks: {
    Stop: [{ matcher: "", hooks: [{ type: "command", command: "say done" }] }],
    PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "prettier" }] }],
  },
};

describe("installHooks", () => {
  it("adds one command per event and keeps everything else", () => {
    const s = installHooks(userSettings, SCRIPT) as typeof userSettings & { hooks: Record<string, unknown[]> };
    expect(s.model).toBe("opus");
    expect(s.permissions).toEqual({ allow: ["Bash(ls)"] });
    expect(s.hooks.PostToolUse).toEqual(userSettings.hooks.PostToolUse);
    expect(s.hooks.Stop).toEqual([
      { matcher: "", hooks: [{ type: "command", command: "say done" }] },
      { matcher: "", hooks: [{ type: "command", command: hookCommand(SCRIPT, "idle"), timeout: 5 }] },
    ]);
    expect(Object.keys(s.hooks).sort()).toEqual(["Notification", "PostToolUse", "PreToolUse", "Stop", "UserPromptSubmit"]);
    expect(hooksInstalled(s, SCRIPT)).toBe(true);
  });

  it("is idempotent and moves to a new script path", () => {
    const once = installHooks(userSettings, SCRIPT);
    expect(installHooks(once, SCRIPT)).toEqual(once);
    const moved = installHooks(once, "/other/agentmob-status-hook.sh");
    expect(hooksInstalled(moved, "/other/agentmob-status-hook.sh")).toBe(true);
    expect(JSON.stringify(moved)).not.toContain("Application Support");
  });

  it("works on empty or garbage settings", () => {
    expect(hooksInstalled(installHooks({}, SCRIPT), SCRIPT)).toBe(true);
    expect(hooksInstalled(installHooks(null, SCRIPT), SCRIPT)).toBe(true);
    expect(hooksInstalled(installHooks({ hooks: "x" }, SCRIPT), SCRIPT)).toBe(true);
  });
});

describe("ownership", () => {
  it("never touches a user hook that only mentions the script name", () => {
    const mine = { matcher: "", hooks: [{ type: "command", command: "echo agentmob-status-hook.sh is great" }] };
    const s = installHooks({ hooks: { Stop: [mine] } }, SCRIPT) as { hooks: Record<string, unknown[]> };
    expect(s.hooks.Stop?.[0]).toEqual(mine);
    expect((uninstallHooks(s) as { hooks: Record<string, unknown[]> }).hooks.Stop).toEqual([mine]);
  });
  it("recognises its own commands for paths with quotes", () => {
    const odd = "/Users/o'neil/x/agentmob-status-hook.sh";
    expect(hooksInstalled(installHooks({}, odd), odd)).toBe(true);
    expect(uninstallHooks(installHooks({}, odd))).toEqual({ hooks: {} });
  });
});

describe("uninstallHooks / hooksInstalled", () => {
  it("removes only AgentMob's commands", () => {
    const back = uninstallHooks(installHooks(userSettings, SCRIPT));
    expect(back).toEqual(userSettings);
    expect(hooksInstalled(back, SCRIPT)).toBe(false);
  });
  it("reports partial installs as not installed", () => {
    const s = installHooks({}, SCRIPT) as { hooks: Record<string, unknown> };
    delete s.hooks.Notification;
    expect(hooksInstalled(s, SCRIPT)).toBe(false);
  });
});

describe("commands and script", () => {
  it("quote paths with spaces and quotes", () => {
    expect(shellQuote("/a b/c'd")).toBe(`'/a b/c'\\''d'`);
    expect(hookCommand("/x y/s.sh", "busy")).toBe("/bin/sh '/x y/s.sh' busy");
  });
  it("is a no-op without AGENTMOB_SESSION_ID and only posts known states", () => {
    expect(HOOK_SCRIPT).toContain('[ -n "$AGENTMOB_SESSION_ID" ] || exit 0');
    expect(HOOK_SCRIPT).toContain("busy|waiting|idle");
    expect(HOOK_SCRIPT).toContain("-m 2");
  });
});
