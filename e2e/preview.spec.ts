import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  killTestTmux,
  launchApp,
  makeTempRepo,
  previewInfo,
  runInPane,
  SCREENS,
  screenshotWithViews,
  startTestServer,
  stubFolderPicker,
  tempDir,
  type Launched,
} from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;
let server: Awaited<ReturnType<typeof startTestServer>>;
let externalLog: string;
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-preview-");
  externalLog = join(userData, "external-opens.log");
  server = await startTestServer();
  ctx = await launchApp({ userData, env: { AGENTMOB_EXTERNAL_OPEN_LOG: externalLog } });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  await server?.close();
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const tileFor = (page: Page, branch: string): Locator =>
  page.getByTestId("tile").filter({ has: page.getByTestId("tile-header").filter({ hasText: `– ${branch}` }) });

async function newSession(page: Page, branch: string) {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
  ids[branch] = (await tileFor(page, branch).getAttribute("data-session-id")) ?? "";
}

/** Clicks the first terminal row that starts with `prefix` (a link the shell printed). */
async function clickLinkRow(pane: Locator, prefix: string, modifiers: ("Meta" | "Control")[] = []) {
  const row = pane.locator(".xterm-rows > div").filter({ hasText: new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`) }).last();
  const box = await row.boundingBox();
  if (!box) throw new Error(`no terminal row starting with ${prefix}`);
  // xterm's screen layer sits above the rows: use real mouse coordinates, like a user.
  const page = pane.page();
  const x = box.x + 12;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 4, y);
  await page.mouse.move(x, y, { steps: 3 }); // hover lets the link provider detect the link
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.down();
  await page.mouse.up();
  for (const m of modifiers) await page.keyboard.up(m);
}

async function goTo(page: Page, branch: string, typed: string) {
  const tile = tileFor(page, branch);
  await tile.getByTestId("tab-preview").click();
  await tile.getByTestId("browser-url").fill(typed);
  await tile.getByTestId("browser-url").press("Enter");
}

const pageText = async (branch: string) => (await previewInfo(ctx.app, ids[branch] ?? ""))?.text ?? "";

test("clicking a localhost link printed in the shell opens it in that tile's preview", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await newSession(page, "feat/a");
  await newSession(page, "feat/b");

  const a = tileFor(page, "feat/a");
  await runInPane(page, a.getByTestId("pane-shell"), `echo; echo ${server.url}/set?v=alice`, "v=alice");
  await clickLinkRow(a.getByTestId("pane-shell"), server.url);
  await expect(a.getByTestId("tab-preview")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => pageText("feat/a"), { timeout: 10_000 }).toContain("AgentMob test page /set");
  await expect(a.getByTestId("browser-url")).toHaveValue(`${server.url}/set?v=alice`);
  // The view sits over this tile's preview area.
  expect((await previewInfo(app, ids["feat/a"] ?? ""))?.visible).toBe(true);
  // The other session got nothing.
  expect(await previewInfo(app, ids["feat/b"] ?? "")).toBeNull();
});

test("the URL bar normalises `localhost:<port>` and each session keeps its own cookies", async () => {
  const { page } = ctx;
  await goTo(page, "feat/a", `localhost:${server.port}/`);
  await expect.poll(() => pageText("feat/a")).toContain("cookie=[who=alice]");

  await goTo(page, "feat/b", `localhost:${server.port}/`);
  await expect.poll(() => pageText("feat/b")).toContain("cookie=[]");
  await goTo(page, "feat/b", `localhost:${server.port}/set?v=bob`);
  await expect.poll(() => pageText("feat/b")).toContain("/set");
  await goTo(page, "feat/b", `localhost:${server.port}/`);
  await expect.poll(() => pageText("feat/b")).toContain("cookie=[who=bob]");

  await tileFor(page, "feat/a").getByTestId("browser-reload").click();
  await expect.poll(() => pageText("feat/a")).toContain("cookie=[who=alice]");
  await screenshotWithViews(ctx.app, join(SCREENS, "preview-two-sessions.png"));
});

test("Cmd+click on a link opens it in Chrome instead (recorded, not launched, in tests)", async () => {
  const { page } = ctx;
  const a = tileFor(page, "feat/a");
  await runInPane(page, a.getByTestId("pane-shell"), `echo; echo ${server.url}/external`, "/external");
  await clickLinkRow(a.getByTestId("pane-shell"), `${server.url}/external`, ["Meta"]);
  await expect.poll(() => (existsSync(externalLog) ? readFileSync(externalLog, "utf8") : "")).toContain(`${server.url}/external`);
  expect(await pageText("feat/a")).not.toContain("/external");
});

test("previews only go to web URLs", async () => {
  const { page } = ctx;
  await goTo(page, "feat/a", "file:///etc/passwd");
  await expect(tileFor(page, "feat/a").getByTestId("browser-error")).toContainText("Not a web address");

  await goTo(page, "feat/a", `localhost:${server.port}/link`);
  await expect.poll(() => pageText("feat/a")).toContain("second");
  // A page link to file:// is blocked; a normal link works.
  await ctx.app.evaluate(async ({ session, BrowserWindow, WebContentsView }, id) => {
    const ses = session.fromPartition(`persist:agentmob-${id}`);
    const v = BrowserWindow.getAllWindows()[0]?.contentView.children.find(
      (c): c is InstanceType<typeof WebContentsView> => c instanceof WebContentsView && c.webContents.session === ses,
    );
    await v?.webContents.executeJavaScript("document.getElementById('file').click()");
  }, ids["feat/a"]);
  await page.waitForTimeout(500);
  expect((await previewInfo(ctx.app, ids["feat/a"] ?? ""))?.url).toBe(`${server.url}/link`);
});

test("tab switches and dialogs hide the view; hiding the session drops it", async () => {
  const { app, page } = ctx;
  const a = tileFor(page, "feat/a");
  const idA = ids["feat/a"] ?? "";

  await a.getByTestId("tab-diff").click();
  await expect.poll(async () => (await previewInfo(app, idA))?.visible).toBe(false);
  await a.getByTestId("tab-preview").click();
  await expect.poll(async () => (await previewInfo(app, idA))?.visible).toBe(true);
  expect((await previewInfo(app, idA))?.url).toBe(`${server.url}/link`); // not reloaded away

  await page.getByTestId("new-session").click();
  await expect.poll(async () => (await previewInfo(app, idA))?.visible).toBe(false);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await previewInfo(app, idA))?.visible).toBe(true);

  const row = page.locator(`[data-testid=session-row][data-session-id="${idA}"]`);
  await row.getByTestId("eye-toggle").click();
  await expect.poll(() => previewInfo(app, idA)).toBeNull();
  await row.getByTestId("eye-toggle").click();
  await expect(tileFor(page, "feat/a")).toBeVisible();
});

test("preview views run with their own partition, sandboxed, and no app API", async () => {
  const { app } = ctx;
  const idB = ids["feat/b"] ?? "";
  const facts = await app.evaluate(async ({ app: electronApp, session, BrowserWindow, WebContentsView }, id) => {
    const ses = session.fromPartition(`persist:agentmob-${id}`);
    const v = BrowserWindow.getAllWindows()[0]?.contentView.children.find(
      (c): c is InstanceType<typeof WebContentsView> => c instanceof WebContentsView && c.webContents.session === ses,
    );
    if (!v) return null;
    const pid = v.webContents.getOSProcessId();
    const sandboxed = electronApp.getAppMetrics().find((m) => m.pid === pid)?.sandboxed;
    const globals = await v.webContents.executeJavaScript("[typeof window.agentmob, typeof window.require, typeof window.process].join(',')");
    return { sandboxed, globals, persistent: ses.isPersistent(), storage: ses.getStoragePath() };
  }, idB);
  expect(facts).not.toBeNull();
  expect(facts?.sandboxed).toBe(true);
  expect(facts?.globals).toBe("undefined,undefined,undefined");
  expect(facts?.persistent).toBe(true);
  expect(facts?.storage).toContain(`agentmob-${idB}`);
});

test("the DevTools button toggles DevTools for that session's preview only", async () => {
  const { app, page } = ctx;
  const idB = ids["feat/b"] ?? "";
  const devtoolsOpen = (id: string) =>
    app.evaluate(({ session, BrowserWindow, WebContentsView }, sid) => {
      const ses = session.fromPartition(`persist:agentmob-${sid}`);
      const v = BrowserWindow.getAllWindows()[0]?.contentView.children.find(
        (c): c is InstanceType<typeof WebContentsView> => c instanceof WebContentsView && c.webContents.session === ses,
      );
      return v?.webContents.isDevToolsOpened() ?? null;
    }, id);
  const b = tileFor(page, "feat/b");
  await b.getByTestId("browser-devtools").click();
  await expect.poll(() => devtoolsOpen(idB)).toBe(true);
  await b.getByTestId("browser-devtools").click();
  await expect.poll(() => devtoolsOpen(idB)).toBe(false);
});
