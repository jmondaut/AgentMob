// User feedback, round 2: stopping a stopped session; adding a folder without git.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, SCREENS, stubFolderPicker, tempDir, testTmuxHasSession, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;
const scratch: string[] = [];

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round2-");
  ctx = await launchApp({ userData, env: { AGENTMOB_REFRESH_MS: "500", AGENTMOB_STATUS_POLL_MS: "200" } });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot, ...scratch]) rmSync(d, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const gitIn = (dir: string, ...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString();

/** Answers the next native message box with `response` and records what it asked. */
async function answerMessageBox(app: ElectronApplication, response: number) {
  await app.evaluate(({ dialog }, r) => {
    Object.assign(dialog, {
      showMessageBox: async (_win: unknown, opts: { message: string; detail?: string; buttons?: string[] }) => {
        (globalThis as unknown as { lastBox: unknown }).lastBox = { message: opts.message, detail: opts.detail ?? "", buttons: opts.buttons ?? [] };
        return { response: r, checkboxChecked: false };
      },
    });
  }, response);
}
const lastBox = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { lastBox?: { message: string; detail: string; buttons: string[] } }).lastBox ?? null);

test("a stopped session says so, and can't be stopped again", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  // Never opened → nothing runs: stopped, and Stop is disabled.
  await expect(row(page, "main")).toHaveAttribute("data-status", "stopped");
  await row(page, "main").getByTestId("row-menu").click();
  await expect(page.getByTestId("menu-end")).toBeDisabled();
  await expect(page.getByTestId("menu-end")).toContainText("Already stopped");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 600);

  // Open it → running (a shell session: status unknown), Stop enabled.
  await row(page, "main").getByTestId("eye-toggle").click();
  await expect(row(page, "main")).not.toHaveAttribute("data-status", "stopped");
  const id = (await row(page, "main").getAttribute("data-session-id")) ?? "";
  await expect.poll(() => testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true);
  await row(page, "main").getByTestId("row-menu").click();
  await expect(page.getByTestId("menu-end")).toBeEnabled();
  await page.getByTestId("menu-end").click();
  await page.getByTestId("removal-confirm").click();
  await expect(page.getByTestId("removal-done")).toContainText("Stopped the agent and shell panes");
  await page.getByTestId("removal-close").click();

  // Stopped now: the dot says so and Stop is disabled again.
  await expect(row(page, "main")).toHaveAttribute("data-status", "stopped");
  await expect(row(page, "main").getByTestId("status-dot")).toHaveAttribute("title", "Stopped — nothing is running");
  await row(page, "main").getByTestId("row-menu").click();
  await expect(page.getByTestId("menu-end")).toBeDisabled();
  await page.screenshot({ path: join(SCREENS, "round2-stopped.png") });
  await page.mouse.click(5, 600);
});

test("a folder without git can be initialized when it's added (files committed)", async () => {
  const { app, page } = ctx;
  const dir = tempDir("agentmob-plain-");
  scratch.push(dir);
  writeFileSync(join(dir, "index.html"), "<h1>workshop</h1>\n");
  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "node_modules", "x.js"), "x\n");

  await stubFolderPicker(app, dir);
  await answerMessageBox(app, 0); // "Initialize and commit the files"
  await page.getByTestId("add-repo").click();
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(dir)}"]`)).toBeVisible();
  await expect(page.locator(".sidebar-notice")).toHaveCount(0);

  const box = await lastBox(app);
  expect(box?.message).toContain("isn't a git repository yet");
  expect(box?.buttons[0]).toBe("Initialize and commit the files");
  expect(box?.detail).toContain("node_modules"); // warned: no .gitignore
  expect(gitIn(dir, "log", "--oneline")).toContain("Initial commit");
  expect(gitIn(dir, "ls-files")).toContain("index.html");
  // Its repo folder is a session, and new sessions can branch from the first commit.
  await page.locator(`[data-testid=repo][data-repo="${basename(dir)}"]`).getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill("feat/page");
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
  expect(existsSync(join(`${dir}-worktrees`, "feat-page", "index.html"))).toBe(true);
  scratch.push(`${dir}-worktrees`);
});

