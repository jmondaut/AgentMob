import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, type WebContents } from "electron";
import { isAppUrl } from "./core/navigation";
import { isPreviewNavigationAllowed, isPreviewSubframeAllowed } from "./core/url";
import { PreviewManager } from "./previewManager";
import { parsePresetOverrides } from "./core/presets";
import { homedir } from "node:os";
import { APP_VERSION_ARG, type Result } from "@shared/types";
import { devAppIcon } from "./appIcon";
import { DiffService } from "./diffService";
import { HistoryService } from "./historyService";
import { Accounts } from "./accounts";
import { defaultClaudeSettingsPath, HookInstaller } from "./hookInstaller";
import { IPC } from "@shared/ipc";
import { registerIpc } from "./ipc";
import { Removal } from "./removal";
import { Sessions } from "./sessions";
import { StatusServer } from "./statusServer";
import { StatusTracker } from "./statusTracker";
import { Store } from "./store";
import { Terminals } from "./terminals";
import { Extras } from "./extras";
import { FileBrowser } from "./files";
import { TmuxHost } from "./tmuxHost";
import { adoptLoginShellPath } from "./loginPath";

// Dev/test-only overrides. A packaged app ignores them, so an env var can never
// point the window (and its preload API) at another origin or profile.
const devOverrides = !app.isPackaged;

// Tests (and anyone who wants a scratch profile) point userData at a temp dir.
const userDataOverride = devOverrides ? process.env.AGENTMOB_USER_DATA : undefined;
if (userDataOverride) app.setPath("userData", userDataOverride);

// One AgentMob per profile: two would both write state.json and drive the same tmux
// server. A second launch focuses the first window instead.
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) {
  console.error("AgentMob is already running with this profile; focusing it.");
  app.quit();
}
app.on("second-instance", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

const devServerUrl = devOverrides ? process.env.ELECTRON_RENDERER_URL : undefined;
const rendererEntryUrl = devServerUrl
  ? devServerUrl
  : pathToFileURL(join(__dirname, "../renderer/index.html")).href;

// Pane command override for e2e (a plain bash instead of the user's shell + rc files).
const paneCommand = devOverrides && process.env.AGENTMOB_SHELL
  ? process.env.AGENTMOB_SHELL.split(/\s+/).filter(Boolean)
  : undefined;

// Preset command overrides for e2e, so tests never start a real agent CLI.
const presetOverrides = devOverrides ? parsePresetOverrides(process.env.AGENTMOB_PRESET_COMMANDS) : {};
// Under e2e (its own tmux socket) a real agent CLI is never started (CLAUDE.md › How we work).
const testMode = devOverrides && !!process.env.AGENTMOB_TMUX_SOCKET;
// Where Claude account folders may live: the home folder (a temp one in e2e).
const homeDir = (devOverrides && process.env.AGENTMOB_HOME_DIR) || homedir();

// How often worktrees are re-listed (SPEC §5: periodically and on focus).
const refreshMs = (() => {
  const v = devOverrides ? Number(process.env.AGENTMOB_REFRESH_MS) : Number.NaN;
  return Number.isInteger(v) && v >= 100 ? v : 3000;
})();

const devNumber = (name: string, fallback: number, min: number): number => {
  const v = devOverrides ? Number(process.env[name]) : Number.NaN;
  return Number.isInteger(v) && v >= min ? v : fallback;
};
// Heuristic status timing (SPEC §4): poll the agent panes, "quiet" after N ms.
const statusPollMs = devNumber("AGENTMOB_STATUS_POLL_MS", 1000, 100);
const quietMs = devNumber("AGENTMOB_QUIET_MS", 2000, 200);
// Claude Code settings file the hook installer edits (tests point it at a temp file).
const claudeSettingsPath =
  devOverrides && process.env.AGENTMOB_CLAUDE_SETTINGS?.startsWith("/")
    ? process.env.AGENTMOB_CLAUDE_SETTINGS
    : defaultClaudeSettingsPath();

// e2e: record "open in Chrome" instead of launching a browser.
const externalOpenLog =
  devOverrides && process.env.AGENTMOB_EXTERNAL_OPEN_LOG?.startsWith("/") ? process.env.AGENTMOB_EXTERNAL_OPEN_LOG : undefined;

let mainWindow: BrowserWindow | null = null;
let previews: PreviewManager | null = null;

function createMainWindow(terminals: Terminals, sessions: Sessions, diff: DiffService): BrowserWindow {
  const win = new BrowserWindow({
    title: "AgentMob",
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    show: false,
    backgroundColor: "#16181d",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      additionalArguments: [`${APP_VERSION_ARG}${app.getVersion()}`],
    },
  });

  win.once("ready-to-show", () => win.show());
  win.on("focus", () => void sessions.sync());
  // Keep "AgentMob" even if the page changes its <title>.
  win.on("page-title-updated", (event) => event.preventDefault());

  // Closing the window detaches its terminal clients; tmux sessions keep running.
  const contents = win.webContents;
  win.on("closed", () => {
    terminals.closeAll(contents);
    diff.unwatchAll(contents.id);
    previews?.closeAll();
    if (mainWindow === win) mainWindow = null;
  });

  void win.loadURL(rendererEntryUrl);
  mainWindow = win;
  return win;
}

