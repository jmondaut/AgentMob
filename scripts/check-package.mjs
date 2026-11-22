#!/usr/bin/env node
// Checks the app `npm run package` built, the way a user opens it from Finder.
//
// 1. The bundle: fuses, licence files, node-pty unpacked and executable, signature
//    (plus Gatekeeper and the notarisation ticket when it's Developer ID signed).
// 2. A real launch, isolated: a packaged app ignores AgentMob's dev overrides, so the
//    isolation comes from the OS instead — a temp HOME (→ ~/.claude), a temp profile
//    (--user-data-dir), a temp TMUX_TMPDIR (→ its own tmux server, never yours) and
//    launchd's minimal PATH. Driven over the DevTools protocol (the inspector fuse is
//    off, so Playwright's Electron launcher can't attach): open a session, run a
//    command in its shell, check the PATH read from the login shell reached tmux.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("..", import.meta.url));
const appPath = join(root, "release", process.arch === "arm64" ? "mac-arm64" : "mac", "AgentMob.app");
const resources = join(appPath, "Contents", "Resources");
const results = [];
const check = (name, ok, note = "") => {
  results.push({ name, ok, note });
  console.log(`${ok ? "✓" : "✗"} ${name}${note ? ` — ${note}` : ""}`);
};
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
const shOk = (cmd, args, opts = {}) => {
  try {
    return { ok: true, out: sh(cmd, args, opts) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() };
  }
};

if (!existsSync(appPath)) {
  console.error(`check-package: ${appPath} not found — run \`npm run package\` first.`);
  process.exit(1);
}

// ── 1. The bundle ────────────────────────────────────────────────────────────
const fuses = sh(join(root, "node_modules", ".bin", "electron-fuses"), ["read", "--app", appPath]);
for (const [fuse, want] of [
  ["RunAsNode", "Disabled"],
  ["EnableNodeOptionsEnvironmentVariable", "Disabled"],
  ["EnableNodeCliInspectArguments", "Disabled"],
  ["EnableEmbeddedAsarIntegrityValidation", "Enabled"],
  ["OnlyLoadAppFromAsar", "Enabled"],
]) check(`fuse ${fuse} ${want.toLowerCase()}`, fuses.includes(`${fuse} is ${want}`));

check("LICENSE in Resources", readFileSync(join(resources, "LICENSE"), "utf8").includes("GNU AFFERO GENERAL PUBLIC LICENSE"));
const notices = readFileSync(join(resources, "THIRD_PARTY_NOTICES.txt"), "utf8");
check("third-party notices", ["@xterm/xterm@", "monaco-editor@", "node-pty@", "react@", "dompurify@"].every((p) => notices.includes(p)));
check("Electron and Chromium licences", existsSync(join(resources, "LICENSE.electron.txt")) && existsSync(join(resources, "LICENSES.chromium.html")));

const ptyDir = join(resources, "app.asar.unpacked", "node_modules", "node-pty", "prebuilds", `darwin-${process.arch}`);
let helperOk = true;
try {
  accessSync(join(ptyDir, "spawn-helper"), constants.X_OK);
  accessSync(join(ptyDir, "pty.node"), constants.R_OK);
} catch {
  helperOk = false;
}
check("node-pty unpacked, spawn-helper executable", helperOk);

const verify = shOk("codesign", ["--verify", "--deep", "--strict", appPath]);
check("signature valid (codesign --verify --deep --strict)", verify.ok, verify.ok ? "" : verify.out);
const sigInfo = spawnSync("codesign", ["-dv", "--verbose=2", appPath], { encoding: "utf8" }).stderr ?? "";
const developerId = /Authority=Developer ID Application:/.test(sigInfo);
if (developerId) {
  check("hardened runtime", /flags=0x10000\(runtime\)/.test(sigInfo));
  const gk = shOk("spctl", ["--assess", "--type", "execute", "--verbose=2", appPath]);
  check("Gatekeeper accepts it (spctl)", gk.ok, gk.out.split("\n").slice(-1)[0]);
  const staple = shOk("xcrun", ["stapler", "validate", appPath]);
  check("notarisation ticket stapled", staple.ok, staple.ok ? "" : "not notarised (set APPLE_KEYCHAIN_PROFILE)");
} else {
  check("ad-hoc signed (unsigned build)", /Signature=adhoc/.test(sigInfo), "fine on this Mac; other Macs will warn");
}

