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

// One flow, in order: add repo → 2 sessions → env checks → quit → relaunch.
test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-sessions-");
  ctx = await launchApp({ userData });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const tiles = (page: Page) => page.getByTestId("tile");
const tileFor = (page: Page, branch: string): Locator => page.locator(`[data-testid=tile][data-branch="${branch}"]`);
/** Agent sessions open on the agent pane alone (SPEC §3): show the shell pane. */
async function showShell(tile: Locator) {
  const chip = tile.getByTestId("toggle-shell");
  if (!/chip-on/.test((await chip.getAttribute("class")) ?? "")) await chip.click();
  await expect(tile.getByTestId("pane-shell")).toBeVisible();
}

async function createSession(page: Page, opts: { branch: string; agent: string }) {
  await page.getByTestId("new-session").click();
  const dialog = page.getByTestId("new-session-dialog");
  await expect(dialog).toBeVisible();
  await page.getByTestId("branch-input").fill(opts.branch);
  await page.getByTestId("agent-select").selectOption(opts.agent);
  await page.getByTestId("create-session").click();
  await expect(dialog).toBeHidden();
}

test("add a repo, create a session on a new branch, open the repo folder from the dialog", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await expect(page.getByTestId("repo")).toHaveAttribute("data-repo", "demo");

  await createSession(page, { branch: "feat/one", agent: "claude" });

  // The repo folder is already a (hidden) session: the dialog offers to open it.
  await page.getByTestId("new-session").click();
  const existing = page.locator('[data-testid=existing-folder][data-branch="main"]');
  await expect(existing).toContainText("repo folder");
  await existing.getByTestId("open-existing").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();

  // Adding the repo discovered its main worktree first (slot 0), so the new branch
  // took slot 1. Tiles are in the order they were opened, named after their branch.
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.getByTestId("tile-title").nth(0)).toHaveText("feat/one · Claude Code");
  await expect(page.getByTestId("tile-title").nth(1)).toHaveText("main · Shell");
  await expect(page.getByTestId("session-row")).toHaveCount(2);
});

test("both panes run in the worktree with PORT and AGENTMOB_SESSION_ID", async () => {
  const { page } = ctx;
  const cases = [
    { branch: "feat/one", cwd: join(repoRoot, "demo-worktrees", "feat-one"), port: "3200" },
    { branch: "main", cwd: repo, port: "3100" },
  ];
  for (const c of cases) {
    const tile = tileFor(page, c.branch);
    const id = await tile.getAttribute("data-session-id");
    expect(id).toMatch(/^[0-9a-f]{10}$/);
    await showShell(tile);
    for (const pane of ["pane-agent", "pane-shell"]) {
      const p = tile.getByTestId(pane);
      await expect(p).toHaveAttribute("data-status", "live");
      await runInPane(page, p, "pwd", c.cwd);
      await runInPane(page, p, "echo PORT=$PORT", `PORT=${c.port}`);
      await runInPane(page, p, "echo SID=$AGENTMOB_SESSION_ID", `SID=${id}`);
    }
  }
  await page.screenshot({ path: join(SCREENS, "sessions-2-tiles.png") });
});

test("quit + relaunch reattaches to the same tmux sessions with scrollback", async () => {
  let { page } = ctx;
  const shell = tileFor(page, "feat/one").getByTestId("pane-shell");
  await runInPane(page, shell, "for i in $(seq 1 80); do echo line-$i; done", /line-80/);
  const id = await tileFor(page, "feat/one").getAttribute("data-session-id");

  await ctx.close();
  // The app is gone; the agents are not.
  expect(testTmuxHasSession(`agentmob-${id}-agent`)).toBe(true);
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true);

  ctx = await launchApp({ userData });
  page = ctx.page;
  await expect(tiles(page)).toHaveCount(2);
  const tile = tileFor(page, "feat/one");
  await showShell(tile);
  const shellAgain = tile.getByTestId("pane-shell");
  await expect(shellAgain).toHaveAttribute("data-status", "live");
  await expect.poll(() => paneFlatText(shellAgain), { timeout: 10_000 }).toContain("line-80");
  await expect.poll(() => paneFlatText(tile.getByTestId("pane-agent")), { timeout: 10_000 }).toContain("PORT=3200");

  // Scroll the shell pane to the top: the replayed history has the first lines.
  const box = await shellAgain.boundingBox();
  if (!box) throw new Error("shell pane has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -1000);
  await expect.poll(() => paneFlatText(shellAgain), { timeout: 5_000 }).toMatch(/line-1(?!\d)/);
  await page.screenshot({ path: join(SCREENS, "sessions-reattached.png") });

  // The same session still takes input after the reattach.
  await runInPane(page, tile.getByTestId("pane-agent"), "echo again-$PORT", "again-3200");
});
