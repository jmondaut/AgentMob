import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import {
  killTestTmux,
  launchApp,
  makeTempRepo,
  previewInfo,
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
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-popups-");
  server = await startTestServer();
  ctx = await launchApp({ userData });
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

async function goTo(page: Page, branch: string, typed: string) {
  const tile = tileFor(page, branch);
  await tile.getByTestId("tab-preview").click();
  await tile.getByTestId("browser-url").fill(typed);
  await tile.getByTestId("browser-url").press("Enter");
}

/** All webContents of a session's partition, as seen from main. */
async function partitionContents(app: ElectronApplication, id: string) {
  return app.evaluate(async ({ webContents, session }, sid) => {
    const ses = session.fromPartition(`persist:agentmob-${sid}`);
    const all = webContents.getAllWebContents().filter((w) => !w.isDestroyed() && w.session === ses && w.getType() !== "remote");
    return Promise.all(
      all.map(async (w) => ({
        id: w.id,
        url: w.getURL(),
        text: String(await w.executeJavaScript("document.body ? document.body.innerText : ''").catch(() => "")),
      })),
    );
  }, id);
}

/** Runs JS in a session's main preview page with a user gesture (pop-ups need one). */
async function inPage(app: ElectronApplication, id: string, js: string) {
  await app.evaluate(async ({ BrowserWindow, session, WebContentsView }, [sid, code]) => {
    const ses = session.fromPartition(`persist:agentmob-${sid}`);
    const v = BrowserWindow.getAllWindows()[0]?.contentView.children.find(
      (c): c is InstanceType<typeof WebContentsView> => c instanceof WebContentsView && c.webContents.session === ses && !c.webContents.getURL().includes("/popup"),
    );
    // `void`: window.open returns a Window, which can't be sent back to the test.
    await v?.webContents.executeJavaScript(`void (${code})`, true);
  }, [id, js] as const);
}

const pageText = async (id: string) => (await previewInfo(ctx.app, id))?.text ?? "";

test("a pop-up opens under the page, messages its opener, and collapses when it closes itself", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await newSession(page, "feat/a");
  await newSession(page, "feat/b");
  const idA = ids["feat/a"] ?? "";

  await goTo(page, "feat/a", `localhost:${server.port}/set?v=signed-in`);
  await expect.poll(() => pageText(idA)).toContain("/set");
  await goTo(page, "feat/a", `localhost:${server.port}/opener`);
  await expect.poll(() => pageText(idA)).toContain("loads=1");

  await inPage(app, idA, "openPopup('msg=hello')");
  const panel = tileFor(page, "feat/a").getByTestId("popup-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("popup-url")).toContainText("/popup?msg=hello");

  // The opener got the message — with the shared sign-in cookie — and did not reload.
  await expect.poll(() => pageText(idA)).toContain("[hello cookie=who=signed-in]");
  expect(await pageText(idA)).toContain("loads=1");

  // window.close() in the pop-up collapses the panel and frees its view.
  await expect(panel).toBeHidden({ timeout: 5_000 });
  await expect.poll(async () => (await partitionContents(app, idA)).length).toBe(1);
  expect(await pageText(idA)).toContain("loads=1");
});

test("a second pop-up replaces the first (max one per session), and the panel flashes", async () => {
  const { app, page } = ctx;
  const idA = ids["feat/a"] ?? "";
  const panel = tileFor(page, "feat/a").getByTestId("popup-panel");

  await inPage(app, idA, "openPopup('msg=first&stay=1')");
  await expect(panel.getByTestId("popup-url")).toContainText("msg=first");
  const firstSerial = Number(await panel.getAttribute("data-serial"));
  await screenshotWithViews(app, join(SCREENS, "popup-open.png"));

  await inPage(app, idA, "window.open('/popup?msg=second&stay=1', 'another-name')");
  await expect(panel.getByTestId("popup-url")).toContainText("msg=second");
  expect(Number(await panel.getAttribute("data-serial"))).toBeGreaterThan(firstSerial);
  await expect(panel).toHaveClass(/popup-flash/);

  // Still exactly one pop-up: the page + one pop-up in this partition.
  await expect.poll(async () => (await partitionContents(app, idA)).map((c) => c.url).sort()).toEqual([
    `${server.url}/opener`,
    `${server.url}/popup?msg=second&stay=1`,
  ]);
  await expect.poll(() => pageText(idA)).toContain("[first cookie=who=signed-in] [second cookie=who=signed-in]");
  expect(await pageText(idA)).toContain("loads=1");
});

test("pop-ups never affect other sessions", async () => {
  const { app, page } = ctx;
  const idB = ids["feat/b"] ?? "";
  await goTo(page, "feat/b", `localhost:${server.port}/`);
  await expect.poll(() => pageText(idB)).toContain("cookie=[]"); // A's sign-in isn't here
  await expect(tileFor(page, "feat/b").getByTestId("popup-panel")).toHaveCount(0);
  expect((await partitionContents(app, idB)).length).toBe(1);
});

test("the close button closes the pop-up; pop-ups can't open pop-ups or leave the web", async () => {
  const { app, page } = ctx;
  const idA = ids["feat/a"] ?? "";
  const panel = tileFor(page, "feat/a").getByTestId("popup-panel");

  // The open pop-up (msg=second) tries to open another one: denied.
  await app.evaluate(async ({ webContents }) => {
    const p = webContents.getAllWebContents().find((w) => w.getURL().includes("/popup?msg=second"));
    await p?.executeJavaScript("void window.open('/popup?msg=nested&stay=1')", true);
  });
  await page.waitForTimeout(500);
  await expect(panel.getByTestId("popup-url")).toContainText("msg=second");

  // A page can't open a file: pop-up.
  await inPage(app, idA, "window.open('file:///etc/passwd')");
  await page.waitForTimeout(300);
  await expect(panel.getByTestId("popup-url")).toContainText("msg=second");

  // The divider between page and pop-up is draggable (SPEC §6).
  const before = (await panel.boundingBox())?.height ?? 0;
  const divider = tileFor(page, "feat/a").getByTestId("split-popup-divider");
  const d = await divider.boundingBox();
  if (!d) throw new Error("no pop-up divider");
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2, d.y - 120, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox())?.height ?? 0).toBeGreaterThan(before + 80);

  await panel.getByTestId("popup-close").click();
  await expect(panel).toBeHidden();
  await expect.poll(async () => (await partitionContents(app, idA)).length).toBe(1);
});

