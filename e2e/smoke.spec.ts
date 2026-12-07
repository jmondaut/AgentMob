import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { launchApp, SCREENS, type Launched } from "./helpers";

let ctx: Launched;

test.beforeAll(async () => {
  ctx = await launchApp();
});

test.afterAll(async () => {
  await ctx?.close(true);
});

test("window opens, titled AgentMob, with the app root", async () => {
  const { app, page } = ctx;
  await expect(page.getByTestId("app-root")).toBeVisible();
  expect(await page.title()).toBe("AgentMob");
  const winTitle = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle());
  expect(winTitle).toBe("AgentMob");
  await page.screenshot({ path: join(SCREENS, "smoke.png") });
});

// Electron 45 has no webPreferences getter, so check the flags by their effects.
// (contextIsolation: contextBridge refuses to work without it, so the next test's
// window.agentmob proves it; nodeIntegration: no `require`/`process` in the page.)
test("main window's renderer process is OS-sandboxed", async () => {
  const sandboxed = await ctx.app.evaluate(({ app, BrowserWindow }) => {
    const pid = BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId();
    return app.getAppMetrics().find((m) => m.pid === pid)?.sandboxed;
  });
  expect(sandboxed).toBe(true);
});

test("renderer sees only the typed window.agentmob API, no Node", async () => {
  const seen = await ctx.page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return {
      keys: Object.keys(window.agentmob).sort(),
      electron: window.agentmob.versions.electron,
      app: window.agentmob.versions.app,
      frozen: Object.isFrozen(window.agentmob),
      require: typeof w["require"],
      process: typeof w["process"],
      electronApi: typeof w["electron"],
    };
  });
  // Tripwire: any new top-level API must be added here on purpose.
  expect(seen.keys).toEqual(["accounts", "agents", "diff", "extras", "files", "history", "hooks", "layout", "platform", "preview", "repos", "sessions", "state", "status", "terminals", "versions"]);
  expect(seen.electron).toMatch(/^\d+\.\d+\.\d+/);
  expect(seen.app).toBe((JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { version: string }).version);
  expect(seen.frozen).toBe(true);
  expect(seen.require).toBe("undefined");
  expect(seen.process).toBe("undefined");
  expect(seen.electronApi).toBe("undefined");
  await expect(ctx.page.getByTestId("statusbar")).toContainText(`Electron ${seen.electron}`);
});

test("built renderer ships the strict CSP (no local WebSockets)", async () => {
  const csp = await ctx.page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(csp).toContain("connect-src 'self';");
  expect(csp).toContain("form-action 'none'");
  expect(csp).not.toContain("ws:");
});

test("pop-ups are denied and the window can't navigate away", async () => {
  const { app, page } = ctx;
  const before = page.url();
  const popupBlocked = await page.evaluate(() => window.open("https://example.com") === null);
  expect(popupBlocked).toBe(true);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await page.evaluate(() => {
    window.location.href = "https://example.com/";
  });
  await page.waitForTimeout(300);
  expect(page.url()).toBe(before);
});
