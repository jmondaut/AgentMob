// User feedback, round 6: choosing an agent in the New session dialog starts it.
import { rmSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, paneFlatText, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round6-");
  ctx = await launchApp({ userData });
  await stubFolderPicker(ctx.app, repo);
  await ctx.page.getByTestId("add-repo").click();
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot]) rmSync(d, { recursive: true, force: true });
});

const tileFor = (page: Page, branch: string): Locator => page.locator(`[data-testid=tile][data-branch="${branch}"]`);

async function create(page: Page, branch: string, agent: string) {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption(agent);
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
}

test("a new session with Copilot starts Copilot in its agent pane, no click needed", async () => {
  const { page } = ctx;
  await create(page, "feat/with-copilot", "copilot");
  const agent = tileFor(page, "feat/with-copilot").getByTestId("pane-agent");
  await expect.poll(() => paneFlatText(agent), { timeout: 10_000 }).toContain("fake-copilot-started");
  await expect(tileFor(page, "feat/with-copilot").getByTestId("tile-title")).toContainText("Copilot");
  // The shell pane is left alone.
  expect(await paneFlatText(tileFor(page, "feat/with-copilot").getByTestId("pane-shell"))).not.toContain("fake-copilot-started");
});

test("Claude and Codex start the same way; Shell starts nothing", async () => {
  const { page } = ctx;
  await create(page, "feat/with-codex", "codex");
  await expect.poll(() => paneFlatText(tileFor(page, "feat/with-codex").getByTestId("pane-agent")), { timeout: 10_000 }).toContain("fake-codex-started");

  await create(page, "feat/with-claude", "claude");
  await expect.poll(() => paneFlatText(tileFor(page, "feat/with-claude").getByTestId("pane-agent")), { timeout: 10_000 }).toContain("fake-claude-started");

  await create(page, "feat/plain-shell", "shell");
  const agent = tileFor(page, "feat/plain-shell").getByTestId("pane-agent");
  await expect(agent).toHaveAttribute("data-status", "live");
  await page.waitForTimeout(800);
  expect(await paneFlatText(agent)).not.toContain("fake-");
});