// ── 2. An isolated launch ────────────────────────────────────────────────────
// Leftovers of a run that was killed: its app and tmux server are gone with it.
for (const old of readdirSync(tmpdir()).filter((d) => d.startsWith("agentmob-pkg-"))) {
  const sock = join(tmpdir(), old, "tmux", `tmux-${process.getuid()}`, "agentmob");
  if (existsSync(sock)) shOk(tmuxBin(), ["-S", sock, "kill-server"]);
  rmSync(join(tmpdir(), old), { recursive: true, force: true });
}
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "agentmob-pkg-")));
const home = join(tmp, "home");
const profile = join(tmp, "profile");
const tmuxDir = join(tmp, "tmux");
const repo = join(tmp, "demo");
for (const d of [home, profile, tmuxDir, repo]) mkdirSync(d, { recursive: true });
// The login shell adds a folder only it knows about: proof that the app adopted its PATH.
mkdirSync(join(home, "probe-bin"));
writeFileSync(join(home, ".zprofile"), 'export PATH="$HOME/probe-bin:$PATH"\n');
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
sh("git", ["init", "-q", "-b", "main", repo]);
writeFileSync(join(repo, "README.md"), "# demo\n");
sh("git", ["add", "."], { cwd: repo });
sh("git", ["commit", "-q", "-m", "init"], { cwd: repo, env: gitEnv });
writeFileSync(join(profile, "state.json"), JSON.stringify({ version: 1, repos: [{ path: repo, name: "demo" }], sessions: [] }));

const appEnv = {
  HOME: home,
  USER: process.env.USER ?? "user",
  LOGNAME: process.env.LOGNAME ?? process.env.USER ?? "user",
  SHELL: "/bin/zsh",
  TMPDIR: tmp,
  TMUX_TMPDIR: tmuxDir,
  PATH: "/usr/bin:/bin:/usr/sbin:/sbin", // what launchd gives an app opened from Finder
};
// Only ever talk to the app's tmux server inside tmuxDir, by its socket's full path.
const testSocket = join(tmuxDir, `tmux-${process.getuid()}`, "agentmob");
const testTmux = (...args) => {
  if (!testSocket.startsWith(`${tmp}/`) || !existsSync(testSocket)) return { ok: false, out: "no test tmux server" };
  return shOk(tmuxBin(), ["-S", testSocket, ...args].map(String));
};
function tmuxBin() {
  for (const d of ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) if (existsSync(join(d, "tmux"))) return join(d, "tmux");
  return "tmux";
}

const exe = join(appPath, "Contents", "MacOS", "AgentMob");
const child = spawn(exe, [`--user-data-dir=${profile}`, "--remote-debugging-port=0"], { env: appEnv, stdio: ["ignore", "pipe", "pipe"] });
let appLog = "";
child.stdout.on("data", (d) => (appLog += d));
child.stderr.on("data", (d) => (appLog += d));

let browser;
let failed = false;
try {
  const port = await waitFor(() => {
    const f = join(profile, "DevToolsActivePort");
    return existsSync(f) ? Number(readFileSync(f, "utf8").split("\n")[0]) || null : null;
  }, 20_000, "the app to open its DevTools port");
  // tmux.conf is written to the app's profile at start: it must be the temp one.
  check("profile is the temp one (--user-data-dir honoured)", await waitFor(() => existsSync(join(profile, "tmux.conf")) || null, 10_000, "tmux.conf").catch(() => false));
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = await waitFor(() => browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().endsWith("/index.html")) ?? null, 15_000, "the app window");
  await page.getByTestId("sidebar").waitFor({ timeout: 15_000 });
  const row = page.locator('[data-testid=session-row][data-branch="main"]');
  await row.waitFor({ timeout: 15_000 });
  check("the seeded repository shows its session", true);

  await row.getByTestId("eye-toggle").click();
  const shell = page.locator('[data-testid=tile][data-branch="main"] [data-testid=pane-shell]');
  await page.locator('[data-testid=tile][data-branch="main"] [data-testid=pane-shell][data-status=live]').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1500); // let zsh draw its prompt
  await shell.locator(".xterm").click();
  await page.keyboard.type("echo pkg-$((40+2)) && git --version\n");
  const text = await waitFor(async () => {
    const t = (await shell.locator(".xterm-rows").textContent()) ?? "";
    return /pkg-42/.test(t) && /git version/.test(t) ? t : null;
  }, 15_000, "the shell's output");
  check("a shell runs inside the packaged app (tmux + node-pty)", /pkg-42/.test(text));
  mkdirSync(join(root, ".artifacts", "screens"), { recursive: true });
  await page.screenshot({ path: join(root, ".artifacts", "screens", "package-smoke.png") });

  const serverPath = testTmux("show-environment", "-g", "PATH");
  check("PATH read from the login shell reached tmux", serverPath.ok && serverPath.out.includes(join(home, "probe-bin")), serverPath.out.trim().slice(0, 120));
  check("the app's own tmux server is in the temp dir", existsSync(testSocket));
} catch (e) {
  failed = true;
  check("isolated launch", false, String(e?.message ?? e).split("\n")[0]);
  console.log(appLog.split("\n").slice(-20).join("\n"));
} finally {
  await browser?.close().catch(() => undefined);
  child.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 1500));
  if (child.exitCode === null) child.kill("SIGKILL");
  testTmux("kill-server");
  rmSync(tmp, { recursive: true, force: true });
}

const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} checks passed${failed ? " (launch failed)" : ""}.`);
process.exit(bad.length ? 1 : 0);

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
