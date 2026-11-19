// User feedback, round 8: Shift+Enter makes a new line in Claude Code (not "submit").
import { rmSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, paneFlatText, runInPane, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round8-");
  ctx = await launchApp({ userData });
  await stubFolderPicker(ctx.app, repo);
  await ctx.page.getByTestId("add-repo").click();
  await ctx.page.getByTestId("new-session").click();
  await ctx.page.getByTestId("branch-input").fill("feat/keys");
  await ctx.page.getByTestId("agent-select").selectOption("shell");
  await ctx.page.getByTestId("create-session").click();
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot]) rmSync(d, { recursive: true, force: true });
});

const agentPane = (page: Page): Locator => page.locator('[data-testid=tile][data-branch="feat/keys"]').getByTestId("pane-agent");

test("Shift+Enter reaches the program as ESC CR (Option+Enter: a new line), Enter as plain CR", async () => {
  const { page } = ctx;
  const pane = agentPane(page);
  await expect(pane).toHaveAttribute("data-status", "live");
  // Raw mode + od: shows exactly the bytes a TUI like Claude Code receives (4 of them).
  // `rea""dy` prints "ready" only once the line runs (the typed command doesn't contain it).
  await runInPane(page, pane, 'stty raw -echo; echo rea""dy; head -c 4 | od -An -c; stty sane', /ready\r?$|ready\s*$/m);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("x");
  await page.keyboard.press("Enter");
  // od -c prints ESC as 033 and CR as \r: Shift+Enter = 033 \r, then x, then Enter = \r.
  await expect.poll(() => paneFlatText(pane), { timeout: 10_000 }).toMatch(/033\s+\\r\s+x\s+\\r/);
});
