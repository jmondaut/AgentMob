// Iteration 21: the Diff tab keeps its scroll while the agent writes; the Files tab
// finds a file by name and opens it in vim.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { killTestTmux, launchApp, makeTempRepo, paneFlatText, runInPane, SCREENS, stubFolderPicker, tempDir, testTmuxHasSession, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;
let worktree: string;
let sessionId: string;

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-r11-");
  // vim without the user's ~/.vimrc (VIMINIT replaces it): same vim for everyone.
  ctx = await launchApp({ userData, env: { VIMINIT: "set nocompatible" } });
  worktree = join(repoRoot, "demo-worktrees", "feat-files");
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

/** File text, or `fallback` while it doesn't exist. */
const readOr = (fallback: string, path: string): string => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return fallback;
  }
};
const tile = (page: Page): Locator => page.getByTestId("tile").first();
const shell = (page: Page) => tile(page).getByTestId("pane-shell");
const filesPane = (page: Page) => tile(page).getByTestId("pane-files");
/** First line number shown in the diff's modified editor (1 = scrolled to the top). */
const firstVisibleLine = (page: Page) =>
  tile(page)
    .locator("[data-testid=diff-view] .monaco-diff-editor .editor.modified .line-numbers")
    .allInnerTexts()
    .then((t) => Math.min(...t.map(Number).filter((n) => n > 0)));

test("setup: a session with a long changed file", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill("feat/files");
  await page.getByTestId("agent-select").selectOption("shell");
  await page.getByTestId("create-session").click();
  await runInPane(page, shell(page), "seq 1 400 > long.txt && mkdir -p src/deep && echo 'export const x = 1;' > src/deep/longer-name.ts && echo made", "made");
  await expect(tile(page).locator('[data-testid=diff-file][data-path="long.txt"]')).toBeVisible();
  const first = (await page.evaluate(() => window.agentmob.state.get())).sessions.find((s) => s.branch === "feat/files");
  expect(first).toBeTruthy();
  sessionId = first?.id ?? "";
});

test("the diff stays where it was scrolled while other files (and this one) change", async () => {
  const { page } = ctx;
  await tile(page).locator('[data-testid=diff-file][data-path="long.txt"]').click();
  await expect(tile(page).getByTestId("diff-editor")).toHaveAttribute("data-path", "long.txt");
  const editor = tile(page).locator("[data-testid=diff-view] .monaco-diff-editor .editor.modified");
  await expect.poll(() => firstVisibleLine(page)).toBe(1);
  await editor.hover();
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400);
  await page.screenshot({ path: join(SCREENS, "diff-scrolled.png") });
  await expect.poll(() => firstVisibleLine(page)).toBeGreaterThan(30);
  const before = await firstVisibleLine(page);

  // Another file changes: the diff refreshes, this file's text is the same.
  await runInPane(page, shell(page), "echo other > other.txt && echo wrote-other", "wrote-other");
  await expect(tile(page).locator('[data-testid=diff-file][data-path="other.txt"]')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await firstVisibleLine(page)).toBe(before);

  // This very file grows at the end (an agent still writing it): still in place.
  await runInPane(page, shell(page), "echo 401 >> long.txt && echo grew", "grew");
  await page.waitForTimeout(800);
  expect(await firstVisibleLine(page)).toBe(before);
});

test("Files tab: typing suggests matching files, arrows choose, Enter opens vim", async () => {
  const { page } = ctx;
  await tile(page).getByTestId("tab-files").click();
  await expect(tile(page).getByTestId("files-empty")).toBeVisible();
  const input = tile(page).getByTestId("files-input");
  await input.click();
  await input.pressSequentially("long");
  const options = tile(page).getByTestId("files-option");
  await expect(options.first()).toHaveAttribute("data-path", "long.txt");
  await expect(options.nth(1)).toHaveAttribute("data-path", "src/deep/longer-name.ts");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.screenshot({ path: join(SCREENS, "files-suggestions.png") });
  await input.press("ArrowUp");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");

  // Fuzzy: letters in order.
  await input.fill("sdln");
  await expect(options.first()).toHaveAttribute("data-path", "src/deep/longer-name.ts");
  await input.press("Enter");
  await expect(filesPane(page)).toHaveAttribute("data-status", "live");
  await expect.poll(() => paneFlatText(filesPane(page))).toContain("export const x = 1;");
  expect(testTmuxHasSession(`agentmob-${sessionId}-files`)).toBe(true);
  await expect(input).toHaveValue("");
});

