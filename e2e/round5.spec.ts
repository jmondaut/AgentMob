// User feedback, round 5: a waiting session you've seen stops pulsing.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { FAKE_AGENT, killTestTmux, launchApp, makeTempRepo, paneFlatText, runInPane, SCREENS, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round5-");
  ctx = await launchApp({ userData, env: { AGENTMOB_STATUS_POLL_MS: "200", AGENTMOB_QUIET_MS: "1200", AGENTMOB_REFRESH_MS: "500" } });
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  for (const [branch, agent] of [
    ["ask", "copilot"],
    ["other", "shell"],
  ] as const) {
    await page.getByTestId("new-session").click();
    await page.getByTestId("branch-input").fill(branch);
    await page.getByTestId("agent-select").selectOption(agent);
    await page.getByTestId("create-session").click();
    await expect(page.getByTestId("new-session-dialog")).toBeHidden();
  }
  // AgentMob in front (the e2e window may not have OS focus).
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot]) rmSync(d, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tileFor = (page: Page, branch: string): Locator => page.locator(`[data-testid=tile][data-branch="${branch}"]`);
const dotAnimation = (dot: Locator) => dot.evaluate((el) => getComputedStyle(el).animationName);

/** Starts a fake prompt in "ask", then moves into "other" so "ask" waits unseen. */
async function waitUnseen(page: Page) {
  const agent = tileFor(page, "ask").getByTestId("pane-agent");
  await runInPane(page, agent, `${FAKE_AGENT} cycle 3`, "working");
  await tileFor(page, "other").getByTestId("tile-title").click();
  await expect.poll(() => paneFlatText(agent), { timeout: 10_000 }).toContain("(y/n)");
  await expect(row(page, "ask")).toHaveAttribute("data-status", "waiting", { timeout: 10_000 });
}

test("a waiting session pulses until you go into its tile, then stays yellow but still", async () => {
  const { page } = ctx;
  await waitUnseen(page);
  await expect(row(page, "ask")).toHaveAttribute("data-seen", "false");
  await expect(row(page, "ask")).toHaveClass(/session-waiting/);
  expect(await dotAnimation(row(page, "ask").getByTestId("status-dot"))).not.toBe("none");
  expect(await dotAnimation(tileFor(page, "ask").getByTestId("tile-status"))).not.toBe("none");

  // Click into its tile: seen.
  await tileFor(page, "ask").getByTestId("pane-agent").click();
  await expect(row(page, "ask")).toHaveAttribute("data-seen", "true");
  await expect(row(page, "ask")).toHaveAttribute("data-status", "waiting");
  await expect(row(page, "ask")).not.toHaveClass(/session-waiting/);
  await expect(tileFor(page, "ask").getByTestId("tile-status")).toHaveAttribute("data-seen", "true");
  expect(await dotAnimation(row(page, "ask").getByTestId("status-dot"))).toBe("none");
  expect(await dotAnimation(tileFor(page, "ask").getByTestId("tile-status"))).toBe("none");

  // Looking away doesn't bring the pulse back while it keeps waiting.
  await tileFor(page, "other").getByTestId("tile-title").click();
  await expect(row(page, "ask")).toHaveAttribute("data-seen", "true");
  await page.screenshot({ path: join(SCREENS, "waiting-seen.png") });
});

test("its next wait asks for attention again", async () => {
  const { page } = ctx;
  const agent = tileFor(page, "ask").getByTestId("pane-agent");
  await runInPane(page, agent, "y", "Applied.");
  await expect(row(page, "ask")).not.toHaveAttribute("data-status", "waiting", { timeout: 10_000 });
  // The fake agent idles in the foreground after answering: stop it, then ask again.
  await agent.click();
  await page.keyboard.press("Control+C");
  await waitUnseen(page);
  await expect(row(page, "ask")).toHaveAttribute("data-seen", "false");
  await expect(row(page, "ask")).toHaveClass(/session-waiting/);
});

test("being in the tile doesn't count while AgentMob isn't the front window", async () => {
  const { page } = ctx;
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await tileFor(page, "ask").getByTestId("tile-title").click();
  await page.waitForTimeout(300);
  await expect(row(page, "ask")).toHaveAttribute("data-seen", "false");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(page, "ask")).toHaveAttribute("data-seen", "true");
});
