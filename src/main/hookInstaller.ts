// Installs AgentMob's Claude Code status hook into the user-level settings.json
// (SPEC §4) — only after the user consented in a native dialog (see ipc.ts).
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { HookInstallStatus, Result } from "@shared/types";
import { HOOK_SCRIPT, HOOK_SCRIPT_NAME, hooksInstalled, installHooks } from "./core/claudeHooks";
import { writeFileAtomic, writeUserFile } from "./fsutil";

export function defaultClaudeSettingsPath(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.CLAUDE_CONFIG_DIR && env.CLAUDE_CONFIG_DIR.startsWith("/") ? env.CLAUDE_CONFIG_DIR : join(homedir(), ".claude");
  return join(dir, "settings.json");
}

export class HookInstaller {
  readonly scriptPath: string;

  constructor(
    userDataDir: string,
    readonly settingsPath: string,
  ) {
    this.scriptPath = join(userDataDir, HOOK_SCRIPT_NAME);
  }

  /** (Re)writes the hook script; cheap, done at every start so it stays current. */
  writeScript(): void {
    writeFileAtomic(this.scriptPath, HOOK_SCRIPT, 0o755);
  }

  status(): HookInstallStatus {
    const installed = (() => {
      try {
        return existsSync(this.settingsPath) && hooksInstalled(JSON.parse(readFileSync(this.settingsPath, "utf8")), this.scriptPath);
      } catch {
        return false;
      }
    })();
    return { installed, settingsPath: this.settingsPath };
  }

  install(): Result<HookInstallStatus> {
    let current: unknown = {};
    let seenMtime: number | null = null;
    if (existsSync(this.settingsPath)) {
      seenMtime = statSync(realpathSync(this.settingsPath)).mtimeMs;
      const text = readFileSync(this.settingsPath, "utf8");
      try {
        current = text.trim() ? JSON.parse(text) : {};
      } catch {
        return { ok: false, error: `${this.settingsPath} isn't valid JSON — AgentMob won't touch it.` };
      }
      const backup = `${this.settingsPath}.agentmob-backup`;
      if (!existsSync(backup)) copyFileSync(this.settingsPath, backup);
    } else {
      // A new account folder holds a login: private to the user.
      mkdirSync(dirname(this.settingsPath), { recursive: true, mode: 0o700 });
    }
    this.writeScript();
    const next = installHooks(current, this.scriptPath);
    try {
      // Writes through a symlinked settings.json, keeps its mode, and refuses if
      // Claude Code (or the user) changed it since we read it.
      writeUserFile(this.settingsPath, `${JSON.stringify(next, null, 2)}\n`, seenMtime);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    return { ok: true, value: this.status() };
  }
}
