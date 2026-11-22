import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import {
  killTestTmux,
  launchApp,
  makeTempRepo,
  previewInfo,
  runInPane,
  SCREENS,
  startTestServer,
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
let server: Awaited<ReturnType<typeof startTestServer>>;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString();
const wtPath = (slug: string) => join(repoRoot, "demo-worktrees", slug);

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  appendFileSync(join(repo, ".git", "info", "exclude"), "*.local\n"); // ignored in every worktree
  userData = tempDir("agentmob-e2e-remove-");
  server = await startTestServer();
  ctx = await launchApp({ userData, env: { AGENTMOB_REFRESH_MS: "500" } });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  await server?.close();
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tileFor = (page: Page, branch: string): Locator =>
  page.locator(`[data-testid=tile][data-branch="${branch}"]`);
const dialog = (page: Page) => page.getByTestId("remove-dialog");

/** Answers the next native message box with `response` and records what it asked. */
async function answerMessageBox(app: ElectronApplication, response: number) {
  await app.evaluate(({ dialog: d }, r) => {
    Object.assign(d, {
      showMessageBox: async (_win: unknown, opts: { message: string; detail?: string }) => {
        (globalThis as unknown as { lastBox: unknown }).lastBox = { message: opts.message, detail: opts.detail ?? "" };
        return { response: r, checkboxChecked: false };
      },
    });
  }, response);
}
const lastBox = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { lastBox?: { message: string; detail: string } }).lastBox ?? null);

async function newSession(page: Page, branch: string): Promise<string> {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
  const id = (await tileFor(page, branch).getAttribute("data-session-id")) ?? "";
  await expect(tileFor(page, branch).getByTestId("pane-shell")).toHaveAttribute("data-status", "live");
  return id;
}

async function openMenu(page: Page, branch: string, item: "menu-end" | "menu-remove") {
  await row(page, branch).getByTestId("row-menu").click();
  await page.getByTestId(item).click();
  await expect(dialog(page)).toBeVisible();
}

test("End stops exactly that session's agent and shell, and keeps its files", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  const keep = await newSession(page, "feat/keep");
  const id = await newSession(page, "feat/end");
  writeFileSync(join(wtPath("feat-end"), "work.txt"), "unsaved work\n");

  await openMenu(page, "feat/end", "menu-end");
  await expect(dialog(page)).toHaveAttribute("data-mode", "end");
  await page.getByTestId("opt-history").uncheck();
  await page.getByTestId("removal-confirm").click();
  await expect(page.getByTestId("removal-done")).toContainText("Stopped the agent and shell");
  await page.getByTestId("removal-close").click();

  expect(testTmuxHasSession(`agentmob-${id}-agent`)).toBe(false);
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(false);
  expect(testTmuxHasSession(`agentmob-${keep}-shell`)).toBe(true); // the other session runs on
  await expect(row(page, "feat/end")).toHaveAttribute("data-visible", "false");
  expect(readFileSync(join(wtPath("feat-end"), "work.txt"), "utf8")).toBe("unsaved work\n");
  expect(git("branch", "--list", "feat/end")).toContain("feat/end");

  // Showing it again starts fresh shells in the same worktree.
  await row(page, "feat/end").getByTestId("eye-toggle").click();
  await runInPane(page, tileFor(page, "feat/end").getByTestId("pane-shell"), "cat work.txt", "unsaved work");
});

test("the repository's own folder can be stopped, never deleted", async () => {
  const { page } = ctx;
  await openMenu(page, "main", "menu-remove");
  await expect(page.getByTestId("not-removable")).toContainText("can be stopped, never deleted");
  await expect(page.getByTestId("opt-worktree")).toBeDisabled();
  await expect(page.getByTestId("opt-worktree")).not.toBeChecked();
  await expect(page.getByTestId("opt-branch")).toBeDisabled();
  await expect(page.getByTestId("removal-confirm")).toHaveText("Stop agent & shell");
  await expect(page.getByTestId("summary-happens")).not.toContainText("Deletes");
  await expect(page.getByTestId("summary-kept")).toContainText("The folder demo");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  expect(existsSync(repo)).toBe(true);
});

