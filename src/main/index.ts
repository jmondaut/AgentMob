import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, type WebContents } from "electron";
import { isAppUrl } from "./core/navigation";
import { parsePresetOverrides } from "./core/presets";
import { APP_VERSION_ARG } from "@shared/types";
import { registerIpc } from "./ipc";
import { Sessions } from "./sessions";
import { Store } from "./store";
import { Terminals } from "./terminals";
import { TmuxHost } from "./tmuxHost";

// Dev/test-only overrides. A packaged app ignores them, so an env var can never
// point the window (and its preload API) at another origin or profile.
const devOverrides = !app.isPackaged;

// Tests (and anyone who wants a scratch profile) point userData at a temp dir.
const userDataOverride = devOverrides ? process.env.AGENTMOB_USER_DATA : undefined;
if (userDataOverride) app.setPath("userData", userDataOverride);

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

// How often worktrees are re-listed (SPEC §5: periodically and on focus).
const refreshMs = (() => {
  const v = devOverrides ? Number(process.env.AGENTMOB_REFRESH_MS) : Number.NaN;
  return Number.isInteger(v) && v >= 100 ? v : 3000;
})();

let mainWindow: BrowserWindow | null = null;

function createMainWindow(terminals: Terminals, sessions: Sessions): BrowserWindow {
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
    if (mainWindow === win) mainWindow = null;
  });

  void win.loadURL(rendererEntryUrl);
  mainWindow = win;
  return win;
}

// Defence in depth for every webContents the app ever creates: no pop-ups, no
// <webview>, no navigating or redirecting away from the app's own renderer.
// Iteration 5/6: preview views must get their own policy here (branch on a
// registry of preview webContents ids) — never loosen the main window's check.
function keepOnAppUrl(contents: WebContents): void {
  const guard = (event: { preventDefault: () => void }, url: string) => {
    if (!isAppUrl(url, rendererEntryUrl)) event.preventDefault();
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
}

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  keepOnAppUrl(contents);
});

void app.whenReady().then(async () => {
  const userData = app.getPath("userData");
  const tmux = new TmuxHost(userData, devOverrides ? process.env.AGENTMOB_TMUX_SOCKET : undefined);
  await tmux.reloadConfigIfRunning();
  const sessions = new Sessions({ store: new Store(userData), tmux, paneCommand, presetOverrides });
  const terminals = new Terminals(tmux, paneCommand);
  registerIpc({ getWindow: () => mainWindow, rendererEntryUrl, sessions, terminals });
  void sessions.sync();
  const timer = setInterval(() => void sessions.sync(), refreshMs);

  createMainWindow(terminals, sessions);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(terminals, sessions);
  });
  app.on("before-quit", () => {
    clearInterval(timer);
    terminals.closeAll();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
