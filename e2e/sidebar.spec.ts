import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  killTestTmux,
  launchApp,
  makeTempRepo,
  paneFlatText,
  runInPane,
  SCREENS,
  stubFolderPicker,
  tempDir,
  testTmuxHasSession,
  type Launched,
} from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-sidebar-");
  ctx = await launchApp({
    userData,
    env: {
      AGENTMOB_REFRESH_MS: "500",
      // Presets type these instead of starting real agents.
      AGENTMOB_PRESET_COMMANDS: JSON.stringify({ claude: "echo fake-claude-on-$PORT", copilot: "echo fake-copilot" }),
    },
  });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tileFor = (page: Page, branch: string): Locator =>
  page.getByTestId("tile").filter({ has: page.getByTestId("tile-header").filter({ hasText: `– ${branch}` }) });
const visibleTiles = (page: Page) => page.locator(".tile-slot:not([hidden]) [data-testid=tile]");

test("adding a repo lists its main worktree, hidden", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await expect(row(page, "main")).toHaveAttribute("data-visible", "false");
  await expect(page.getByTestId("tile")).toHaveCount(0);
});

test("a worktree created outside AgentMob appears within the refresh interval", async () => {
  const { page } = ctx;
  git("worktree", "add", "-q", "-b", "ext", join(repoRoot, "ext"));
  await expect(row(page, "ext")).toBeVisible({ timeout: 3_000 });
  await expect(row(page, "ext")).toHaveAttribute("data-visible", "false");
});

test("hiding then showing a tile keeps its terminal state", async () => {
  const { page } = ctx;
  await row(page, "ext").getByTestId("eye-toggle").click();
  const tile = tileFor(page, "ext");
  await expect(tile).toBeVisible();
  const id = await tile.getAttribute("data-session-id");
  await runInPane(page, tile.getByTestId("pane-shell"), "echo marker-$((40+2))", "marker-42");

  await row(page, "ext").getByTestId("eye-toggle").click();
  await expect(tile).toHaveCount(0);
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true); // still running

  await row(page, "ext").getByTestId("eye-toggle").click();
  await expect(tileFor(page, "ext").getByTestId("pane-shell")).toHaveAttribute("data-status", "live");
  await expect.poll(() => paneFlatText(tileFor(page, "ext").getByTestId("pane-shell")), { timeout: 10_000 }).toContain("marker-42");
});

test("4 tiles per page: a 5th opens on page 2, page 1 keeps running", async () => {
  const { page } = ctx;
  for (const b of ["w3", "w4", "w5"]) git("worktree", "add", "-q", "-b", b, join(repoRoot, b));
  for (const b of ["w3", "w4", "w5"]) await expect(row(page, b)).toBeVisible({ timeout: 3_000 });

  // Shown in this order: ext (already), main, w3, w4 → 4 tiles, 2×2.
  for (const b of ["main", "w3", "w4"]) await row(page, b).getByTestId("eye-toggle").click();
  await expect(visibleTiles(page)).toHaveCount(4);
  const cols = await page.getByTestId("grid").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  expect(cols).toBe(2);

  // w5 makes 5 → it opens on page 2 (alone, full size); nothing is hidden.
  await row(page, "w5").getByTestId("eye-toggle").click();
  await expect(page.getByTestId("grid")).toHaveAttribute("data-page", "1");
  await expect(visibleTiles(page)).toHaveCount(1);
  await expect(row(page, "ext")).toHaveAttribute("data-visible", "true");
  await expect(row(page, "w5").getByTestId("page-badge")).toHaveText("p2");
  await page.getByTestId("page-tab").filter({ hasText: "1" }).click();
  await expect(visibleTiles(page)).toHaveCount(4);
  // Every pane on page 1 is attached and shows its shell prompt.
  const panes = visibleTiles(page).locator("[data-testid^=pane-]");
  await expect(panes).toHaveCount(8);
  for (const pane of await panes.all()) {
    await expect(pane).toHaveAttribute("data-status", "live");
    await expect.poll(() => paneFlatText(pane), { timeout: 10_000 }).toContain("$");
  }
  await page.screenshot({ path: join(SCREENS, "sidebar-grid.png") });
});

test("Cmd+Enter maximises the focused tile and restores it", async () => {
  const { page } = ctx;
  const tile = tileFor(page, "w3");
  const agent = tile.getByTestId("pane-agent");
  await expect(agent).toHaveAttribute("data-status", "live");
  await agent.locator(".xterm").click();
  const prompts = async () => ((await paneFlatText(agent)).match(/\$/g) ?? []).length;
  const promptsBefore = await prompts();
  await page.keyboard.press("Meta+Enter");
  await expect(visibleTiles(page)).toHaveCount(1);
  await expect(page.getByTestId("grid")).toHaveAttribute("data-maximized", (await tile.getAttribute("data-session-id")) ?? "");
  const grid = await page.getByTestId("grid").boundingBox();
  const box = await tile.boundingBox();
  expect(box && grid && box.width > grid.width * 0.95 && box.height > grid.height * 0.9).toBe(true);
  await page.screenshot({ path: join(SCREENS, "sidebar-focus.png") });

  await page.keyboard.press("Meta+Enter");
  await expect(visibleTiles(page)).toHaveCount(4);
  // The key never reached the shell: no Enter typed, so no new prompt line.
  await page.waitForTimeout(300);
  expect(await prompts()).toBe(promptsBefore);
});

test("presets type the agent command into the agent pane and relabel the tile", async () => {
  const { page } = ctx;
  const tile = tileFor(page, "w4");
  await tile.getByTestId("preset-claude").click();
  await expect.poll(() => paneFlatText(tile.getByTestId("pane-agent")), { timeout: 10_000 }).toMatch(/fake-claude-on-3\d00/);
  await expect(tile.getByTestId("tile-header")).toContainText("Claude Code – w4");
  await expect(row(page, "w4")).toContainText("Claude Code");

  // With something running in the agent pane, a preset refuses to type into it.
  const agent = tile.getByTestId("pane-agent");
  await agent.locator(".xterm").click();
  await page.keyboard.type("sleep 30");
  await page.keyboard.press("Enter");
  await expect(async () => {
    await tile.getByTestId("preset-copilot").click();
    await expect(tile.locator(".tile-error")).toContainText("already running", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  expect(await paneFlatText(agent)).not.toContain("fake-copilot");
  await page.keyboard.press("Control+C");
});

test("panes are resizable and collapsible", async () => {
  const { page } = ctx;
  const tile = tileFor(page, "w4");
  const shell = tile.getByTestId("pane-shell");
  const before = (await shell.boundingBox())?.height ?? 0;
  const divider = tile.getByTestId("split-terminals-divider");
  const d = await divider.boundingBox();
  if (!d) throw new Error("no divider");
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2, d.y - 80, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await shell.boundingBox())?.height ?? 0).toBeGreaterThan(before + 50);

  await tile.getByTestId("toggle-shell").click();
  await expect(shell).toBeHidden();
  await tile.getByTestId("toggle-shell").click();
  await expect(shell).toBeVisible();
});
