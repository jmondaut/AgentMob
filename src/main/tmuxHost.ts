// tmux process glue: finds the binary, writes AgentMob's config, runs one-shot
// commands and spawns attach clients through node-pty. Always `-L <socket>`.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as pty from "node-pty";
import {
  attachArgs,
  captureHistoryArgs,
  captureScreenArgs,
  listSessionsArgs,
  detachedArgs,
  paneCommandArgs,
  sendKeysArgs,
  vimCommandArgs,
  clientEnv,
  hasSessionArgs,
  TMUX_CONFIG,
  tmuxSocketName,
  type AttachSpec,
  captureAllArgs,
  killSessionArgs,
} from "./core/tmux";
import { findExecutable, searchDirs } from "./which";

export class TmuxHost {
  readonly socket: string;
  readonly configPath: string;
  readonly bin: string;
  /** PATH for the tmux server: apps launched from Finder get a minimal PATH. */
  private readonly path: string;

  /** `socketOverride`: dev/test only (index.ts passes it only when unpackaged). */
  constructor(userDataDir: string, socketOverride: string | undefined, env: NodeJS.ProcessEnv = process.env) {
    this.socket = tmuxSocketName(socketOverride);
    const dirs = searchDirs(env.PATH);
    this.path = dirs.join(":");
    this.bin = findExecutable("tmux", dirs);
    mkdirSync(userDataDir, { recursive: true });
    this.configPath = join(userDataDir, "tmux.conf");
    writeFileSync(this.configPath, TMUX_CONFIG);
  }

  /** Re-applies the config to a server started by an older AgentMob run. */
  async reloadConfigIfRunning(): Promise<void> {
    await this.run(["-L", this.socket, "source-file", this.configPath]).catch(() => undefined);
  }

  async hasSession(name: string): Promise<boolean> {
    return this.run(hasSessionArgs(this.socket, name)).then(() => true, () => false);
  }

  /** Plain-text history + screen of a session ("" if it doesn't exist). */
  async captureAll(name: string): Promise<string> {
    return this.run(captureAllArgs(this.socket, name)).catch(() => "");
  }

  /** Stops one AgentMob tmux session (its shell and whatever runs in it). */
  async killSession(name: string): Promise<void> {
    if (await this.hasSession(name)) await this.run(killSessionArgs(this.socket, name));
  }

  async captureHistory(name: string): Promise<string> {
    return this.run(captureHistoryArgs(this.socket, name)).catch(() => "");
  }

  /** Creates the tmux session without attaching (for presets on a hidden tile). */
  async ensureSession(spec: Omit<AttachSpec, "socket" | "configPath">): Promise<void> {
    if (await this.hasSession(spec.sessionName)) return;
    try {
      await this.run(detachedArgs({ ...spec, socket: this.socket, configPath: this.configPath }));
    } catch (e) {
      // Created concurrently (e.g. the tile attached meanwhile): that's what we wanted.
      if (!(await this.hasSession(spec.sessionName))) throw e;
    }
  }

  /** Visible screen text of a session's pane ("" if it doesn't exist). */
  async captureScreen(name: string): Promise<string> {
    return this.run(captureScreenArgs(this.socket, name)).catch(() => "");
  }

  /** Names of all sessions on AgentMob's server (empty when no server runs). */
  async listSessions(): Promise<Set<string>> {
    const out = await this.run(listSessionsArgs(this.socket)).catch(() => "");
    return new Set(out.split("\n").map((l) => l.trim()).filter(Boolean));
  }

  /** Foreground command of the session's pane, e.g. "bash" or "node". */
  async paneCommand(sessionName: string): Promise<string> {
    return (await this.run(paneCommandArgs(this.socket, sessionName))).trim();
  }

  async sendKeys(sessionName: string, text: string): Promise<void> {
    for (const args of sendKeysArgs(this.socket, sessionName, text)) await this.run(args);
  }

  /** Runs an Ex command line in the vim running in the session's pane. */
  async vimCommand(sessionName: string, line: string): Promise<void> {
    for (const args of vimCommandArgs(this.socket, sessionName, line)) await this.run(args);
  }

  attach(spec: Omit<AttachSpec, "socket" | "configPath">, cols: number, rows: number): pty.IPty {
    const args = attachArgs({ ...spec, socket: this.socket, configPath: this.configPath });
    return pty.spawn(this.bin, args, {
      name: "xterm-256color",
      cols,
      rows,
      cwd: spec.cwd,
      env: this.env(),
    });
  }

  private env(): Record<string, string> {
    return clientEnv({ ...process.env, PATH: this.path });
  }

  private run(args: string[]): Promise<string> {
    if (!args.includes("-L")) throw new Error("tmux commands must name AgentMob's socket");
    return new Promise((resolve, reject) => {
      execFile(this.bin, args, { env: this.env(), timeout: 10_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout);
      });
    });
  }
}
