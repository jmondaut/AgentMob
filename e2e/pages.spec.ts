import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  killTestTmux,
  launchApp,
  makeTempRepo,
  paneFlatText,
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

const ENV = { AGENTMOB_REFRESH_MS: "500", AGENTMOB_STATUS_POLL_MS: "200", AGENTMOB_QUIET_MS: "1200" };
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-pages-");
  server = await startTestServer();
  ctx = await launchApp({ userData, env: ENV });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  await server?.close();
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tileFor = (page: Page, branch: string): Locator =>
  page.locator(`[data-testid=tile][data-branch="${branch}"]`);
const shownSlots = (page: Page) => page.locator("[data-testid=tile-slot]:not([hidden])");
const tab = (page: Page, p: number) => page.locator(`[data-testid=page-tab][data-page="${p}"]`);

/** Branches of the tiles on screen, in reading order. */
async function shownBranches(page: Page): Promise<string[]> {
  const boxes = await shownSlots(page).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const branch = el.querySelector("[data-testid=tile]")?.getAttribute("data-branch") ?? "";
      return { y: Math.round(r.top), x: Math.round(r.left), branch };
    }),
  );
  return boxes.sort((a, b) => a.y - b.y || a.x - b.x).map((b) => b.branch);
}

/** Tiles per row on screen, top to bottom; each row's tiles share its width equally. */
async function rowShape(page: Page): Promise<number[]> {
  const boxes = await shownSlots(page).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { y: Math.round(r.top), w: Math.round(r.width) };
    }),
  );
  const rows = new Map<number, number[]>();
  for (const b of boxes) rows.set(b.y, [...(rows.get(b.y) ?? []), b.w]);
  return [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, widths]) => {
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
      return widths.length;
    });
}

/** Drags a tile by its header (left part, clear of the buttons) onto `target`. */
async function dragTile(page: Page, branch: string, target: Locator) {
  await tileFor(page, branch).getByTestId("tile-header").dragTo(target, { sourcePosition: { x: 40, y: 10 } });
}

test("the grid grows with each tile: 1, 2, 2+1, 2×2, 3+2", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await page.getByTestId("per-page").selectOption("9");
  for (const b of ["w1", "w2", "w3", "w4"]) git("worktree", "add", "-q", "-b", b, join(repoRoot, b));
  for (const b of ["w1", "w2", "w3", "w4"]) await expect(row(page, b)).toBeVisible({ timeout: 3_000 });

  const expected: Record<string, number[]> = { main: [1], w1: [2], w2: [2, 1], w3: [2, 2], w4: [3, 2] };
  for (const [b, shape] of Object.entries(expected)) {
    await row(page, b).getByTestId("eye-toggle").click();
    await expect.poll(() => rowShape(page)).toEqual(shape);
  }
  expect(await shownBranches(page)).toEqual(["main", "w1", "w2", "w3", "w4"]);
  await expect(page.getByTestId("page-tab")).toHaveCount(0); // one page: no tabs
  for (const pane of await shownSlots(page).locator("[data-testid^=pane-]").all()) {
    await expect.poll(() => paneFlatText(pane), { timeout: 10_000 }).toContain("$");
  }
  // Narrow tiles (3 in a row) keep a readable title: the buttons wrap instead.
  const title = tileFor(page, "main").locator(".tile-title");
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: join(SCREENS, "pages-five-tiles.png") });

  // Very narrow tiles: the agent chips scroll; Shell / Preview / maximise and the shell's "+" stay inside the tile.
  const size = await ctx.app.evaluate(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0]?.getSize() ?? [1400, 900]));
  await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 700));
  await expect.poll(async () => (await page.viewportSize())?.width ?? 0).toBeLessThanOrEqual(900);
  for (const tile of await page.getByTestId("tile").all()) {
    if (!(await tile.isVisible())) continue;
    const t = await tile.boundingBox();
    for (const id of ["toggle-shell", "toggle-preview", "maximize", "add-terminal"]) {
      const b = await tile.getByTestId(id).boundingBox();
      expect(b && t && b.x + b.width <= t.x + t.width + 1, `${id} inside its tile`).toBe(true);
    }
  }
  await page.screenshot({ path: join(SCREENS, "pages-narrow-tiles.png") });
  await ctx.app.evaluate(({ BrowserWindow }, { w, h }) => BrowserWindow.getAllWindows()[0]?.setSize(w, h), { w: size[0] ?? 1400, h: size[1] ?? 900 });
});

