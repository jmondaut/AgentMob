// Iteration 17: configurable agents and Claude Code accounts (CLAUDE_CONFIG_DIR).
import { mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { FAKE_AGENT, killTestTmux, launchApp, makeTempRepo, paneFlatText, runInPane, SCREENS, stubFolderPicker, tempDir, type Launched } from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repoRoot: string;
let userData: string;
let home: string;

test.beforeAll(async () => {
  killTestTmux();
  let repo: string;
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-round9-");
  home = join(userData, "home");
  ctx = await launchApp({
    userData,
    env: {
      AGENTMOB_STATUS_POLL_MS: "200",
      // The account's command shows which folder it got (sh -c: expanded in the agent's own env).
      AGENTMOB_PRESET_COMMANDS: JSON.stringify({ "claude-work": "sh -c 'echo account-dir=$CLAUDE_CONFIG_DIR'" }),
    },
  });
  await stubFolderPicker(ctx.app, repo);
  await ctx.page.getByTestId("add-repo").click();
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  for (const d of [userData, repoRoot]) rmSync(d, { recursive: true, force: true });
});

const dialog = (page: Page): Locator => page.getByTestId("agents-dialog");
const agentRow = (page: Page, id: string): Locator => dialog(page).locator(`[data-testid=agent-row][data-agent-id="${id}"]`);
const tileFor = (page: Page, branch: string): Locator => page.locator(`[data-testid=tile][data-branch="${branch}"]`);
const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);

async function answerMessageBox(app: ElectronApplication, response: number) {
  await app.evaluate(({ dialog: d }, r) => {
    Object.assign(d, { showMessageBox: async () => ({ response: r, checkboxChecked: false }) });
  }, response);
}

/** Records the next message box's detail, answers Cancel. */
async function recordMessageBox(app: ElectronApplication) {
  await app.evaluate(({ dialog: d }) => {
    Object.assign(d, {
      showMessageBox: async (_w: unknown, opts: { detail?: string }) => {
        (globalThis as unknown as { lastDetail: string }).lastDetail = opts.detail ?? "";
        return { response: 1, checkboxChecked: false };
      },
    });
  });
}
/** Answers the next message boxes with `response` and records the last one's title and detail. */
async function answerAndRecordMessageBox(app: ElectronApplication, response: number) {
  await app.evaluate(({ dialog: d }, r) => {
    Object.assign(d, {
      showMessageBox: async (_w: unknown, opts: { message?: string; detail?: string }) => {
        (globalThis as unknown as { lastMessage: string }).lastMessage = `${opts.message ?? ""}\n${opts.detail ?? ""}`;
        return { response: r, checkboxChecked: false };
      },
    });
  }, response);
}
const lastMessage = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { lastMessage?: string }).lastMessage ?? "");
const lastDetail = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { lastDetail?: string }).lastDetail ?? "");

async function create(page: Page, branch: string, agentId: string) {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption(agentId);
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
}

test("the Agents dialog lists the built-ins (editable, not removable) and adds an agent and a Claude account", async () => {
  const { page } = ctx;
  await page.getByTestId("open-agents").click();
  await expect(dialog(page).getByTestId("agent-row")).toHaveCount(3);
  for (const id of ["claude", "copilot", "codex"]) await expect(agentRow(page, id).getByTestId("agent-remove")).toHaveCount(0);

  await dialog(page).getByTestId("add-agent").click();
  const added = dialog(page).getByTestId("agent-row").last();
  await added.getByTestId("agent-name").fill("Aider");
  await added.getByTestId("agent-command").fill("aider --model sonnet");

  await dialog(page).getByTestId("add-claude-account").click();
  const account = dialog(page).getByTestId("agent-row").last();
  await expect(account).toHaveAttribute("data-kind", "claude");
  await expect(account.getByTestId("agent-name")).toHaveValue("Claude (work)");
  await expect(account.getByTestId("agent-folder")).toHaveValue("~/.claude-work");
  await page.screenshot({ path: join(SCREENS, "agents-dialog.png") });
  await dialog(page).getByTestId("agents-save").click();
  await expect(dialog(page)).toBeHidden();
});

