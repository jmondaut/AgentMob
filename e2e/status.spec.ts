import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  FAKE_AGENT,
  killTestTmux,
  launchApp,
  makeTempRepo,
  paneFlatText,
  runInPane,
  SCREENS,
  stubFolderPicker,
  stubMessageBox,
  tempDir,
  type Launched,
} from "./helpers";

test.describe.configure({ mode: "serial" });

let ctx: Launched;
let repo: string;
let repoRoot: string;
let userData: string;
let settings: string;

const USER_HOOK = { matcher: "", hooks: [{ type: "command", command: "say done" }] };

test.beforeAll(async () => {
  killTestTmux();
  ({ root: repoRoot, repo } = makeTempRepo("demo"));
  userData = tempDir("agentmob-e2e-status-");
  settings = join(userData, "claude-settings.json");
  // The user already has settings and a hook of their own: both must survive.
  writeFileSync(settings, JSON.stringify({ model: "opus", hooks: { Stop: [USER_HOOK] } }, null, 2));
  ctx = await launchApp({
    userData,
    env: { AGENTMOB_CLAUDE_SETTINGS: settings, AGENTMOB_STATUS_POLL_MS: "200", AGENTMOB_QUIET_MS: "1200", AGENTMOB_REFRESH_MS: "500" },
  });
});

test.afterAll(async () => {
  await ctx?.close().catch(() => undefined);
  killTestTmux();
  rmSync(userData, { recursive: true, force: true });
  rmSync(repoRoot, { recursive: true, force: true });
});

const row = (page: Page, branch: string): Locator => page.locator(`[data-testid=session-row][data-branch="${branch}"]`);
const tileFor = (page: Page, branch: string): Locator =>
  page.locator(`[data-testid=tile][data-branch="${branch}"]`);

async function newSession(page: Page, branch: string, agent: string) {
  await page.getByTestId("new-session").click();
  await page.getByTestId("branch-input").fill(branch);
  await page.getByTestId("agent-select").selectOption(agent);
  await page.getByTestId("create-session").click();
  await expect(page.getByTestId("new-session-dialog")).toBeHidden();
}

async function expectStatus(page: Page, branch: string, status: string) {
  await expect(row(page, branch)).toHaveAttribute("data-status", status, { timeout: 10_000 });
  const tile = tileFor(page, branch);
  if (await tile.count()) await expect(tile.getByTestId("tile-status")).toHaveAttribute("data-status", status);
}

test("the hook installer asks first, then merges into the user's settings", async () => {
  const { app, page } = ctx;
  await stubFolderPicker(app, repo);
  await page.getByTestId("add-repo").click();
  await newSession(page, "feat/claude", "claude");
  await expect(page.getByTestId("hook-banner")).toBeVisible();

  // Declining changes nothing.
  await stubMessageBox(app, 1);
  await page.getByTestId("install-hook").click();
  await expect(page.getByTestId("hook-banner")).toBeVisible();
  expect(JSON.parse(readFileSync(settings, "utf8")).hooks.UserPromptSubmit).toBeUndefined();

  await stubMessageBox(app, 0);
  await page.getByTestId("install-hook").click();
  await expect(page.getByTestId("hook-banner")).toBeHidden();
  const s = JSON.parse(readFileSync(settings, "utf8"));
  expect(s.model).toBe("opus");
  expect(s.hooks.Stop[0]).toEqual(USER_HOOK);
  for (const event of ["UserPromptSubmit", "PreToolUse", "Notification", "Stop"]) {
    expect(JSON.stringify(s.hooks[event])).toContain("agentmob-status-hook.sh");
  }
  expect(readFileSync(`${settings}.agentmob-backup`, "utf8")).toContain('"say done"');
});

