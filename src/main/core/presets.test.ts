import { describe, expect, it } from "vitest";
import { isLaunchableAgent, parsePresetOverrides, presetCommand } from "./presets";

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