test("cancelling leaves the folder untouched; the empty-commit option commits nothing", async () => {
  const { app, page } = ctx;
  const cancelled = tempDir("agentmob-plain-");
  scratch.push(cancelled);
  writeFileSync(join(cancelled, "a.txt"), "a\n");
  await stubFolderPicker(app, cancelled);
  await answerMessageBox(app, 2); // Cancel
  await page.getByTestId("add-repo").click();
  await page.waitForTimeout(300);
  expect(existsSync(join(cancelled, ".git"))).toBe(false);
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(cancelled)}"]`)).toHaveCount(0);

  const empty = tempDir("agentmob-plain-");
  scratch.push(empty);
  writeFileSync(join(empty, "a.txt"), "a\n");
  await stubFolderPicker(app, empty);
  await answerMessageBox(app, 1); // "Initialize with an empty first commit"
  await page.getByTestId("add-repo").click();
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(empty)}"]`)).toBeVisible();
  expect(gitIn(empty, "log", "--oneline")).toContain("Initial commit");
  expect(gitIn(empty, "ls-files")).toBe("");
});

test("a repository without any commit gets its first commit; a failed init leaves nothing behind", async () => {
  const { app, page } = ctx;
  const noCommits = tempDir("agentmob-plain-");
  scratch.push(noCommits);
  writeFileSync(join(noCommits, "a.txt"), "a\n");
  gitIn(noCommits, "init", "-q");
  await stubFolderPicker(app, noCommits);
  await answerMessageBox(app, 0); // "Commit the files"
  await page.getByTestId("add-repo").click();
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(noCommits)}"]`)).toBeVisible();
  expect((await lastBox(app))?.message).toContain("without any commit yet");
  expect(gitIn(noCommits, "ls-files")).toContain("a.txt");

  // git add fails (an unreadable file): the .git AgentMob just created is removed.
  const broken = tempDir("agentmob-plain-");
  scratch.push(broken);
  writeFileSync(join(broken, "secret.txt"), "s\n");
  chmodSync(join(broken, "secret.txt"), 0o000);
  await stubFolderPicker(app, broken);
  await answerMessageBox(app, 0);
  await page.getByTestId("add-repo").click();
  await expect(page.locator(".sidebar-notice")).toContainText("Nothing was changed");
  expect(existsSync(join(broken, ".git"))).toBe(false);
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(broken)}"]`)).toHaveCount(0);
  chmodSync(join(broken, "secret.txt"), 0o600);
});

test("a repository whose own git settings run programs is shown before it's added", async () => {
  const { app, page } = ctx;
  const dir = tempDir("agentmob-risky-");
  scratch.push(dir);
  const marker = join(dir, "..", `${basename(dir)}-ran`);
  scratch.push(marker);
  gitIn(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "a\n");
  gitIn(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "add", ".");
  gitIn(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init");
  gitIn(dir, "config", "filter.x.clean", `touch '${marker}'; cat`);
  writeFileSync(join(dir, ".gitattributes"), "* filter=x\n");

  // Cancel: not added, and git never ran the filter.
  await stubFolderPicker(app, dir);
  await answerMessageBox(app, 1);
  await page.getByTestId("add-repo").click();
  await expect.poll(async () => (await lastBox(app))?.message ?? "").toBe(`${basename(dir)}'s git settings run programs`);
  expect((await lastBox(app))?.detail).toContain("filter.x.clean = touch");
  expect((await lastBox(app))?.buttons).toEqual(["Add anyway", "Cancel"]);
  await page.waitForTimeout(300);
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(dir)}"]`)).toHaveCount(0);
  expect(existsSync(marker)).toBe(false);

  // "Add anyway": the user's choice.
  await answerMessageBox(app, 0);
  await page.getByTestId("add-repo").click();
  await expect(page.locator(`[data-testid=repo][data-repo="${basename(dir)}"]`)).toBeVisible();
});
