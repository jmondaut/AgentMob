// User feedback, round 4: the sidebar is resizable, so long names can be read.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, previewInfo, SCREENS, screenshotWithViews, startTestServer, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;
const BRANCH = "feature/a-really-long-branch-name-that-the-sidebar-cuts";

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round4-");
  ctx = await launchApp({ userData });
  await stubFolderPicker(ctx.app, repo);
  await ctx.page.getByTestId("add-repo").click();
  await ctx.page.getByTestId("new-session").click();
  await ctx.page.getByTestId("branch-input").fill(BRANCH);
  await ctx.page.getByTestId("agent-select").selectOption("shell");
  await ctx.page.getByTestId("create-session").click();
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot]) rmSync(d, { recursive: true, force: true });
});

const sidebarWidth = (page: Page) => page.getByTestId("sidebar").evaluate((el) => Math.round(el.getBoundingClientRect().width));
const nameEl = (page: Page): Locator => page.locator(`[data-testid=session-row][data-branch="${BRANCH}"] [data-testid=session-name]`);
const isCut = (page: Page) => nameEl(page).evaluate((el) => el.scrollWidth > el.clientWidth + 1);

async function dragResizerTo(page: Page, x: number) {
  const box = await page.getByTestId("sidebar-resizer").boundingBox();
  if (!box) throw new Error("no resizer");
  const y = box.y + 200;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

test("a long session name is cut at the default width", async () => {
  const { page } = ctx;
  await expect(nameEl(page)).toBeVisible();
  expect(await sidebarWidth(page)).toBe(240);
  expect(await isCut(page)).toBe(true);
});

test("dragging the sidebar's edge widens it, the name shows in full, the grid follows", async () => {
  const { page } = ctx;
  await dragResizerTo(page, 560);
  await expect.poll(() => sidebarWidth(page)).toBe(560);
  expect(await isCut(page)).toBe(false);
  const gridLeft = await page.getByTestId("grid").evaluate((el) => Math.round(el.getBoundingClientRect().left));
  expect(gridLeft).toBeGreaterThanOrEqual(560);
  expect(gridLeft).toBeLessThan(580);
  await page.screenshot({ path: join(SCREENS, "sidebar-wide.png") });
});

test("the width is remembered, works from the keyboard, is clamped, and double-click resets it", async () => {
  const { page } = ctx;
  await page.reload();
  await expect(nameEl(page)).toBeVisible();
  expect(await sidebarWidth(page)).toBe(560);

  await page.getByTestId("sidebar-resizer").focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => sidebarWidth(page)).toBe(544);

  await dragResizerTo(page, 40);
  await expect.poll(() => sidebarWidth(page)).toBe(180);

  await page.getByTestId("sidebar-resizer").dblclick();
  await expect.poll(() => sidebarWidth(page)).toBe(240);
});

test("an open preview stays lined up with its tile when the sidebar is resized", async () => {
  const { app, page } = ctx;
  const server = await startTestServer();
  try {
    const id = (await page.locator(`[data-testid=session-row][data-branch="${BRANCH}"]`).getAttribute("data-session-id")) ?? "";
    const tile = page.getByTestId("tile").first();
    await tile.getByTestId("tab-preview").click();
    await tile.getByTestId("browser-url").fill(`${server.url}/aligned`);
    await tile.getByTestId("browser-url").press("Enter");
    await expect.poll(async () => (await previewInfo(app, id))?.text ?? "").toContain("AgentMob test page /aligned");

    const slot = () => tile.locator("[data-testid=browser] .browser-page").first().evaluate((el) => Math.round(el.getBoundingClientRect().left));
    const viewX = async () => (await previewInfo(app, id))?.bounds.x ?? -1;
    for (const x of [520, 200]) {
      await dragResizerTo(page, x);
      await expect.poll(() => sidebarWidth(page)).toBe(x);
      // The view (a native layer) follows its DOM slot, and is visible again after the drag.
      const want = await slot();
      expect(want).toBeGreaterThan(x);
      await expect.poll(async () => Math.abs((await viewX()) - want), { timeout: 3_000 }).toBeLessThanOrEqual(1);
      expect((await previewInfo(app, id))?.visible).toBe(true);
    }
    await screenshotWithViews(app, join(SCREENS, "sidebar-preview.png"));
  } finally {
    await server.close();
  }
});