// Defence in depth for every webContents the app ever creates: no pop-ups, no
// <webview>. The app's own renderer stays on its own URL; preview views (looked up
// at event time in PreviewManager's registry) may go to web URLs only.
function keepOnAppUrl(contents: WebContents): void {
  const guard = (event: { preventDefault: () => void }, url: string) => {
    const allowed = previews?.isPreview(contents) ? isPreviewNavigationAllowed(url) : isAppUrl(url, rendererEntryUrl);
    if (!allowed) event.preventDefault();
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  // Subframes: the app has none (CSP frame-src 'none'); previews may embed web,
  // srcdoc, blob and data frames — never file:, chrome:, devtools:.
  contents.on("will-frame-navigate", (event) => {
    if (event.isMainFrame) return; // covered by will-navigate
    const ok = previews?.isPreview(contents) ? isPreviewSubframeAllowed(event.url) : isAppUrl(event.url, rendererEntryUrl);
    if (!ok) event.preventDefault();
  });
}

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  keepOnAppUrl(contents);
});

void app.whenReady().then(async () => {
  if (!primaryInstance) return;
  // Opened from Finder: launchd's PATH lacks Homebrew, nvm… (from a terminal it's fine).
  if (app.isPackaged) await adoptLoginShellPath();
  // The licence notice the AGPL asks interactive programs to show (AgentMob → About).
  app.setAboutPanelOptions({
    applicationName: "AgentMob",
    applicationVersion: app.getVersion(),
    copyright: "Free software under the GNU AGPL v3.0 only, with ABSOLUTELY NO WARRANTY.",
    credits: "Includes xterm.js, Monaco Editor, node-pty, React and Electron (MIT licence). " +
      "Licence texts: LICENSE and THIRD_PARTY_NOTICES.txt in the app's Resources folder. " +
      "Source code: https://github.com/jmondaut/AgentMob",
  });
  // Dock icon while running from source (a packaged .app uses build/icon.icns).
  const devIcon = devAppIcon();
  if (devIcon && process.platform === "darwin") app.dock?.setIcon(devIcon);
  const userData = app.getPath("userData");
  const tmux = new TmuxHost(userData, devOverrides ? process.env.AGENTMOB_TMUX_SOCKET : undefined);
  await tmux.reloadConfigIfRunning();
  const defaultHooks = new HookInstaller(userData, claudeSettingsPath);
  defaultHooks.writeScript();
  let tracker: StatusTracker | null = null;
  const statusServer = new StatusServer(userData, (id, state) => tracker?.hookUpdate(id, state) ?? false);
  await statusServer.start();
  const panes = { paneCommand, statusUrl: () => statusServer.url };
  const sessions = new Sessions({ store: new Store(userData, homeDir), tmux, panes, presetOverrides, testMode, home: homeDir });
  const terminals = new Terminals(tmux, panes);
  const extras = new Extras(tmux, panes);
  const files = new FileBrowser(tmux, panes, join(userData, "vim-swap"));
  tracker = new StatusTracker(tmux, () => sessions.state().sessions, { pollMs: statusPollMs, quietMs }, () => sessions.state().agents);
  const diff = new DiffService(sessions, (id, summary) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.diffChanged, id, summary);
  });
  previews = new PreviewManager(
    () => mainWindow,
    (id, state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.previewState, id, state);
    },
    externalOpenLog,
  );
  const removal = new Removal(sessions, tmux, extras, previews, userData);
  // A Claude agent with an account folder gets that folder's settings.json (SPEC §2).
  const hooksFor = (agentId?: string): Result<HookInstaller> => {
    if (agentId === undefined) return { ok: true, value: defaultHooks };
    const agent = sessions.agent(agentId);
    if (!agent || agent.kind !== "claude") return { ok: false, error: "not a Claude Code agent" };
    return { ok: true, value: agent.claudeConfigDir ? new HookInstaller(userData, join(agent.claudeConfigDir, "settings.json")) : defaultHooks };
  };
  const accounts = new Accounts({ agent: (id) => sessions.agent(id), home: homeDir, testMode });
  registerIpc({ getWindow: () => mainWindow, rendererEntryUrl, sessions, terminals, extras, files, status: tracker, accounts, hooksFor, home: homeDir, diff, history: new HistoryService(), preview: previews, removal });
  tracker.start();
  void sessions.sync();
  const timer = setInterval(() => void sessions.sync(), refreshMs);

  createMainWindow(terminals, sessions, diff);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(terminals, sessions, diff);
  });
  app.on("before-quit", () => {
    clearInterval(timer);
    tracker?.stop();
    diff.unwatchAll();
    statusServer.close();
    terminals.closeAll();
    accounts.cancelAll();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