test("neither a page nor a pop-up can make the window fullscreen", async () => {
  const { app, page } = ctx;
  const idA = ids["feat/a"] ?? "";
  await inPage(app, idA, "document.documentElement.requestFullscreen().catch(() => {})");
  await page.waitForTimeout(800);
  const state = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return { full: w?.isFullScreen(), simple: w?.isSimpleFullScreen() };
  });
  expect(state).toEqual({ full: false, simple: false });
  expect(await pageText(idA)).toContain("Opener"); // page still there
});

test("a pop-up is sandboxed with no app API, and hiding the session closes it", async () => {
  const { app, page } = ctx;
  const idA = ids["feat/a"] ?? "";
  await inPage(app, idA, "openPopup('msg=probe&stay=1')");
  await expect(tileFor(page, "feat/a").getByTestId("popup-url")).toContainText("msg=probe");
  const probe = () =>
    app.evaluate(async ({ app: electronApp, webContents }) => {
      const p = webContents.getAllWebContents().find((w) => w.getURL().includes("msg=probe"));
      if (!p) return null;
      const sandboxed = electronApp.getAppMetrics().find((m) => m.pid === p.getOSProcessId())?.sandboxed;
      const globals = await p.executeJavaScript("[typeof window.agentmob, typeof window.require, typeof window.process].join(',')");
      return { sandboxed, globals };
    });
  await expect.poll(probe).toEqual({ sandboxed: true, globals: "undefined,undefined,undefined" });

  await page.locator(`[data-testid=session-row][data-session-id="${idA}"]`).getByTestId("eye-toggle").click();
  await expect.poll(async () => (await partitionContents(app, idA)).length).toBe(0);
});
