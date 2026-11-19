// Iteration 19: extra terminals — more shells next to a session's shell.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, paneFlatText, runInPane, SCREENS, stubFolderPicker, tempDir, testTmuxHasSession, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;
let sessionId = "";

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round10-");
  ctx = await launchApp({ userData, env: { AGENTMOB_STATUS_POLL_MS: "200" } });
  await stubFolderPicker(ctx.app, repo);
  await ctx.page.getByTestId("add-repo").click();
  await ctx.page.locator('[data-testid=session-row][data-branch="main"]').getByTestId("eye-toggle").click();
  const tile = ctx.page.locator("[data-testid=tile]").first();
  await expect(tile).toBeVisible();
  sessionId = (await tile.getAttribute("data-session-id")) ?? "";
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot]) rmSync(d, { recursive: true, force: true });
});

const tile = (page: Page): Locator => page.locator("[data-testid=tile]").first();
const extras = (page: Page): Locator => tile(page).getByTestId("extra-terminal");
const extra = (page: Page, n: number): Locator => tile(page).locator(`[data-testid=extra-terminal][data-n="${n}"]`);
const extraPane = (page: Page, n: number): Locator => extra(page, n).locator(`[data-testid=pane-term-${n}]`);
const shellPane = (page: Page): Locator => tile(page).getByTestId("pane-shell");
const tmuxName = (n: number) => `agentmob-${sessionId}-term-${n}`;

test("+ adds a terminal beside the shell; each runs its own command", async () => {
  const { page } = ctx;
  await expect(extras(page)).toHaveCount(0);
  await tile(page).getByTestId("add-terminal").click();
  await expect(extras(page)).toHaveCount(1);
  expect(testTmuxHasSession(tmuxName(1))).toBe(true);
  // The new terminal takes the keyboard focus: typing goes straight into it.
  await runInPane(page, extraPane(page, 1), "echo server-$((20+1))", /server-21/);
  await runInPane(page, shellPane(page), "echo client-$((30+2))", /client-32/);
  expect(await paneFlatText(shellPane(page))).not.toContain("server-21");
  expect(await paneFlatText(extraPane(page, 1))).not.toContain("client-32");
  await page.screenshot({ path: join(SCREENS, "extra-terminals.png") });
});

test("the extra terminals survive a reload, a numbered gap is reused, ✕ kills one", async () => {
  const { page } = ctx;
  await tile(page).getByTestId("add-terminal").click();
  await tile(page).getByTestId("add-terminal").click();
  await expect(extras(page)).toHaveCount(3);
  await page.reload();
  await expect(extras(page)).toHaveCount(3); // read back from tmux, not from memory
  await extra(page, 2).getByTestId("kill-terminal").click();
  await expect(extras(page)).toHaveCount(2);
  await expect.poll(() => testTmuxHasSession(tmuxName(2))).toBe(false);
  expect(testTmuxHasSession(tmuxName(1))).toBe(true);
  expect(testTmuxHasSession(tmuxName(3))).toBe(true);
  await tile(page).getByTestId("add-terminal").click();
  await expect(extra(page, 2)).toBeVisible(); // the gap is reused
});

test("in a very narrow tile the strip scrolls sideways but \"+\" stays in view", async () => {
  const { page } = ctx;
  // The window can't shrink enough (min width), so cap the strip like a 9-tile page would.
  const style = await page.addStyleTag({ content: ".term-strip { max-width: 110px; }" });
  const strip = tile(page).getByTestId("term-strip");
  const add = tile(page).getByTestId("add-terminal");
  await expect.poll(async () => (await strip.boundingBox())?.width ?? 999).toBeLessThanOrEqual(110);
  // More columns than fit: the strip scrolls, and "+" (in the first column, left of the bar) is in view.
  await expect(extras(page)).toHaveCount(3); // left by the previous test
  await add.click();
  await expect(extras(page)).toHaveCount(4);
  expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const s = await strip.boundingBox();
  const b = await add.boundingBox();
  expect(b && s && b.x >= s.x && b.x + b.width <= s.x + s.width + 1, "+ inside the strip").toBe(true);
  await page.screenshot({ path: join(SCREENS, "extra-terminals-narrow.png") });
  await style.evaluate((el) => (el as Element).remove());
});

test("typing exit in an extra terminal closes it", async () => {
  const { page } = ctx;
  await expect(extraPane(page, 3)).toHaveAttribute("data-status", "live");
  await extraPane(page, 3).locator(".xterm").click();
  await page.keyboard.type("exit");
  await page.keyboard.press("Enter");
  await expect(extra(page, 3)).toHaveCount(0);
  expect(testTmuxHasSession(tmuxName(3))).toBe(false);
});

test("at most 6 extra terminals", async () => {
  const { page } = ctx;
  const add = tile(page).getByTestId("add-terminal");
  for (let have = await extras(page).count(); have < 6; have++) {
    await add.click();
    await expect(extras(page)).toHaveCount(have + 1);
  }
  await expect(extras(page)).toHaveCount(6);
  await expect(add).toBeDisabled();
});

test("ending the session stops its extra terminals too", async () => {
  const { page } = ctx;
  const res = await page.evaluate((id) => window.agentmob.sessions.end(id, false), sessionId);
  expect(res.ok).toBe(true);
  for (let n = 1; n <= 6; n++) expect(testTmuxHasSession(tmuxName(n)), `term-${n} stopped`).toBe(false);
});
