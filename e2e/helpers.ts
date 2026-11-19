import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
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
  // Agent presets type a harmless echo, never a real CLI (a spec may override some).
  const presets = {
    claude: "echo fake-claude-started",
    copilot: "echo fake-copilot-started",
    codex: "echo fake-codex-started",
    ...(opts.env?.AGENTMOB_PRESET_COMMANDS ? (JSON.parse(opts.env.AGENTMOB_PRESET_COMMANDS) as Record<string, string>) : {}),
  };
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
      // Claude account folders ("~/…") live in a temp home, never the real one.
      AGENTMOB_HOME_DIR: join(userData, "home"),
      ELECTRON_RENDERER_URL: "", // always the built renderer, never a dev server
      ...opts.env,
      AGENTMOB_PRESET_COMMANDS: JSON.stringify(presets),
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
  // Type at a prompt: keys sent before bash's readline is up are echoed twice and
  // garble the line in screenshots ("echo m$ echo marker…"). Best effort, ≤5 s.
  await expect
    .poll(async () => (await paneText(pane)).trimEnd().endsWith("$"), { timeout: 5_000 })
    .toBe(true)
    .catch(() => undefined);
  await pane.locator(".xterm").click();
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
  await expect.poll(() => paneFlatText(pane), { timeout: 10_000 }).toMatch(expectText);
}

/**
 * Screenshot of the whole window *including* native WebContentsViews (previews).
 * `page.screenshot()` only captures the app's own page; previews are separate
 * layers, so this composites each visible view's capture at its bounds.
 */
export async function screenshotWithViews(app: ElectronApplication, path: string): Promise<void> {
  const b64 = await app.evaluate(async ({ BrowserWindow, nativeImage, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error("no window");
    const base = await win.webContents.capturePage();
    const { width: W, height: H } = base.getSize();
    const scale = W / win.getContentBounds().width;
    const out = Buffer.from(base.toBitmap());
    for (const child of win.contentView.children) {
      if (!(child instanceof WebContentsView) || child.webContents === win.webContents || !child.getVisible()) continue;
      const b = child.getBounds();
      const img = await child.webContents.capturePage();
      const { width: w, height: h } = img.getSize();
      if (w === 0 || h === 0) continue;
      const bmp = img.toBitmap();
      const ox = Math.round(b.x * scale);
      const oy = Math.round(b.y * scale);
      const cols = Math.max(0, Math.min(w, W - ox));
      for (let y = 0; y < h && oy + y < H; y++) bmp.copy(out, ((oy + y) * W + ox) * 4, y * w * 4, y * w * 4 + cols * 4);
    }
    return nativeImage.createFromBitmap(out, { width: W, height: H, scaleFactor: scale }).toPNG().toString("base64");
  });
  mkdirSync(SCREENS, { recursive: true });
  writeFileSync(path, Buffer.from(b64, "base64"));
}

/** The preview webContents of a session (by its partition), as seen from main. */
export async function previewInfo(
  app: ElectronApplication,
  sessionId: string,
): Promise<{ url: string; text: string; visible: boolean; bounds: { x: number; y: number; width: number; height: number } } | null> {
  return app.evaluate(async ({ BrowserWindow, session, WebContentsView }, id) => {
    const ses = session.fromPartition(`persist:agentmob-${id}`);
    const win = BrowserWindow.getAllWindows()[0];
    const view = win?.contentView.children.find(
      (c): c is InstanceType<typeof WebContentsView> => c instanceof WebContentsView && c.webContents.session === ses,
    );
    if (!view) return null;
    const text = await view.webContents.executeJavaScript("document.body ? document.body.innerText : ''").catch(() => "");
    return { url: view.webContents.getURL(), text: String(text), visible: view.getVisible(), bounds: view.getBounds() };
  }, sessionId);
}

/**
 * A tiny local web app for preview tests. `/` shows the cookie and the port;
 * `/set?v=x` sets cookie `who=x`; `/link` has an http link and a file: link;
 * `/opener` opens pop-ups and logs their messages + its own load count;
 * `/popup?msg=x[&stay]` posts `x` (+ its cookie) to its opener, then closes itself
 * unless `stay` is set.
 */
export async function startTestServer(): Promise<{ port: number; url: string; close: () => Promise<void> }> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const u = new URL(req.url ?? "/", "http://localhost");
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    if (u.pathname === "/set") headers["set-cookie"] = `who=${encodeURIComponent(u.searchParams.get("v") ?? "")}; Path=/`;
    const cookie = req.headers.cookie ?? "";
    const pages: Record<string, string> = {
      "/link": `<a id="web" href="/second">second</a> <a id="file" href="file:///etc/passwd">file</a>`,
      "/opener": `<h1>Opener</h1><p id="loads"></p><p id="got">got:</p>
        <script>
          sessionStorage.loads = String(Number(sessionStorage.loads || 0) + 1);
          document.getElementById("loads").textContent = "loads=" + sessionStorage.loads;
          window.addEventListener("message", (e) => { document.getElementById("got").textContent += " [" + e.data + "]"; });
          window.openPopup = (q) => window.open("/popup?" + q, "agentmob-test-popup", "width=420,height=320");
        </script>`,
      "/popup": `<h1>Popup ${u.searchParams.get("msg") ?? ""}</h1>
        <script>
          if (window.opener) window.opener.postMessage(${JSON.stringify(u.searchParams.get("msg") ?? "")} + " cookie=" + document.cookie, "*");
          ${u.searchParams.has("stay") ? "" : "setTimeout(() => window.close(), 400);"}
        </script>`,
    };
    const body = pages[u.pathname] ?? `<h1>AgentMob test page ${u.pathname}</h1><p id="cookie">cookie=[${cookie}]</p>`;
    res.writeHead(200, headers).end(`<!doctype html><title>test ${u.pathname}</title><body style="font:16px sans-serif;background:#fff">${body}</body>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    url: `http://localhost:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

/**
 * Clicks the last terminal row that starts with `prefix` (a link printed in the pane),
 * like a user: hover until xterm has detected the link (pointer cursor), then click.
 * Clicking right after the hover was flaky under load (iter-17).
 */
export async function clickLinkRow(pane: Locator, prefix: string, modifiers: ("Meta" | "Control")[] = []): Promise<void> {
  const row = pane.locator(".xterm-rows > div").filter({ hasText: new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`) }).last();
  await expect(row).toBeVisible();
  const box = await row.boundingBox();
  if (!box) throw new Error(`no terminal row starting with ${prefix}`);
  const page = pane.page();
  const x = box.x + 12;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 4, y);
  await page.mouse.move(x, y, { steps: 3 });
  // xterm marks the hovered link with a pointer cursor (on .xterm or its screen element).
  await expect(pane.locator(".xterm.xterm-cursor-pointer, .xterm .xterm-cursor-pointer").first()).toBeAttached({ timeout: 5_000 });
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.down();
  await page.mouse.up();
  for (const m of modifiers) await page.keyboard.up(m);
}
