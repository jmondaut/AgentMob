import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentConfig } from "@shared/types";
import { Accounts } from "./accounts";

let home: string;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agentmob-accounts-")));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const agent = (over: Partial<AgentConfig>): AgentConfig => ({ id: "claude-x", name: "X", command: "claude", kind: "claude", claudeConfigDir: null, builtin: false, ...over });
const accountsFor = (a: AgentConfig) => new Accounts({ agent: (id) => (id === a.id ? a : undefined), home, testMode: true });

describe("Accounts folder checks", () => {
  it("signs in a plain claude folder inside home", async () => {
    mkdirSync(join(home, ".claude-x"));
    const res = await accountsFor(agent({ claudeConfigDir: join(home, ".claude-x") })).status("claude-x");
    expect(res).toEqual({ ok: true, value: { loggedIn: false } });
  });

  it("refuses a .claude-named link that leads to another folder (~/.ssh)", async () => {
    mkdirSync(join(home, ".ssh"));
    symlinkSync(join(home, ".ssh"), join(home, ".claude-x"));
    const accounts = accountsFor(agent({ claudeConfigDir: join(home, ".claude-x") }));
    for (const call of [accounts.status("claude-x"), accounts.login("claude-x"), accounts.logout("claude-x")]) {
      const res = await call;
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("isn't a Claude Code folder");
    }
  });

  it("refuses a link that leads outside home", async () => {
    const outside = realpathSync(mkdtempSync(join(tmpdir(), "agentmob-outside-")));
    try {
      symlinkSync(outside, join(home, ".claude-x"));
      const res = await accountsFor(agent({ claudeConfigDir: join(home, ".claude-x") })).status("claude-x");
      expect(res.ok).toBe(false);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("refuses wrapper commands and relative binaries", async () => {
    for (const command of ["env X=1 claude", "./claude"]) {
      const res = await accountsFor(agent({ command })).status("claude-x");
      expect(res.ok).toBe(false);
    }
  });
});
