import { describe, expect, it } from "vitest";
import { isLaunchableAgent, parsePresetOverrides, presetCommand, withTestFallbacks } from "./presets";

describe("presets", () => {
  it("default to the CLI names", () => {
    expect(presetCommand("claude", {})).toBe("claude");
    expect(presetCommand("copilot", {})).toBe("copilot");
    expect(presetCommand("codex", {})).toBe("codex");
  });

  it("accept a JSON override for known agents only", () => {
    const o = parsePresetOverrides('{"claude":"echo fake","shell":"x","codex":"a\\nb","copilot":5}');
    expect(o).toEqual({ claude: "echo fake" });
    expect(presetCommand("claude", o)).toBe("echo fake");
    expect(presetCommand("codex", o)).toBe("codex");
  });

  it("ignore bad override input", () => {
    expect(parsePresetOverrides(undefined)).toEqual({});
    expect(parsePresetOverrides("not json")).toEqual({});
    expect(parsePresetOverrides("[1]")).toEqual({});
  });

  it("know which agents are launchable", () => {
    expect(isLaunchableAgent("claude")).toBe(true);
    expect(isLaunchableAgent("shell")).toBe(false);
    expect(isLaunchableAgent(1)).toBe(false);
  });
});

describe("withTestFallbacks", () => {
  it("leaves overrides alone outside tests", () => {
    expect(withTestFallbacks({ claude: "echo x" }, false)).toEqual({ claude: "echo x" });
  });

  it("never lets a test start a real agent", () => {
    const p = withTestFallbacks({ claude: "echo fake" }, true);
    expect(p.claude).toBe("echo fake");
    for (const agent of ["copilot", "codex"] as const) {
      expect(p[agent]).toMatch(/^echo "agentmob-test: /);
      expect(presetCommand(agent, p)).not.toBe(agent);
    }
  });
});