test("hook path: Claude hook events drive busy → waiting → idle", async () => {
  const { page } = ctx;
  const agent = tileFor(page, "feat/claude").getByTestId("pane-agent");
  await runInPane(page, agent, `${FAKE_AGENT} hook UserPromptSubmit ${settings}`, "fired UserPromptSubmit");
  await expectStatus(page, "feat/claude", "busy");
  await runInPane(page, agent, `${FAKE_AGENT} hook Notification ${settings}`, "fired Notification");
  await expectStatus(page, "feat/claude", "waiting");
  // Waiting floats to the top of the repo's list.
  await expect(page.getByTestId("session-row").first()).toHaveAttribute("data-branch", "feat/claude");
  await runInPane(page, agent, `${FAKE_AGENT} hook Stop ${settings}`, "fired Stop");
  await expectStatus(page, "feat/claude", "idle");
});

test("heuristic path: a Copilot-like CLI's output drives busy → waiting → idle", async () => {
  const { page } = ctx;
  await newSession(page, "feat/copilot", "copilot");
  const agent = tileFor(page, "feat/copilot").getByTestId("pane-agent");
  await runInPane(page, agent, `${FAKE_AGENT} cycle 3`, "working");
  await expectStatus(page, "feat/copilot", "busy");
  // Move into another tile: a wait you're looking at is already seen (no highlight).
  await tileFor(page, "feat/claude").getByTestId("tile-title").click();
  await expect.poll(() => paneFlatText(agent), { timeout: 10_000 }).toContain("(y/n)");
  await expectStatus(page, "feat/copilot", "waiting");
  await expect(row(page, "feat/copilot")).toHaveClass(/session-waiting/);
  await page.screenshot({ path: join(SCREENS, "status-waiting.png") });

  // Hidden + waiting gets the stronger highlight.
  await row(page, "feat/copilot").getByTestId("eye-toggle").click();
  await expect(row(page, "feat/copilot")).toHaveClass(/session-hidden/);
  await expect(row(page, "feat/copilot")).toHaveClass(/session-waiting/);
  await page.screenshot({ path: join(SCREENS, "status-hidden-waiting.png") });
  await row(page, "feat/copilot").getByTestId("eye-toggle").click();

  await runInPane(page, tileFor(page, "feat/copilot").getByTestId("pane-agent"), "y", "Applied.");
  await expectStatus(page, "feat/copilot", "idle");
});

test("shell sessions report no status; a session with nothing running is stopped", async () => {
  const { page } = ctx;
  // Never opened: nothing runs in it.
  await expect(row(page, "main")).toHaveAttribute("data-status", "stopped");
  await row(page, "main").getByTestId("eye-toggle").click();
  await expect(row(page, "main")).toHaveAttribute("data-status", "unknown");
});

test("the status server only accepts its token, its Host and no browser Origin", async () => {
  const url = readFileSync(join(userData, "status-endpoint"), "utf8");
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1\/[0-9a-f]{48}\/status$/);
  const id = await row(ctx.page, "feat/claude").getAttribute("data-session-id");
  const body = JSON.stringify({ session: id, state: "busy" });
  const post = (u: string, headers: Record<string, string> = {}) =>
    fetch(u, { method: "POST", body, headers: { "content-type": "application/json", ...headers } }).then((r) => r.status);

  expect(await post(url.replace(/[0-9a-f]{48}/, "0".repeat(48)))).toBe(403);
  expect(await post(url, { origin: "https://evil.example" })).toBe(403);
  expect(await post(url.replace("127.0.0.1", "localhost"))).toBe(403); // Host mismatch
  expect(await fetch(url).then((r) => r.status)).toBe(405);
  expect(await post(url)).toBe(204);
  const big = JSON.stringify({ session: id, state: "busy", pad: "é".repeat(3000) }); // > 4 KiB in bytes
  expect(await fetch(url, { method: "POST", body: big }).then((r) => r.status)).toBe(413);
  await expectStatus(ctx.page, "feat/claude", "busy");
  expect(
    await fetch(url, { method: "POST", body: JSON.stringify({ session: "ffffffffff", state: "busy" }) }).then((r) => r.status),
  ).toBe(404);
});