test("vim edits the file; its swap file stays out of the worktree", async () => {
  const { page } = ctx;
  await page.keyboard.type("ggOconst fromVim = true;");
  await page.keyboard.press("Escape");
  await page.keyboard.type(":w");
  await page.keyboard.press("Enter");
  await expect.poll(() => paneFlatText(filesPane(page))).toContain("written");
  // vim's :w may rename the old file away and write a new one: absent for a moment.
  await expect.poll(() => readOr("", join(worktree, "src/deep/longer-name.ts"))).toBe("const fromVim = true;\nexport const x = 1;\n");
  // The swap file is in AgentMob's own folder, none anywhere in the worktree.
  expect(readdirSync(join(userData, "vim-swap")).some((f) => f.endsWith("longer-name.ts.swp"))).toBe(true);
  expect(readdirSync(worktree, { recursive: true }).map(String).filter((f) => f.endsWith(".swp"))).toEqual([]);
  // No .longer-name.ts.swp listed by git (Diff tab and the agent's `git add -A` never see it).
  await tile(page).getByTestId("tab-diff").click();
  await expect(tile(page).locator('[data-testid=diff-file][data-path="src/deep/longer-name.ts"]')).toBeVisible();
  await expect(tile(page).locator('[data-testid=diff-file][data-path$=".swp"]')).toHaveCount(0);
  await tile(page).getByTestId("tab-files").click();
  await page.screenshot({ path: join(SCREENS, "files-vim.png") });
});

test("picking another file while vim has unsaved changes asks first", async () => {
  const { page } = ctx;
  await filesPane(page).locator(".xterm").click();
  await page.keyboard.type("Ounsaved");
  const input = tile(page).getByTestId("files-input");
  await input.click();
  await input.pressSequentially("readme");
  await input.press("Enter");
  await expect.poll(() => paneFlatText(filesPane(page))).toContain("Save changes to");
  await page.keyboard.type("n"); // focus went back to vim: discard
  await expect.poll(() => paneFlatText(filesPane(page))).toContain("# demo");
  expect(readFileSync(join(worktree, "src/deep/longer-name.ts"), "utf8")).not.toContain("unsaved");
});

test("ignored files and paths outside the worktree can't be opened", async () => {
  const { page } = ctx;
  await runInPane(page, shell(page), "echo secret.env > .gitignore && echo TOKEN=1 > secret.env && echo ignored", "ignored");
  const input = tile(page).getByTestId("files-input");
  await input.click();
  await input.fill("secret");
  await expect(tile(page).getByText("No file matches.")).toBeVisible();
  await input.press("Escape");

  // A link git lists, pointing outside the worktree: suggested, but refused on open.
  await runInPane(page, shell(page), `echo OUTSIDE > ${join(repoRoot, "outside.txt")} && ln -s ${join(repoRoot, "outside.txt")} leak.txt && echo linked`, "linked");
  await input.click();
  await input.fill("leak");
  await expect(tile(page).getByTestId("files-option").first()).toHaveAttribute("data-path", "leak.txt");
  await input.press("Enter");
  await expect(tile(page).getByTestId("files-error")).toContainText("points outside this worktree");
  await expect.poll(() => paneFlatText(filesPane(page))).toContain("# demo"); // vim still on README.md
  for (const path of ["secret.env", "../demo/README.md", "/etc/hosts", ".git/config"]) {
    const res = await page.evaluate(({ id, p }) => window.agentmob.files.open(id, p), { id: sessionId, p: path });
    expect(res.ok, path).toBe(false);
  }
});

test("vim survives a reload; :q brings the search box back", async () => {
  const { page } = ctx;
  await page.reload();
  await tile(page).getByTestId("tab-files").click();
  await expect(filesPane(page)).toHaveAttribute("data-status", "live");
  await expect.poll(() => paneFlatText(filesPane(page))).toContain("# demo");
  await filesPane(page).locator(".xterm").click();
  await page.keyboard.type(":q");
  await page.keyboard.press("Enter");
  await expect(tile(page).getByTestId("files-empty")).toBeVisible();
  await expect(tile(page).getByTestId("files-input")).toBeFocused();
  expect(testTmuxHasSession(`agentmob-${sessionId}-files`)).toBe(false);
});
