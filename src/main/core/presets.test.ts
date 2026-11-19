import { describe, expect, it } from "vitest";
import { DEFAULT_AGENTS } from "@shared/agents";
import type { AgentConfig } from "@shared/types";
import { accountFolderKind, commandError, isAgentId, isClaudeFolderName, isSessionAgent, launchCommand, loadAgents, parseAgentList, parsePresetOverrides, resolveConfigDir, shQuote } from "./presets";

const HOME = "/Users/me";
const work = { id: "claude-work", name: "Claude (work)", command: "claude", kind: "claude", claudeConfigDir: "~/.claude-work" };

describe("ids", () => {
  it("are slugs; 'shell' is reserved for sessions", () => {
    expect(isAgentId("claude-work")).toBe(true);
    expect(isAgentId("shell")).toBe(false);
    expect(isAgentId("Claude")).toBe(false);
    expect(isAgentId("-x")).toBe(false);
    expect(isSessionAgent("shell")).toBe(true);
    expect(isSessionAgent("aider")).toBe(true);
    expect(isSessionAgent("../x")).toBe(false);
  });
});

describe("commandError", () => {
  it("accepts one printable line", () => {
    expect(commandError("aider --model sonnet")).toBeNull();
  });
  it("refuses empty, multi-line, control characters and very long commands", () => {
    expect(commandError("  ")).not.toBeNull();
    expect(commandError("claude\nrm -rf ~")).not.toBeNull();
    expect(commandError("claude\x1b[2J")).not.toBeNull();
    expect(commandError("x".repeat(501))).not.toBeNull();
    expect(commandError(42)).not.toBeNull();
  });
});

describe("resolveConfigDir", () => {
  it("expands ~ and normalises, inside the home folder", () => {
    expect(resolveConfigDir("~/.claude-work", HOME)).toEqual({ ok: true, value: "/Users/me/.claude-work" });
    expect(resolveConfigDir("/Users/me/profiles/.claude-work/", HOME)).toEqual({ ok: true, value: "/Users/me/profiles/.claude-work" });
    expect(resolveConfigDir("~/claude-personal", HOME)).toEqual({ ok: true, value: "/Users/me/claude-personal" });
  });
  it("refuses the home folder itself, anything outside it, relative paths and ..", () => {
    for (const bad of ["~", "/Users/me", "/etc/claude", "/Users/meX/.claude", ".claude-work", "~/../other/.claude", "", "~/.ssh", "~/Documents", "~/.claude-w\nork", "~/.claude\x1b[2J"]) {
      expect(resolveConfigDir(bad, HOME).ok).toBe(false);
    }
  });
});

describe("accountFolderKind", () => {
  it("tells a new, a Claude Code and an unrelated folder apart", () => {
    expect(accountFolderKind(null)).toBe("new");
    expect(accountFolderKind([])).toBe("new");
    expect(accountFolderKind(["settings.json", "projects"])).toBe("claude");
    expect(accountFolderKind(["id_rsa", "known_hosts"])).toBe("other");
  });
});

describe("parseAgentList", () => {
  it("accepts the defaults plus a Claude account", () => {
    const res = parseAgentList([...DEFAULT_AGENTS, work], HOME);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.at(-1)).toEqual({ ...work, claudeConfigDir: "/Users/me/.claude-work", builtin: false });
    }
  });

  it("decides builtin and built-ins' kind itself", () => {
    const res = parseAgentList([{ ...DEFAULT_AGENTS[0], kind: "other", builtin: false }, ...DEFAULT_AGENTS.slice(1), { ...work, id: "x", name: "X", builtin: true }], HOME);
    expect(res.ok && res.value[0]?.kind).toBe("claude");
    expect(res.ok && res.value[0]?.builtin).toBe(true);
    expect(res.ok && res.value[3]?.builtin).toBe(false);
  });

  it("keeps a config folder only for Claude agents", () => {
    const res = parseAgentList([...DEFAULT_AGENTS, { id: "aider", name: "Aider", command: "aider", kind: "other", claudeConfigDir: "~/.x" }], HOME);
    expect(res.ok && res.value.at(-1)?.claudeConfigDir).toBeNull();
  });

  it("refuses removing a built-in, duplicates and bad fields", () => {
    expect(parseAgentList(DEFAULT_AGENTS.slice(1), HOME)).toMatchObject({ ok: false, error: expect.stringContaining("Claude Code can't be removed") });
    expect(parseAgentList([...DEFAULT_AGENTS, work, work], HOME).ok).toBe(false);
    expect(parseAgentList([...DEFAULT_AGENTS, { ...work, id: "other", name: "claude code" }], HOME).ok).toBe(false);
    expect(parseAgentList([...DEFAULT_AGENTS, { ...work, claudeConfigDir: "/tmp/x" }], HOME).ok).toBe(false);
    expect(parseAgentList([...DEFAULT_AGENTS, { ...work, command: "a\nb" }], HOME).ok).toBe(false);
    expect(parseAgentList("nope", HOME).ok).toBe(false);
  });
});

describe("loadAgents", () => {
  it("seeds the defaults on first run", () => {
    expect(loadAgents(undefined, HOME)).toEqual(DEFAULT_AGENTS);
  });
  it("keeps valid entries, drops damaged ones, restores missing built-ins", () => {
    const loaded = loadAgents([DEFAULT_AGENTS[1], { id: "BAD" }, { ...work, claudeConfigDir: "/Users/me/.claude-work" }], HOME);
    expect(loaded.map((a) => a.id)).toEqual(["claude", "codex", "copilot", "claude-work"]);
  });
});

describe("launchCommand", () => {
  const account: AgentConfig = { id: "claude-work", name: "W", command: "claude --continue", kind: "claude", claudeConfigDir: "/Users/me/it's work", builtin: false };

  it("types the command, with the account folder as a quoted one-command variable", () => {
    expect(launchCommand(DEFAULT_AGENTS[1] as AgentConfig, {}, false)).toBe("copilot");
    expect(launchCommand(account, {}, false)).toBe(`CLAUDE_CONFIG_DIR='/Users/me/it'\\''s work' claude --continue`);
  });

  it("never types a real command under test", () => {
    expect(launchCommand(account, { "claude-work": "echo fake" }, true)).toBe(`CLAUDE_CONFIG_DIR='/Users/me/it'\\''s work' echo fake`);
    expect(launchCommand(DEFAULT_AGENTS[2] as AgentConfig, {}, true)).toMatch(/^echo "agentmob-test: /);
  });

  it("quotes for POSIX shells", () => {
    expect(shQuote("a b")).toBe("'a b'");
    expect(shQuote("it's")).toBe(`'it'\\''s'`);
  });
});

describe("parsePresetOverrides", () => {
  it("keeps one-line commands for valid ids", () => {
    expect(parsePresetOverrides(JSON.stringify({ claude: "echo a", "claude-work": "echo b", shell: "echo c", Bad: "x", codex: "a\nb" }))).toEqual({
      claude: "echo a",
      "claude-work": "echo b",
    });
    expect(parsePresetOverrides("not json")).toEqual({});
    expect(parsePresetOverrides(undefined)).toEqual({});
  });
});

describe("isClaudeFolderName", () => {
  it("accepts Claude-named folders and refuses the rest", () => {
    for (const d of ["/h/.claude", "/h/.claude-work", "/h/claude-personal"]) expect(isClaudeFolderName(d)).toBe(true);
    for (const d of ["/h/.ssh", "/h/Documents", "/h/my.claude"]) expect(isClaudeFolderName(d)).toBe(false);
  });
});