test("bad input is refused with the reason, nothing saved", async () => {
  const { page } = ctx;
  await page.getByTestId("open-agents").click();
  await agentRow(page, "claude-work").getByTestId("agent-folder").fill("/tmp/elsewhere");
  await dialog(page).getByTestId("agents-save").click();
  await expect(dialog(page).getByTestId("agents-error")).toContainText("must be inside");
  await agentRow(page, "claude-work").getByTestId("agent-folder").fill(`${home}/.claude-work`);
  await agentRow(page, "aider").getByTestId("agent-name").fill("copilot");
  await dialog(page).getByTestId("agents-save").click();
  await expect(dialog(page).getByTestId("agents-error")).toContainText('two agents are called "copilot"');
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
});

test("the account's status hook is installed in its own folder, after consent", async () => {
  const { app, page } = ctx;
  await page.getByTestId("open-agents").click();
  // Saved: the folder shows resolved, and the hook can be set up.
  await expect(agentRow(page, "claude-work").getByTestId("agent-folder")).toHaveValue(`${home}/.claude-work`);
  const hook = agentRow(page, "claude-work").getByTestId("agent-hook");
  await expect(hook).toHaveAttribute("data-installed", "false");
  await answerMessageBox(app, 0);
  await hook.click();
  await expect(hook).toHaveAttribute("data-installed", "true");
  const settings = join(home, ".claude-work", "settings.json");
  expect(readFileSync(settings, "utf8")).toContain("agentmob-status-hook.sh");
  expect(statSync(join(home, ".claude-work")).mode & 0o777).toBe(0o700);
  // The default account's hook is a different file: untouched.
  await expect(agentRow(page, "claude").getByTestId("agent-hook")).toHaveAttribute("data-installed", "false");
  await page.screenshot({ path: join(SCREENS, "agents-hook.png") });
  await page.keyboard.press("Escape");
});

test("an account signs in from the dialog, saved in its own folder, and signs out again", async () => {
  const { app, page } = ctx;
  await page.getByTestId("open-agents").click();
  const row = agentRow(page, "claude-work");
  const signin = row.getByTestId("agent-signin");
  await expect(signin).toHaveAttribute("data-state", "signed-out");
  // Declining the confirmation signs nothing in.
  await answerMessageBox(app, 1);
  await row.getByTestId("agent-login").click();
  await expect(signin).toHaveAttribute("data-state", "signed-out");
  expect(() => statSync(join(home, ".claude-work", ".credentials.json"))).toThrow();
  // Confirming does. The dialog names the account and the folder.
  await answerAndRecordMessageBox(app, 0);
  await row.getByTestId("agent-login").click();
  await expect(signin).toHaveAttribute("data-state", "signed-in");
  expect(await lastMessage(app)).toMatch(/Sign in to .*Claude \(work\).*claude auth login.*\.claude-work/s);
  await expect(signin).toContainText("test@example.com");
  expect(statSync(join(home, ".claude-work", ".credentials.json")).isFile()).toBe(true);
  // Another account stays signed out.
  await expect(agentRow(page, "claude").getByTestId("agent-signin")).toHaveAttribute("data-state", "signed-out");
  await page.screenshot({ path: join(SCREENS, "agents-signin.png") });
  await answerMessageBox(app, 0);
  await row.getByTestId("agent-signout").click();
  await expect(signin).toHaveAttribute("data-state", "signed-out");
  await page.keyboard.press("Escape");
});

