// Iteration 9: the user's first round of feedback, one test per point.
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, runInPane, SCREENS, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString();

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  git("branch", "feat/old"); // an existing branch, not checked out anywhere
  userData = tempDir("agentmob-e2e-feedback-");
  ctx = await launchApp({ userData, env: { AGENTMOB_REFRESH_MS: "500" } });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tileFor = (page: Page, branch: string): Locator => page.locator(`[data-testid=tile][data-branch="${branch}"]`);
const idOf = async (page: Page, branch: string) => (await row(page, branch).getAttribute("data-session-id")) ?? "";

async function newSession(page: Page, branch: string) {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
}

test("the app has a logo, and a help page explains worktrees", async () => {
  const { app, page } = ctx;
  await expect(page.locator(".brand svg.logo")).toBeVisible();
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await page.getByTestId("help").click();
  const help = page.getByTestId("help-dialog");
  await expect(help).toContainText("How sessions and worktrees work");
  await expect(help).toContainText("Worktree");
  await page.screenshot({ path: join(SCREENS, "feedback-help.png") });
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
});

test("new session: new branch shows its folder; an existing branch gets one; taken names are refused", async () => {
  const { page } = ctx;
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill("feat/x");
  await expect(page.getByTestId("folder-preview")).toContainText(join(repoRoot, "demo-worktrees", "feat-x"));
  // New branches start from the default branch, and the remote update is on unless unchecked.
  await expect(page.getByTestId("start-select")).toHaveValue("main");
  await expect(page.getByTestId("update-check")).toBeChecked();
  await page.screenshot({ path: join(SCREENS, "new-session-start-from.png") });
  // A branch that exists can't be "new": the dialog says where to find it.
  await page.getByTestId("branch-input").fill("feat/old");
  await expect(page.getByTestId("branch-taken")).toBeVisible();
  await expect(page.getByTestId("create-session")).toBeDisabled();

  await page.getByTestId("mode-existing-branch").check();
  await expect(page.getByTestId("branch-select")).toHaveValue("feat/old");
  await expect(page.getByTestId("folder-preview")).toContainText(join(repoRoot, "demo-worktrees", "feat-old"));
  await page.screenshot({ path: join(SCREENS, "feedback-new-session.png") });
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
  await expect(tileFor(page, "feat/old")).toBeVisible();
  const wt = join(repoRoot, "demo-worktrees", "feat-old");
  expect(execFileSync("git", ["branch", "--show-current"], { cwd: wt }).toString().trim()).toBe("feat/old");
});

test("sessions are named after their branch and can be renamed", async () => {
  const { page } = ctx;
  await newSession(page, "feat/x");
  await expect(row(page, "feat/x").getByTestId("session-name")).toHaveText("feat/x");
  await expect(row(page, "feat/x").getByTestId("session-where")).toHaveText("folder feat-x");
  await expect(row(page, "main").getByTestId("session-where")).toHaveText("repo folder");

  // Double-click → rename; the tile shows the name and the branch.
  await row(page, "feat/x").getByTestId("session-name").dblclick();
  await row(page, "feat/x").getByTestId("rename-input").fill("Login rework");
  await row(page, "feat/x").getByTestId("rename-input").press("Enter");
  await expect(row(page, "feat/x").getByTestId("session-name")).toHaveText("Login rework");
  await expect(row(page, "feat/x").getByTestId("session-where")).toHaveText("⎇ feat/x · folder feat-x");
  await expect(tileFor(page, "feat/x").getByTestId("tile-title")).toHaveText("Login rework · Shell · ⎇ feat/x");
  await page.screenshot({ path: join(SCREENS, "feedback-names.png") });

  // ⋯ → Rename with an empty name goes back to the branch name.
  await row(page, "feat/x").getByTestId("row-menu").click();
  await page.getByTestId("menu-rename").click();
  await row(page, "feat/x").getByTestId("rename-input").fill("");
  await row(page, "feat/x").getByTestId("rename-input").press("Enter");
  await expect(row(page, "feat/x").getByTestId("session-name")).toHaveText("feat/x");
});

test("in focus mode, clicking another session focuses that one", async () => {
  const { page } = ctx;
  const grid = page.getByTestId("grid");
  await tileFor(page, "feat/old").getByTestId("pane-agent").locator(".xterm").click();
  await page.keyboard.press("Meta+Enter");
  await expect(grid).toHaveAttribute("data-maximized", await idOf(page, "feat/old"));

  await row(page, "feat/x").click();
  await expect(grid).toHaveAttribute("data-maximized", await idOf(page, "feat/x"));
  await expect(tileFor(page, "feat/x")).toBeVisible();
  await expect(tileFor(page, "feat/old")).toBeHidden();

  // A hidden session clicked in focus mode opens and takes the focus.
  await row(page, "main").click();
  await expect(grid).toHaveAttribute("data-maximized", await idOf(page, "main"));
  await page.keyboard.press("Meta+Enter");
  await expect(grid).toHaveAttribute("data-maximized", "");
});