test("a dirty worktree needs a stash and an ignored-files confirmation; nothing is lost", async () => {
  const { app, page } = ctx;
  const id = await newSession(page, "feat/dirty");
  const wt = wtPath("feat-dirty");
  writeFileSync(join(wt, "README.md"), "# demo\nchanged\n");
  writeFileSync(join(wt, "notes.txt"), "untracked notes\n");
  writeFileSync(join(wt, "secret.local"), "TOKEN=x\n");
  await runInPane(page, tileFor(page, "feat/dirty").getByTestId("pane-shell"), "echo history-marker-$((20+3))", "history-marker-23");

  await openMenu(page, "feat/dirty", "menu-remove");
  await expect(page.getByTestId("list-changed")).toContainText("README.md");
  await expect(page.getByTestId("list-untracked")).toContainText("notes.txt");
  await expect(page.getByTestId("list-ignored")).toContainText("secret.local");
  await expect(page.getByTestId("removal-facts")).toContainText("No upstream");

  // Defaults: stash on, but the ignored files must be acknowledged.
  await expect(page.getByTestId("opt-stash")).toBeChecked();
  await expect(page.getByTestId("removal-confirm")).toBeDisabled();
  await page.getByTestId("opt-stash").uncheck();
  await expect(page.getByTestId("removal-blocker")).toContainText("stash them");
  await page.getByTestId("opt-stash").check();
  await page.getByTestId("opt-ignored").check();
  await page.screenshot({ path: join(SCREENS, "remove-dialog.png") });
  // macOS asks again before ignored files go: Cancel keeps everything.
  await answerMessageBox(app, 1);
  await page.getByTestId("removal-confirm").click();
  await expect(page.getByTestId("removal-blocker")).toContainText("Cancelled: nothing was deleted or stopped.");
  expect((await lastBox(app))?.message).toBe("Delete 1 ignored item in feat-dirty?");
  expect((await lastBox(app))?.detail).toContain("secret.local");
  expect(readFileSync(join(wt, "secret.local"), "utf8")).toBe("TOKEN=x\n");
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true);
  await answerMessageBox(app, 0);
  await page.getByTestId("removal-confirm").click();

  await expect(page.getByTestId("removal-done")).toContainText("Removed the worktree");
  const done = await page.getByTestId("removal-done").innerText();
  await page.screenshot({ path: join(SCREENS, "remove-done.png") });
  await page.getByTestId("removal-close").click();

  // Worktree gone, row gone, panes gone — but the changes are in the stash,
  // the branch is kept, and the terminal history is in a file.
  expect(existsSync(wt)).toBe(false);
  await expect(row(page, "feat/dirty")).toHaveCount(0, { timeout: 5_000 });
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(false);
  expect(git("stash", "list")).toContain("agentmob: feat/dirty");
  expect(git("stash", "show", "--include-untracked", "--name-only", "stash@{0}")).toMatch(/README\.md[\s\S]*notes\.txt|notes\.txt[\s\S]*README\.md/);
  expect(git("branch", "--list", "feat/dirty")).toContain("feat/dirty");
  // Nothing the dialog didn't list was touched: the repo, other worktrees and
  // their files, and the other sessions' panes are all still there.
  expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("# demo\n");
  expect(readFileSync(join(wtPath("feat-end"), "work.txt"), "utf8")).toBe("unsaved work\n");
  expect(existsSync(wtPath("feat-keep"))).toBe(true);
  expect(git("worktree", "list")).toContain(wtPath("feat-keep"));
  expect(git("stash", "list").trim().split("\n")).toHaveLength(1);
  for (const b of ["feat/keep", "feat/end"]) {
    const other = (await row(page, b).getAttribute("data-session-id")) ?? "";
    expect(testTmuxHasSession(`agentmob-${other}-shell`)).toBe(true);
  }
  const file = /Saved the terminal history to (\S+\.txt)/.exec(done)?.[1] ?? "";
  expect(file.startsWith(join(userData, "scrollback"))).toBe(true);
  expect(readFileSync(file, "utf8")).toContain("history-marker-23");
});

