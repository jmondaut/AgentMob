import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, normalizeSpaces, runInPane, SCREENS, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-diff-");
  ctx = await launchApp({ userData });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const tile = (page: Page): Locator => page.getByTestId("tile").first();
const fileRow = (page: Page, path: string): Locator => tile(page).locator(`[data-testid=diff-file][data-path="${path}"]`);
/** Text of the modified side: the diff editor's last code editor (side-by-side or inline). */
const modifiedText = (page: Page) =>
  tile(page)
    .locator("[data-testid=diff-view] .monaco-diff-editor .monaco-editor .view-lines")
    .last()
    .innerText()
    .then(normalizeSpaces)
    .catch(() => "");

test("a new session's Diff tab shows no changes against main", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill("feat/diff");
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await expect(tile(page).getByTestId("tab-diff")).toHaveAttribute("aria-selected", "true");
  await expect(tile(page).getByTestId("diff-files")).toContainText("vs main · 0 files");
  await expect(tile(page).getByText("No changes.")).toBeVisible();
});

test("editing a file in the shell pane updates the diff within ~1 s", async () => {
  const { page } = ctx;
  const shell = tile(page).getByTestId("pane-shell");
  await expect(shell).toHaveAttribute("data-status", "live");
  await shell.locator(".xterm").click();
  await page.keyboard.type("echo 'hello from the shell' >> README.md");
  const start = Date.now(); // from pressing Enter, i.e. from the edit itself
  await page.keyboard.press("Enter");
  await expect(fileRow(page, "README.md")).toHaveAttribute("data-status", "modified", { timeout: 3_000 });
  const listed = Date.now() - start;
  await expect.poll(() => modifiedText(page), { timeout: 3_000 }).toContain("hello from the shell");
  const shown = Date.now() - start;
  console.log(`diff: file listed ${listed} ms, new text shown ${shown} ms after Enter`);
  expect(shown).toBeLessThan(1_500); // SPEC "~1 s", with headroom for CI jitter
});

test("untracked, committed and deleted files all show up, vs the merge base", async () => {
  const { page } = ctx;
  const shell = tile(page).getByTestId("pane-shell");
  await runInPane(page, shell, "printf 'brand new\\n' > notes.txt", "$");
  await expect(fileRow(page, "notes.txt")).toHaveAttribute("data-status", "untracked");

  // Committed on the branch: still part of the diff against main.
  await runInPane(page, shell, "git add -A && git -c user.email=e@x -c user.name=e commit -qm wip && echo committed", "committed");
  await expect(fileRow(page, "notes.txt")).toHaveAttribute("data-status", "added");
  await expect(fileRow(page, "README.md")).toHaveAttribute("data-status", "modified");

  await runInPane(page, shell, "git rm -q README.md && echo removed", "removed");
  await expect(fileRow(page, "README.md")).toHaveAttribute("data-status", "deleted");
  await expect(tile(page).getByTestId("diff-files")).toContainText("2 files");

  await fileRow(page, "notes.txt").click();
  await expect(tile(page).getByTestId("diff-editor")).toHaveAttribute("data-path", "notes.txt");
  await expect.poll(() => modifiedText(page)).toContain("brand new");
  // Monaco's icon font must load (iter-04: missing codicon CSS → gutter showed boxes).
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].find((f) => f.family.replace(/"/g, "") === "codicon")?.status))
    .toBe("loaded");
  await page.screenshot({ path: join(SCREENS, "diff.png") });
});

test("switching to Preview and back keeps the diff (hidden, not destroyed)", async () => {
  const { page } = ctx;
  const editor = tile(page).locator("[data-testid=diff-view] .monaco-diff-editor");
  await editor.evaluate((el) => el.setAttribute("data-marker", "kept"));
  await tile(page).getByTestId("tab-preview").click();
  await expect(tile(page).getByTestId("diff-view")).toBeHidden();
  await tile(page).getByTestId("tab-diff").click();
  await expect(tile(page).getByTestId("diff-view")).toBeVisible();
  await expect(editor).toHaveAttribute("data-marker", "kept");
});

test("binary files are listed but not shown as text", async () => {
  const { page } = ctx;
  const shell = tile(page).getByTestId("pane-shell");
  await runInPane(page, shell, "printf 'PNG\\000\\001\\002' > logo.bin && echo made", "made");
  await fileRow(page, "logo.bin").click();
  await expect(tile(page).getByTestId("diff-skipped")).toContainText("Binary");
});

test("a symlink to a file outside the worktree shows its link text, never the target", async () => {
  const { page } = ctx;
  const secret = join(repoRoot, "secret.txt");
  const shell = tile(page).getByTestId("pane-shell");
  await runInPane(page, shell, `echo TOP-SECRET-VALUE > ${secret} && ln -s ${secret} leak.txt && echo linked`, "linked");
  await fileRow(page, "leak.txt").click();
  await expect(tile(page).getByTestId("diff-editor")).toHaveAttribute("data-path", "leak.txt");
  await expect.poll(() => modifiedText(page)).toContain("symlink →");
  expect(await modifiedText(page)).not.toContain("TOP-SECRET-VALUE");
});