test("a session with the account starts Claude with CLAUDE_CONFIG_DIR, and its hook drives the status", async () => {
  const { page } = ctx;
  await create(page, "feat/work", "claude-work");
  const tile = tileFor(page, "feat/work");
  const agent = tile.getByTestId("pane-agent");
  await expect.poll(() => paneFlatText(agent), { timeout: 10_000 }).toContain(`account-dir=${home}/.claude-work`);
  await expect(tile.getByTestId("tile-title")).toContainText("Claude (work)");
  await expect(row(page, "feat/work")).toContainText("Claude (work)");
  await expect(tile.getByTestId("preset-claude-work")).toBeVisible();

  // The account's own settings.json hook reports for this (Claude-kind) session.
  await runInPane(page, agent, `${FAKE_AGENT} hook Notification ${join(home, ".claude-work", "settings.json")}`, "fired Notification");
  await expect(row(page, "feat/work")).toHaveAttribute("data-status", "waiting", { timeout: 10_000 });
});

test("a custom agent starts too — but under test its real command never runs", async () => {
  const { page } = ctx;
  await create(page, "feat/aider", "aider");
  const agent = tileFor(page, "feat/aider").getByTestId("pane-agent");
  await expect.poll(() => paneFlatText(agent), { timeout: 10_000 }).toContain("agentmob-test: the real aider agent is never started in tests");
  expect(await paneFlatText(agent)).not.toContain("aider --model");
});

test("removing an agent keeps its sessions (labelled as removed)", async () => {
  const { page } = ctx;
  await page.getByTestId("open-agents").click();
  await agentRow(page, "aider").getByTestId("agent-remove").click();
  await dialog(page).getByTestId("agents-save").click();
  await expect(dialog(page)).toBeHidden();
  await expect(row(page, "feat/aider")).toContainText("aider (removed)");
  await expect(tileFor(page, "feat/aider").getByTestId("preset-aider")).toHaveCount(0);
});

test("hook install warns about a folder that isn't Claude Code's, and refuses one that leads outside home", async () => {
  const { app, page } = ctx;
  mkdirSync(join(home, ".claude-odd"), { recursive: true });
  writeFileSync(join(home, ".claude-odd", "notes.txt"), "not a claude folder\n");
  const outside = tempDir("agentmob-outside-");
  symlinkSync(outside, join(home, ".claude-link"));
  try {
    await page.getByTestId("open-agents").click();
    for (const folder of ["~/.claude-odd", "~/.claude-link"]) {
      await dialog(page).getByTestId("add-claude-account").click();
      await dialog(page).getByTestId("agent-row").last().getByTestId("agent-folder").fill(folder);
    }
    await dialog(page).getByTestId("agents-save").click();
    await expect(dialog(page)).toBeHidden();
    await page.getByTestId("open-agents").click();
    const rows = dialog(page).getByTestId("agent-row");

    await recordMessageBox(app);
    await rows.nth(-2).getByTestId("agent-hook").click();
    await expect.poll(() => lastDetail(app)).toContain("doesn't look like a Claude Code folder");
    await expect(rows.nth(-2).getByTestId("agent-hook")).toHaveAttribute("data-installed", "false"); // cancelled

    await rows.nth(-1).getByTestId("agent-hook").click();
    await expect(rows.nth(-1)).toContainText("outside your home folder");
    expect(() => statSync(join(outside, "settings.json"))).toThrow();
    await page.keyboard.press("Escape");
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test("a repo folds and unfolds in the sidebar, and stays folded after a reload", async () => {
  const { page } = ctx;
  const repo = page.locator("[data-testid=repo][data-repo=demo]");
  const rows = repo.locator("[data-testid=session-row]");
  await expect(repo).toHaveAttribute("data-collapsed", "false");
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  await repo.getByTestId("repo-toggle").click();
  await expect(repo).toHaveAttribute("data-collapsed", "true");
  await expect(rows).toHaveCount(0);
  await expect(repo.getByTestId("repo-summary")).toContainText(String(count));
  await expect(repo.getByTestId("new-session")).toBeVisible(); // + Session stays reachable
  await page.screenshot({ path: join(SCREENS, "sidebar-collapsed.png") });
  await page.reload();
  await expect(repo).toHaveAttribute("data-collapsed", "true");
  await repo.getByTestId("repo-toggle").click();
  await expect(rows).toHaveCount(count);
});
