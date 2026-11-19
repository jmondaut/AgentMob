// Sign-in for Claude Code accounts (SPEC §2): runs Claude Code's own `claude auth …`
// with CLAUDE_CONFIG_DIR set to the account's folder, so the login lands there.
// AgentMob never sees a credential: the CLI talks to the browser and writes its own files.
import { execFile, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import type { AccountAuth, AgentConfig, Result } from "@shared/types";
import { authBinary, parseAuthStatus } from "./core/auth";
import { isClaudeFolderName } from "./core/presets";
import { findExecutable, searchDirs } from "./which";

const LOGIN_TIMEOUT_MS = 5 * 60_000;
const STATUS_TIMEOUT_MS = 20_000;

const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export interface AccountsOptions {
  readonly agent: (id: string) => AgentConfig | undefined;
  readonly home: string;
  /** Tests: never run the real CLI; a marker file in the folder stands in for a login. */
  readonly testMode: boolean;
}

export class Accounts {
  private readonly logins = new Map<string, ChildProcess | "fake">();

  constructor(private readonly opts: AccountsOptions) {}

  /** The account's folder: main resolves it from the agent id, never from the renderer. */
  private target(agentId: string, create: boolean): Result<{ binary: string; dir: string | null }> {
    const agent = this.opts.agent(agentId);
    if (!agent || agent.kind !== "claude") return fail("not a Claude Code agent");
    const binary = authBinary(agent.command);
    if (!binary) return fail(`AgentMob can only sign in a plain "claude" command; “${agent.command}” starts with something else.`);
    if (!agent.claudeConfigDir) return { ok: true, value: { binary, dir: null } };
    let dir = agent.claudeConfigDir;
    try {
      if (!existsSync(dir)) {
        if (!create) return { ok: true, value: { binary, dir } };
        mkdirSync(dir, { recursive: true, mode: 0o700 }); // holds a login: private to the user
      }
      dir = realpathSync(dir);
      if (!statSync(dir).isDirectory()) return fail(`${agent.claudeConfigDir} isn't a folder.`);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
    const rel = relative(this.opts.home, dir);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return fail(`${agent.claudeConfigDir} leads outside your home folder: AgentMob won't sign in there.`);
    // The name rule was checked on the typed path; a symlink (~/.claude-x -> ~/.ssh) must not dodge it.
    if (!isClaudeFolderName(dir)) return fail(`${agent.claudeConfigDir} is a link to ${dir}, which isn't a Claude Code folder (its name must start with ".claude"): AgentMob won't sign in there.`);
    return { ok: true, value: { binary, dir } };
  }

  private run(binary: string, args: string[], dir: string | null, timeout: number, track?: string): Promise<{ stdout: string; ok: boolean; missing?: true }> {
    const env = { ...process.env };
    if (dir) env.CLAUDE_CONFIG_DIR = dir;
    else delete env.CLAUDE_CONFIG_DIR;
    const bin = binary.includes("/") ? binary : findExecutable(binary, [...searchDirs(process.env.PATH), join(this.opts.home, ".local/bin")]);
    // Not found: say so, don't let execFile search a PATH that may hold relative entries.
    if (bin === binary && !binary.includes("/")) return Promise.resolve({ stdout: "", ok: false, missing: true });
    return new Promise((resolve) => {
      const child = execFile(bin, args, { env, timeout, maxBuffer: 1 << 20, stdio: ["ignore", "pipe", "pipe"] } as never, (err, stdout) => {
        if (track && this.logins.get(track) === child) this.logins.delete(track);
        resolve({ stdout: String(stdout), ok: !err });
      });
      child.stdin?.end(); // never wait for input (a paste-code prompt would hang until the timeout)
      if (track) this.logins.set(track, child);
    });
  }

  async status(agentId: string): Promise<Result<AccountAuth>> {
    const t = this.target(agentId, false);
    if (!t.ok) return t;
    const { binary, dir } = t.value;
    if (this.opts.testMode) return { ok: true, value: this.fakeStatus(dir) };
    // `auth status` exits 1 when signed out but still prints the JSON.
    const out = await this.run(binary, ["auth", "status", "--json"], dir, STATUS_TIMEOUT_MS);
    return { ok: true, value: parseAuthStatus(out.stdout) };
  }

  async login(agentId: string): Promise<Result<AccountAuth>> {
    if (this.logins.has(agentId)) return fail("A sign-in for this account is already in progress.");
    const t = this.target(agentId, true);
    if (!t.ok) return t;
    const { binary, dir } = t.value;
    if (this.opts.testMode) {
      this.logins.set(agentId, "fake");
      await new Promise((r) => setTimeout(r, 300));
      const cancelled = !this.logins.delete(agentId);
      if (cancelled) return fail("Sign-in cancelled.");
      if (dir) writeFileSync(join(dir, ".credentials.json"), "{}", { mode: 0o600 });
      return { ok: true, value: this.fakeStatus(dir) };
    }
    const out = await this.run(binary, ["auth", "login"], dir, LOGIN_TIMEOUT_MS, agentId);
    if (out.missing) return fail(`Couldn't find the "${binary}" command. Install Claude Code, or start it once from a terminal to check it runs.`);
    const status = await this.status(agentId);
    if (status.ok && status.value.loggedIn) return status;
    return fail(out.ok ? "Sign-in didn't finish." : "Sign-in was cancelled or didn't finish.");
  }

  /** App quit: don't leave `claude auth login` (and its browser callback server) running. */
  cancelAll(): void {
    for (const [id, p] of this.logins) {
      if (p !== "fake") p.kill();
      this.logins.delete(id);
    }
  }

  cancelLogin(agentId: string): Result<null> {
    const p = this.logins.get(agentId);
    if (p === "fake") this.logins.delete(agentId);
    else p?.kill();
    return { ok: true, value: null };
  }

  async logout(agentId: string): Promise<Result<AccountAuth>> {
    const t = this.target(agentId, false);
    if (!t.ok) return t;
    const { binary, dir } = t.value;
    if (this.opts.testMode) {
      if (dir) rmSync(join(dir, ".credentials.json"), { force: true });
      return { ok: true, value: this.fakeStatus(dir) };
    }
    await this.run(binary, ["auth", "logout"], dir, STATUS_TIMEOUT_MS);
    return this.status(agentId);
  }

  private fakeStatus(dir: string | null): AccountAuth {
    return dir && existsSync(join(dir, ".credentials.json")) ? { loggedIn: true, email: "test@example.com", method: "claude.ai" } : { loggedIn: false };
  }
}
