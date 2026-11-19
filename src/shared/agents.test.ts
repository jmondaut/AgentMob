import { describe, expect, it } from "vitest";
import { agentLabel, DEFAULT_AGENTS, newAgentId, SHELL_AGENT } from "./agents";

describe("agents", () => {
  it("labels shell, configured and removed agents", () => {
    expect(agentLabel(DEFAULT_AGENTS, SHELL_AGENT)).toBe("Shell");
    expect(agentLabel(DEFAULT_AGENTS, "claude")).toBe("Claude Code");
    expect(agentLabel(DEFAULT_AGENTS, "aider")).toBe("aider (removed)");
  });

  it("makes unique slug ids from names, never 'shell'", () => {
    expect(newAgentId("Claude (work)", ["claude"])).toBe("claude-work");
    expect(newAgentId("Claude (work)", ["claude-work"])).toBe("claude-work-2");
    expect(newAgentId("Shell", [])).toBe("shell-2");
    expect(newAgentId("✨", [])).toBe("agent");
    expect(newAgentId("Élan", [])).toBe("elan");
  });
});