test("the diff says what it compares; on main it isn't empty after a commit when there's an upstream", async () => {
  const { page } = ctx;
  const diffBase = (branch: string) => tileFor(page, branch).getByTestId("diff-base");
  await expect(diffBase("feat/x")).toHaveAttribute("data-scope", "branch");
  await expect(diffBase("feat/x")).toContainText("vs main");

  // The repo folder on main, no upstream: uncommitted only, and the empty state says why.
  await expect(diffBase("main")).toHaveAttribute("data-scope", "uncommitted");
  await expect(tileFor(page, "main").getByTestId("diff-empty")).toContainText("You're on main itself");

  // With an upstream, a commit on main shows up as "not pushed".
  const remote = join(repoRoot, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  git("remote", "add", "origin", remote);
  git("push", "-q", "-u", "origin", "main");
  writeFileSync(join(repo, "NOTES.md"), "agent work\n");
  await runInPane(page, tileFor(page, "main").getByTestId("pane-shell"), "git add NOTES.md && git commit -qm notes && echo committed-ok", "committed-ok");
  await expect(diffBase("main")).toHaveAttribute("data-scope", "unpushed", { timeout: 10_000 });
  await expect(diffBase("main")).toContainText("vs origin/main (not pushed)");
  await expect(tileFor(page, "main").locator('[data-testid=diff-file][data-path="NOTES.md"]')).toBeVisible();
  await page.screenshot({ path: join(SCREENS, "feedback-diff-unpushed.png") });
});

test("Stop and Delete say plainly what happens and what's kept", async () => {
  const { page } = ctx;
  await row(page, "feat/x").getByTestId("row-menu").click();
  await expect(page.getByTestId("menu-end")).toContainText("Stop agent & shell");
  await expect(page.getByTestId("menu-end")).toContainText("Folder, files and branch stay");
  await expect(page.getByTestId("menu-remove")).toContainText("Delete session");
  // The menu fits inside the sidebar (it used to be clipped on the left).
  const menu = await page.getByTestId("row-menu-popup").boundingBox();
  const bar = await page.getByTestId("sidebar").boundingBox();
  expect(menu && bar && menu.x >= bar.x && menu.x + menu.width <= bar.x + bar.width).toBe(true);
  await page.screenshot({ path: join(SCREENS, "feedback-menu.png") });
  await page.getByTestId("menu-remove").click();
  await expect(page.getByTestId("summary-happens")).toContainText("Deletes the folder feat-x.");
  await expect(page.getByTestId("summary-happens")).toContainText("Removes the session from the sidebar.");
  await expect(page.getByTestId("summary-kept")).toContainText("The branch feat/x");
  await expect(page.getByTestId("removal-confirm")).toHaveText("Delete session");
  // Unticking "Delete the folder" turns it into a plain stop, and the summary follows.
  await page.getByTestId("opt-worktree").uncheck();
  await expect(page.getByTestId("summary-happens")).not.toContainText("Deletes");
  await expect(page.getByTestId("removal-confirm")).toHaveText("Stop agent & shell");
  await page.getByTestId("opt-worktree").check();
  await page.screenshot({ path: join(SCREENS, "feedback-delete-dialog.png") });
  await page.keyboard.press("Escape");
});

test("a worktree or repository nested in the repo folder never breaks the diff (\"bad request\")", async () => {
  const { page } = ctx;
  // What the user hit: an agent created a worktree *inside* the repo folder, and a
  // vendored repository sits there too. git lists both as untracked "dir/".
  git("worktree", "add", "-q", "-b", "chore/bug-fixes", join(repo, ".worktrees", "2026-11-18-bug-fixes"));
  execFileSync("git", ["init", "-q", join(repo, "vendor", "lib")]);
  writeFileSync(join(repo, "vendor", "lib", "x.txt"), "x\n");
  writeFileSync(join(repo, "TODO.md"), "todo\n"); // a plain untracked file triggers a refresh

  const tile = tileFor(page, "main");
  const nested = tile.locator('[data-testid=diff-file][data-path="vendor/lib"]');
  await expect(nested).toBeVisible({ timeout: 10_000 });
  await expect(nested).toHaveAttribute("data-nested", "true");
  await expect(nested.locator(".diff-path")).toHaveText("vendor/lib/");
  // Rendered left-to-right: the slash is at the end, not the start.
  const slashAtEnd = await nested.locator(".diff-path bdi").evaluate((el) => {
    const range = document.createRange();
    const text = el.firstChild as Text;
    range.setStart(text, text.length - 1);
    range.setEnd(text, text.length);
    const slash = range.getBoundingClientRect();
    return slash.left >= el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2;
  });
  expect(slashAtEnd).toBe(true);
  // This repo's own worktree is a session of its own, not a diff entry.
  await expect(tile.locator('[data-testid=diff-file][data-path^=".worktrees"]')).toHaveCount(0);
  await expect(row(page, "chore/bug-fixes")).toBeVisible({ timeout: 5_000 });

  await nested.click();
  await expect(tile.getByTestId("diff-skipped")).toContainText("its own git repository");
  await expect(tile.locator(".diff-error")).toHaveCount(0);
  await tile.locator('[data-testid=diff-file][data-path="TODO.md"]').click();
  await expect(tile.getByTestId("diff-editor")).toHaveAttribute("data-path", "TODO.md");
  await expect(tile.locator(".diff-error")).toHaveCount(0);
  await page.screenshot({ path: join(SCREENS, "feedback-diff-nested.png") });
});