test("if git can't remove the worktree, the agent and shell keep running", async () => {
  const { page } = ctx;
  const id = await newSession(page, "feat/nested");
  const wt = wtPath("feat-nested");
  // A nested repository: "git stash -u" leaves it behind, so the removal must stop.
  execFileSync("git", ["init", "-q", "inner"], { cwd: wt });
  writeFileSync(join(wt, "inner", "data.txt"), "precious\n");

  await openMenu(page, "feat/nested", "menu-remove");
  await page.getByTestId("opt-history").uncheck();
  await page.getByTestId("removal-confirm").click();
  await expect(page.getByTestId("removal-problem")).toContainText("weren't stashed");
  await page.getByTestId("removal-close").click();
  expect(readFileSync(join(wt, "inner", "data.txt"), "utf8")).toBe("precious\n");
  expect(testTmuxHasSession(`agentmob-${id}-agent`)).toBe(true);
  expect(testTmuxHasSession(`agentmob-${id}-shell`)).toBe(true);
  await expect(row(page, "feat/nested")).toHaveAttribute("data-visible", "true");
});

test("an unmerged branch is kept even when deleting it was asked", async () => {
  const { page } = ctx;
  await newSession(page, "feat/work");
  const wt = wtPath("feat-work");
  writeFileSync(join(wt, "feature.txt"), "done\n");
  execFileSync("git", ["add", "."], { cwd: wt });
  execFileSync("git", ["commit", "-q", "-m", "feature"], { cwd: wt });

  await openMenu(page, "feat/work", "menu-remove");
  await expect(page.getByTestId("removal-facts")).toContainText("1 commit(s) not on main");
  await page.getByTestId("opt-history").uncheck();
  await page.getByTestId("opt-branch").check();
  await page.getByTestId("removal-confirm").click();
  await expect(page.getByTestId("removal-done")).toContainText("Removed the worktree");
  await expect(page.getByTestId("removal-done")).toContainText("Kept the branch feat/work");
  await expect(page.getByTestId("removal-done")).toContainText(/not fully merged/); // git's own reason
  await page.getByTestId("removal-close").click();
  expect(existsSync(wt)).toBe(false);
  expect(git("log", "--oneline", "feat/work")).toContain("feature"); // the commit is safe
});

test("a merged branch and the preview's storage are removed when asked", async () => {
  const { app, page } = ctx;
  const id = await newSession(page, "feat/clean");
  const tile = tileFor(page, "feat/clean");
  await tile.getByTestId("tab-preview").click();
  await tile.getByTestId("browser-url").fill(`localhost:${server.port}/set?v=signed-in`);
  await tile.getByTestId("browser-url").press("Enter");
  await expect.poll(async () => (await previewInfo(app, id))?.text ?? "").toContain("/set");
  const cookies = () =>
    app.evaluate(async ({ session }, sid) => (await session.fromPartition(`persist:agentmob-${sid}`).cookies.get({})).length, id);
  expect(await cookies()).toBeGreaterThan(0);

  await openMenu(page, "feat/clean", "menu-remove");
  await expect(page.getByTestId("removal-facts")).toContainText("everything is on main");
  await page.getByTestId("opt-history").uncheck();
  await page.getByTestId("opt-branch").check();
  await page.getByTestId("opt-preview").check();
  await page.getByTestId("removal-confirm").click();
  await expect(page.getByTestId("removal-done")).toContainText("Deleted the branch feat/clean");
  await expect(page.getByTestId("removal-done")).toContainText("Cleared the preview");
  await page.getByTestId("removal-close").click();
  expect(git("branch", "--list", "feat/clean")).toBe("");
  expect(await cookies()).toBe(0);
  await expect(row(page, "feat/clean")).toHaveCount(0, { timeout: 5_000 });
});
