// User feedback, round 3: app icon on native dialogs; removing a repo; commit history.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, normalizeSpaces, SCREENS, stubFolderPicker, tempDir, testTmuxHasSession, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;
const scratch: string[] = [];

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round3-");
  ctx = await launchApp({ userData, env: { AGENTMOB_REFRESH_MS: "500", AGENTMOB_STATUS_POLL_MS: "200" } });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot, ...scratch]) rmSync(d, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tile = (page: Page): Locator => page.getByTestId("tile").first();
const gitIn = (dir: string, ...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString();
const commitIn = (dir: string, msg: string) => gitIn(dir, "-c", "user.email=e@x", "-c", "user.name=Hist Tester", "commit", "-qam", msg);

interface Box {
  message: string;
  detail: string;
  buttons: string[];
  checkboxLabel: string;
  iconSize: { width: number; height: number } | null;
}

/** Answers the next native message boxes with `response` / `checkbox` and records what was asked. */
async function answerMessageBox(app: ElectronApplication, response: number, checkbox = false) {
  await app.evaluate(
    ({ dialog }, [r, c]) => {
      Object.assign(dialog, {
        showMessageBox: async (
          _win: unknown,
          opts: { message: string; detail?: string; buttons?: string[]; checkboxLabel?: string; icon?: { isEmpty(): boolean; getSize(): { width: number; height: number } } },
        ) => {
          (globalThis as unknown as { lastBox: Box }).lastBox = {
            message: opts.message,
            detail: opts.detail ?? "",
            buttons: opts.buttons ?? [],
            checkboxLabel: opts.checkboxLabel ?? "",
            iconSize: opts.icon && !opts.icon.isEmpty() ? opts.icon.getSize() : null,
          };
          return { response: r, checkboxChecked: c };
        },
      });
    },
    [response, checkbox] as const,
  );
}
const lastBox = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { lastBox?: Box }).lastBox ?? null);

test("the git init dialog carries AgentMob's icon, not Electron's", async () => {
  const { app, page } = ctx;
  const plain = tempDir("agentmob-plain-");
  scratch.push(plain);
  mkdirSync(join(plain, "src"));
  writeFileSync(join(plain, "src", "a.txt"), "a\n");
  await stubFolderPicker(app, plain);
  await answerMessageBox(app, 2); // Cancel
  await page.getByTestId("add-repo").click();
  await expect.poll(async () => (await lastBox(app))?.message ?? "").toContain("isn't a git repository");
  const box = await lastBox(app);
  expect(box?.iconSize?.width).toBeGreaterThan(0);
  await expect(page.getByTestId("repo")).toHaveCount(0);
});

