// A packaged AgentMob opened from Finder gets launchd's minimal PATH. Ask the user's
// login shell once at start (like VS Code does) so agent CLIs installed with nvm,
// mise, Homebrew… are found. Bounded: a slow or broken rc file can't hold the app up.
import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { isTrustedDir, loginShell, mergePath, parseShellPath, SHELL_PATH_COMMAND } from "./core/shellPath";

const TIMEOUT_MS = 3000;
const MAX_OUTPUT = 256 * 1024;

/** Resolves to true when PATH was updated; never rejects. */
export function adoptLoginShellPath(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    const timer: { id?: NodeJS.Timeout } = {};
    let child: ReturnType<typeof spawn> | undefined;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer.id);
      killGroup(); // the answer is in (or never coming): don't leave the shell behind
      resolve(ok);
    };
    const killGroup = () => {
      try {
        if (child?.pid && child.exitCode === null) process.kill(-child.pid, "SIGKILL");
      } catch {
        // already gone
      }
    };
    try {
      child = spawn(loginShell(env.SHELL), ["-l", "-i", "-c", SHELL_PATH_COMMAND], {
        // rc files can check this to skip slow or interactive work.
        env: { ...env, AGENTMOB_RESOLVING_ENVIRONMENT: "1" },
        stdio: ["ignore", "pipe", "ignore"],
        detached: true, // own process group: a timeout kills what the rc files started too
      });
    } catch {
      done(false);
      return;
    }
    timer.id = setTimeout(() => done(false), TIMEOUT_MS);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (out.length < MAX_OUTPUT) out += chunk;
      const dirs = parseShellPath(out);
      if (dirs) {
        env.PATH = mergePath(dirs.filter(trusted), env.PATH);
        done(true);
      }
    });
    child.on("error", () => done(false));
    child.on("close", () => done(false));
  });
}

/** Folders others can write to are skipped: git, tmux and claude are looked up here. */
function trusted(dir: string): boolean {
  try {
    const st = statSync(dir);
    return isTrustedDir({ uid: st.uid, mode: st.mode, isDirectory: st.isDirectory() }, process.getuid?.() ?? -1);
  } catch {
    return false;
  }
}
