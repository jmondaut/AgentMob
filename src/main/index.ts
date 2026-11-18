import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, type WebContents } from "electron";
import { isAppUrl } from "./core/navigation";
import { APP_VERSION_ARG } from "@shared/types";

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

function createMainWindow(): BrowserWindow {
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
  // Keep "AgentMob" even if the page changes its <title>.
  win.on("page-title-updated", (event) => event.preventDefault());

  void win.loadURL(rendererEntryUrl);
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

void app.whenReady().then(() => {
  createMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
