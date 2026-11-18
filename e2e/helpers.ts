import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, expect, type ElectronApplication, type Locator, type Page } from "@playwright/test";

export const ROOT = resolve(__dirname, "..");
export const SCREENS = join(ROOT, ".artifacts/screens");
export const TEST_SOCKET = "agentmob-test";
export const FAKE_AGENT = join(ROOT, "scripts", "fake-agent.sh");

export interface Launched {
  app: ElectronApplication;
  page: Page;
  userData: string;
  /** Quits the app; keeps userData unless `cleanup` is true. */
  close: (cleanup?: boolean) => Promise<void>;
}

export interface LaunchOptions {
  /** Reuse a userData dir (to test restarts). Default: a fresh temp dir. */
  userData?: string;
  env?: Record<string, string>;
}

/** A temp dir with symlinks resolved (macOS /var → /private/var), so paths compare. */
export function tempDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

/**
 * Launches the built app (package.json "main" → out/main/index.js) with a throwaway
 * userData dir and the test tmux socket. Never touches the user's profile, repos or
 * default tmux server. Panes run a plain bash, not the user's shell config.
 */
export async function launchApp(opts: LaunchOptions = {}): Promise<Launched> {
  const userData = opts.userData ?? tempDir("agentmob-e2e-");
  // Never let a test touch the real ~/.claude/settings.json.
  const claudeSettings = join(userData, "claude-settings.json");
  const app = await electron.launch({
    // The project dir, not out/main/index.js: Electron then reads package.json
    // (name, version, "main": out/main/index.js) like the real app does.
    args: [ROOT],
    cwd: ROOT,
    env: {
      ...process.env,
      AGENTMOB_USER_DATA: userData,
      AGENTMOB_TMUX_SOCKET: TEST_SOCKET,
      AGENTMOB_SHELL: "/bin/bash --noprofile --norc",
      BASH_SILENCE_DEPRECATION_WARNING: "1",
      PS1: "$ ",
      AGENTMOB_CLAUDE_SETTINGS: claudeSettings,
      ELECTRON_RENDERER_URL: "", // always the built renderer, never a dev server
      ...opts.env,
    },
  });
  const page = await app.firstWindow();
  mkdirSync(SCREENS, { recursive: true });
  return {
    app,
    page,
    userData,
    close: async (cleanup = false) => {
      await app.close();
      if (cleanup) rmSync(userData, { recursive: true, force: true });
    },
  };
}

/** Kills only the e2e tmux server (`-L agentmob-test`). */
export function killTestTmux(): void {
  try {
    execFileSync("tmux", ["-L", TEST_SOCKET, "kill-server"], { stdio: "ignore" });
  } catch {
    // no server running
  }
}

export function testTmuxHasSession(name: string): boolean {
  try {
    execFileSync("tmux", ["-L", TEST_SOCKET, "has-session", "-t", `=${name}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** A git repo with one commit on `main`, in a temp dir. Returns its real path. */
export function makeTempRepo(name = "demo"): { root: string; repo: string } {
  const root = tempDir("agentmob-repo-");
  const repo = join(root, name);
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "e2e@example.invalid");
  git("config", "user.name", "AgentMob e2e");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "README.md"), "# demo\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return { root, repo };
}

/** Makes native message boxes answer with button `response` (0 = first button). */
export async function stubMessageBox(app: ElectronApplication, response: number): Promise<void> {
  await app.evaluate(({ dialog }, r) => {
    Object.assign(dialog, { showMessageBox: async () => ({ response: r, checkboxChecked: false }) });
  }, response);
}

/** Makes the next "Add repo" folder picker return `dir` (no native dialog in tests). */
export async function stubFolderPicker(app: ElectronApplication, dir: string): Promise<void> {
  await app.evaluate(({ dialog }, picked) => {
    Object.assign(dialog, {
      showOpenDialog: async () => ({ canceled: false, filePaths: [picked] }),
    });
  }, dir);
}

/**
 * xterm and Monaco render spaces as U+00A0. Use this instead of writing the escape
 * in each spec (iter-04: a written escape twice turned into a raw nbsp → lint error).
 */
export function normalizeSpaces(text: string): string {
  return text.replace(/\u00a0/g, " ");
}

/** Visible text of an xterm pane (DOM renderer rows), with nbsp normalised. */
export async function paneText(pane: Locator): Promise<string> {
  const rows = pane.locator(".xterm-rows");
  if ((await rows.count()) === 0) return "";
  return normalizeSpaces(await rows.innerText());
}

/** Pane text with soft wraps undone (narrow panes wrap long paths). */
export async function paneFlatText(pane: Locator): Promise<string> {
  return (await paneText(pane)).replace(/\n/g, "");
}

/** Types a command line into an xterm pane and waits for `expectText` (wrap-insensitive). */
export async function runInPane(page: Page, pane: Locator, command: string, expectText: string | RegExp): Promise<void> {
  await expect(pane).toHaveAttribute("data-status", "live");
  await pane.locator(".xterm").click();
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
  await expect.poll(() => paneFlatText(pane), { timeout: 10_000 }).toMatch(expectText);
}
