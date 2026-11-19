// User feedback, round 7: a session with an agent opens on the agent pane alone.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, paneFlatText, runInPane, SCREENS, startTestServer, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round7-");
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
const isOn = async (chip: Locator) => /chip-on/.test((await chip.getAttribute("class")) ?? "");

async function create(page: Page, branch: string, agent: string) {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption(agent);
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
}

test("an agent session opens with only its agent pane; Shell and Preview are one click away", async () => {
  const { page } = ctx;
  await create(page, "feat/agent-only", "copilot");
  const tile = tileFor(page, "feat/agent-only");
  await expect(tile.getByTestId("pane-agent")).toBeVisible();
  await expect(tile.getByTestId("pane-shell")).toBeHidden();
  await expect(tile.getByTestId("preview-pane")).toBeHidden();
  expect(await isOn(tile.getByTestId("toggle-shell"))).toBe(false);
  expect(await isOn(tile.getByTestId("toggle-preview"))).toBe(false);
  // The agent pane takes the whole tile width.
  const [tileBox, agentBox] = await Promise.all([tile.boundingBox(), tile.getByTestId("pane-agent").boundingBox()]);
  expect(agentBox && tileBox && agentBox.width / tileBox.width).toBeGreaterThan(0.95);
  await expect.poll(() => paneFlatText(tile.getByTestId("pane-agent")), { timeout: 10_000 }).toContain("fake-copilot-started");
  await page.screenshot({ path: join(SCREENS, "agent-only.png") });

  // One click each opens them, and the shell is a live shell in the worktree.
  await tile.getByTestId("toggle-shell").click();
  await expect(tile.getByTestId("pane-shell")).toBeVisible();
  await runInPane(page, tile.getByTestId("pane-shell"), "echo shell-$PORT", /shell-\d+/);
  await tile.getByTestId("toggle-preview").click();
  await expect(tile.getByTestId("preview-pane")).toBeVisible();
});

test("a link clicked in the agent pane still opens the preview", async () => {
  const { page } = ctx;
  const server = await startTestServer();
  try {
    await create(page, "feat/link", "claude");
    const tile = tileFor(page, "feat/link");
    await expect(tile.getByTestId("preview-pane")).toBeHidden();
    const agent = tile.getByTestId("pane-agent");
    await runInPane(page, agent, `echo; echo ${server.url}/agent-link`, "agent-link");
    // xterm's screen layer sits above the rows: hover then click with the real mouse.
    const row = agent.locator(".xterm-rows > div").filter({ hasText: new RegExp(`^${server.url.replace(/[.:/]/g, "\\$&")}`) }).last();
    const box = await row.boundingBox();
    if (!box) throw new Error("link row not found");
    const x = box.x + 12;
    const y = box.y + box.height / 2;
    await page.mouse.move(x - 4, y);
    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(tile.getByTestId("preview-pane")).toBeVisible();
    await expect(tile.getByTestId("preview-pane")).toHaveAttribute("data-tab", "preview");
  } finally {
    await server.close();
  }
});

test("a Shell session opens with everything, as before", async () => {
  const { page } = ctx;
  await create(page, "feat/plain", "shell");
  const tile = tileFor(page, "feat/plain");
  await expect(tile.getByTestId("pane-shell")).toBeVisible();
  await expect(tile.getByTestId("preview-pane")).toBeVisible();
  expect(await isOn(tile.getByTestId("toggle-shell"))).toBe(true);
  expect(await isOn(tile.getByTestId("toggle-preview"))).toBe(true);
});