test("4 per page: the 5th goes to page 2 and page 1 keeps its terminals and preview", async () => {
  const { app, page } = ctx;
  await page.getByTestId("per-page").selectOption("4");
  await expect(page.getByTestId("page-tab")).toHaveCount(2);
  await expect(page.getByTestId("grid")).toHaveAttribute("data-page", "0");
  expect(await shownBranches(page)).toEqual(["main", "w1", "w2", "w3"]);
  await expect(row(page, "w4").getByTestId("page-badge")).toHaveText("p2");

  // Page 1 state: shell output, a loaded preview, and a mark on the xterm element.
  const main = tileFor(page, "main");
  const mainId = (await main.getAttribute("data-session-id")) ?? "";
  await runInPane(page, main.getByTestId("pane-shell"), "echo page-marker-$((6*7))", "page-marker-42");
  await main.getByTestId("tab-preview").click();
  await main.getByTestId("browser-url").fill(`localhost:${server.port}/opener`);
  await main.getByTestId("browser-url").press("Enter");
  await expect.poll(async () => (await previewInfo(app, mainId))?.text ?? "").toContain("loads=1");
  await main.getByTestId("pane-shell").locator(".xterm").evaluate((el) => ((el as unknown as { mark: number }).mark = 7));

  await page.keyboard.press("Meta+Shift+BracketRight");
  await expect(page.getByTestId("grid")).toHaveAttribute("data-page", "1");
  expect(await shownBranches(page)).toEqual(["w4"]);
  await expect.poll(async () => (await previewInfo(app, mainId))?.visible).toBe(false);
  await screenshotWithViews(app, join(SCREENS, "pages-page2.png"));

  await page.keyboard.press("Meta+Shift+BracketLeft");
  await expect(page.getByTestId("grid")).toHaveAttribute("data-page", "0");
  // Same xterm element (never remounted), same output, preview never reloaded.
  expect(await main.getByTestId("pane-shell").locator(".xterm").evaluate((el) => (el as unknown as { mark?: number }).mark)).toBe(7);
  expect(await paneFlatText(main.getByTestId("pane-shell"))).toContain("page-marker-42");
  await expect(main.getByTestId("pane-shell")).toHaveAttribute("data-status", "live");
  await expect.poll(async () => (await previewInfo(app, mainId))?.visible).toBe(true);
  expect((await previewInfo(app, mainId))?.text).toContain("loads=1");
});

test("a session waiting on another page marks that page's tab", async () => {
  const { page } = ctx;
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill("ask");
  await page.getByTestId("agent-select").selectOption("copilot");
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
  // A new session opens on its page (page 2: w4, ask).
  await expect(page.getByTestId("grid")).toHaveAttribute("data-page", "1");
  // Leave the page before the question appears: a wait you're looking at is already seen.
  await runInPane(page, tileFor(page, "ask").getByTestId("pane-agent"), "sleep 2; printf 'Proceed? (y/n) '; read answer", "sleep 2");
  await tab(page, 0).click();
  await expect(row(page, "ask")).toHaveAttribute("data-status", "waiting", { timeout: 10_000 });

  await expect(tab(page, 1).getByTestId("page-waiting")).toBeVisible();
  await expect(tab(page, 0).getByTestId("page-waiting")).toHaveCount(0);
  await page.screenshot({ path: join(SCREENS, "pages-waiting-tab.png") });
});

test("dragging a tile onto a page tab moves it to that page", async () => {
  const { page } = ctx;
  await dragTile(page, "main", tab(page, 1));
  await expect(row(page, "main").getByTestId("page-badge")).toHaveText("p2");
  // Page 1 closed the gap; main is the last tile of page 2 (the page was not full).
  await expect.poll(() => shownBranches(page)).toEqual(["w1", "w2", "w3", "w4"]);
  await tab(page, 1).click();
  await expect.poll(() => shownBranches(page)).toEqual(["ask", "main"]);
  await tab(page, 0).click();
});

test("dragging a tile onto another tile puts it in that tile's place", async () => {
  const { page } = ctx;
  await dragTile(page, "w3", tileFor(page, "w1").getByTestId("pane-agent"));
  await expect.poll(() => shownBranches(page)).toEqual(["w3", "w1", "w2", "w4"]);
});

test("focus mode maximises one tile, keeps the rest alive and restores the page", async () => {
  const { page } = ctx;
  const w2 = tileFor(page, "w2");
  // Output that arrives while w1 is hidden behind the maximised tile.
  await runInPane(page, tileFor(page, "w1").getByTestId("pane-shell"), "sleep 1; echo flowed-$((1+1))", "sleep 1");
  await w2.getByTestId("pane-agent").locator(".xterm").click();
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => shownBranches(page)).toEqual(["w2"]);
  const grid = await page.getByTestId("grid").boundingBox();
  const box = await w2.boundingBox();
  expect(box && grid && box.width > grid.width * 0.95 && box.height > grid.height * 0.9).toBe(true);
  // The others are hidden, not closed: their panes are still attached.
  for (const b of ["w3", "w1", "w4"]) await expect(tileFor(page, b).getByTestId("pane-shell")).toHaveAttribute("data-status", "live");

  await page.waitForTimeout(1_300);
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => shownBranches(page)).toEqual(["w3", "w1", "w2", "w4"]);
  await expect.poll(() => paneFlatText(tileFor(page, "w1").getByTestId("pane-shell"))).toContain("flowed-2");

  // Switching pages leaves focus mode.
  await w2.getByTestId("pane-agent").locator(".xterm").click();
  await page.keyboard.press("Meta+Enter");
  await expect(page.getByTestId("grid")).toHaveAttribute("data-maximized", (await w2.getAttribute("data-session-id")) ?? "");
  await page.keyboard.press("Meta+Shift+BracketRight");
  await expect(page.getByTestId("grid")).toHaveAttribute("data-maximized", "");
  await expect.poll(() => shownBranches(page)).toEqual(["ask", "main"]);
});

test("tiles per page and the tile order survive a restart", async () => {
  await ctx.close();
  ctx = await launchApp({ userData, env: ENV });
  const { page } = ctx;
  await expect(page.getByTestId("per-page")).toHaveValue("4");
  await expect(page.getByTestId("page-tab")).toHaveCount(2);
  await expect.poll(() => shownBranches(page)).toEqual(["w3", "w1", "w2", "w4"]);
  await tab(page, 1).click();
  await expect.poll(() => shownBranches(page)).toEqual(["ask", "main"]);
});