test("the History tab lists the session's commits and shows what each one changed", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill("feat/hist");
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(row(page, "feat/hist")).toBeVisible();
  const wt = (await row(page, "feat/hist").getByTestId("session-where").getAttribute("title")) ?? "";
  expect(existsSync(wt)).toBe(true);

  writeFileSync(join(wt, "notes.txt"), "first note\n");
  gitIn(wt, "add", "notes.txt");
  commitIn(wt, "Add notes");
  writeFileSync(join(wt, "README.md"), "# demo\nedited on the branch\n");
  commitIn(wt, "Edit the readme\n\nWith a body line.");

  await tile(page).getByTestId("tab-history").click();
  const commits = tile(page).getByTestId("commit");
  await expect(commits).toHaveCount(3);
  await expect(tile(page).getByTestId("history-summary")).toHaveText("2 commits on feat/hist since main");
  await expect(commits.nth(0)).toHaveAttribute("data-mine", "true");
  await expect(commits.nth(1)).toHaveAttribute("data-mine", "true");
  await expect(commits.nth(2)).toHaveAttribute("data-mine", "false");
  await expect(tile(page).getByTestId("history-divider")).toHaveText("main and earlier");
  await expect(commits.nth(0)).toContainText("Edit the readme");
  await expect(commits.nth(0)).toContainText("Hist Tester");

  // Newest commit selected by default: full message, its file, its diff.
  await expect(tile(page).getByTestId("commit-message")).toHaveText("Edit the readme\n\nWith a body line.");
  await expect(tile(page).getByTestId("commit-file")).toHaveCount(1);
  await expect(tile(page).getByTestId("commit-file")).toHaveAttribute("data-path", "README.md");
  await expect(tile(page).getByTestId("history-editor")).toHaveAttribute("data-path", "README.md");
  const modified = () =>
    tile(page).locator("[data-testid=history-view] .monaco-diff-editor .monaco-editor .view-lines").last().innerText().then(normalizeSpaces).catch(() => "");
  await expect.poll(modified).toContain("edited on the branch");

  // Another commit: its own files.
  await commits.nth(1).click();
  await expect(tile(page).getByTestId("commit-file")).toHaveAttribute("data-path", "notes.txt");
  await expect(tile(page).getByTestId("commit-file")).toHaveAttribute("data-status", "added");
  await expect.poll(modified).toContain("first note");
  await page.screenshot({ path: join(SCREENS, "history.png") });

  // The root commit diffs against an empty tree.
  await commits.nth(2).click();
  await expect(tile(page).getByTestId("commit-detail")).toContainText("first commit");
  await expect(tile(page).getByTestId("commit-file")).toHaveAttribute("data-status", "added");

  // A commit made meanwhile shows up without reopening the tab.
  writeFileSync(join(wt, "notes.txt"), "first note\nsecond note\n");
  commitIn(wt, "More notes");
  await expect(commits).toHaveCount(4, { timeout: 5_000 });
  await expect(commits.nth(0)).toContainText("More notes");
  await expect(tile(page).getByTestId("history-summary")).toHaveText("3 commits on feat/hist since main");
});

test("a repo can be removed from AgentMob: sessions stopped, nothing deleted, back when re-added", async () => {
  const { app, page } = ctx;
  const id = (await row(page, "feat/hist").getAttribute("data-session-id")) ?? "";
  const wt = (await row(page, "feat/hist").getByTestId("session-where").getAttribute("title")) ?? "";
  await expect(tile(page).getByTestId("pane-shell")).toHaveAttribute("data-status", "live");
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true);

  await page.getByTestId("repo-menu").click();
  await expect(page.getByTestId("menu-remove-repo")).toContainText("Folder, worktrees and branches stay on disk");
  await page.screenshot({ path: join(SCREENS, "repo-menu.png") });

  // Cancel: nothing changes.
  await answerMessageBox(app, 1);
  await page.getByTestId("menu-remove-repo").click();
  await expect.poll(async () => (await lastBox(app))?.message ?? "").toBe("Remove demo from AgentMob?");
  const box = await lastBox(app);
  expect(box?.detail).toContain("1 session still running will be stopped");
  expect(box?.detail).toContain("Nothing is deleted");
  expect(box?.buttons).toEqual(["Stop and remove", "Cancel"]);
  expect(box?.checkboxLabel).toBe("Save their terminal history first");
  expect(box?.iconSize?.width).toBeGreaterThan(0);
  await expect(page.getByTestId("repo")).toHaveCount(1);
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true);

  // Remove, saving the history.
  await answerMessageBox(app, 0, true);
  await page.getByTestId("repo-menu").click();
  await page.getByTestId("menu-remove-repo").click();
  await expect(page.getByTestId("repo")).toHaveCount(0);
  await expect(page.getByTestId("tile")).toHaveCount(0);
  await expect(page.getByTestId("sidebar-info")).toContainText("Nothing was deleted on disk");
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(false);
  expect(existsSync(wt)).toBe(true);
  expect(gitIn(repo, "branch", "--list", "feat/hist")).toContain("feat/hist");
  expect(readdirSync(join(userData, "scrollback")).length).toBeGreaterThan(0);
  await page.screenshot({ path: join(SCREENS, "repo-removed.png") });

  // A later sync doesn't bring it back; adding the folder again does, with its sessions.
  await page.waitForTimeout(1200);
  await expect(page.getByTestId("repo")).toHaveCount(0);
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await expect(row(page, "main")).toBeVisible();
  await expect(row(page, "feat/hist")).toBeVisible();
  await expect(row(page, "feat/hist")).toHaveAttribute("data-session-id", id);
});

