// Preview pane (SPEC §6): one WebContentsView per visible session, owned by main.
// Each view: sandboxed, no preload, its own partition `persist:agentmob-<id>`, web
// URLs only, permissions denied by default. Views are dropped for hidden sessions.
// Pop-ups (SPEC §6): at most one per session, created through
// setWindowOpenHandler + createWindow so `window.opener` and the partition are kept,
// shown as a second panel under the page; a new one replaces the open one.
import { execFile } from "node:child_process";
import { appendFileSync } from "node:fs";
import {
  session as electronSession,
  shell,
  WebContentsView,
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  type WebContents,
} from "electron";
import type { PreviewBounds, PreviewState, PreviewTarget, Result } from "@shared/types";
import { decidePopup, popupWebPreferences } from "./core/popups";
import { isWebUrl, normalizeUrl, PREVIEW_ALLOWED_PERMISSIONS } from "./core/url";

interface Shown {
  readonly view: WebContentsView;
  shown: boolean;
}

interface Preview extends Shown {
  popup: Shown | null;
}

export function partitionFor(sessionId: string): string {
  return `persist:agentmob-${sessionId}`;
}

export class PreviewManager {
  private readonly previews = new Map<string, Preview>();
  /** webContents ids of preview pages and pop-ups (the global navigation guard asks). */
  private readonly ids = new Set<number>();
  private readonly hardened = new Set<string>();
  private popupSerial = 0;
  private readonly serials = new Map<string, number>();

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly pushState: (sessionId: string, state: PreviewState) => void,
    /** Dev/test only: append external opens to this file instead of opening a browser. */
    private readonly externalOpenLog: string | undefined,
  ) {}

  isPreview(contents: WebContents): boolean {
    return this.ids.has(contents.id);
  }

  async navigate(sessionId: string, input: string): Promise<Result<string>> {
    const url = normalizeUrl(input);
    if (!url) return { ok: false, error: `Not a web address: ${input.slice(0, 200)}` };
    const p = this.ensure(sessionId);
    if (!p) return { ok: false, error: "no window" };
    // loadURL rejects on aborted loads (e.g. a redirect we block); the state push
    // tells the renderer what actually happened.
    p.view.webContents.loadURL(url).catch(() => undefined);
    return { ok: true, value: url };
  }

  show(sessionId: string, bounds: PreviewBounds, target: PreviewTarget): void {
    const s = this.target(sessionId, target);
    const win = this.getWindow();
    if (!s || !win || win.isDestroyed()) return;
    const [w = 0, h = 0] = win.getContentSize();
    const x = clamp(bounds.x, 0, w);
    const y = clamp(bounds.y, 0, h);
    s.view.setBounds({ x, y, width: clamp(bounds.width, 0, w - x), height: clamp(bounds.height, 0, h - y) });
    if (!s.shown) {
      s.view.setVisible(true);
      s.shown = true;
    }
  }

  hide(sessionId: string, target: PreviewTarget): void {
    const s = this.target(sessionId, target);
    if (!s || !s.shown) return;
    s.view.setVisible(false);
    s.shown = false;
  }

  /** Drops the page and its pop-up: hidden sessions keep no live web page (SPEC §6). */
  close(sessionId: string): void {
    const p = this.previews.get(sessionId);
    if (!p) return;
    this.closePopup(sessionId);
    this.previews.delete(sessionId);
    this.detach(p.view);
  }

  /** Like the pop-up calling window.close(): its panel collapses. */
  closePopup(sessionId: string): void {
    const popup = this.previews.get(sessionId)?.popup;
    if (!popup) return;
    // Off screen right away (a replacing pop-up must not overlap it), then close.
    popup.view.setVisible(false);
    const win = this.getWindow();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(popup.view);
    if (!popup.view.webContents.isDestroyed()) popup.view.webContents.close();
  }

  /** Clears a session's cookies, storage and cache (its partition). */
  async clearStorage(sessionId: string): Promise<void> {
    const ses = electronSession.fromPartition(partitionFor(sessionId));
    await ses.clearStorageData();
    await ses.clearCache();
  }

  closeAll(): void {
    for (const id of [...this.previews.keys()]) this.close(id);
  }

  back(sessionId: string): void {
    const nav = this.previews.get(sessionId)?.view.webContents.navigationHistory;
    if (nav?.canGoBack()) nav.goBack();
  }

  forward(sessionId: string): void {
    const nav = this.previews.get(sessionId)?.view.webContents.navigationHistory;
    if (nav?.canGoForward()) nav.goForward();
  }

  reload(sessionId: string): void {
    this.previews.get(sessionId)?.view.webContents.reload();
  }

  devtools(sessionId: string): void {
    const wc = this.previews.get(sessionId)?.view.webContents;
    if (!wc) return;
    if (wc.isDevToolsOpened()) wc.closeDevTools();
    else wc.openDevTools({ mode: "detach" });
  }

  /** http(s) only (CLAUDE.md › openExternal). Prefers Chrome (SPEC §6). */
  async openInBrowser(url: string): Promise<Result<null>> {
    if (!isWebUrl(url)) return { ok: false, error: "only http(s) links open externally" };
    // Use the parsed form: the string we validated is exactly the one we open.
    url = new URL(url).href;
    if (this.externalOpenLog) {
      appendFileSync(this.externalOpenLog, `${url}\n`);
      return { ok: true, value: null };
    }
    await new Promise<void>((resolve) => {
      execFile("/usr/bin/open", ["-a", "Google Chrome", url], (err) => {
        if (err) void shell.openExternal(url);
        resolve();
      });
    });
    return { ok: true, value: null };
  }

  private target(sessionId: string, target: PreviewTarget): Shown | null {
    const p = this.previews.get(sessionId);
    if (!p) return null;
    return target === "page" ? p : p.popup;
  }

  private ensure(sessionId: string): Preview | null {
    const existing = this.previews.get(sessionId);
    if (existing) return existing;
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return null;

    const partition = partitionFor(sessionId);
    this.harden(partition);
    const view = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        safeDialogs: true, // a page can't lock the window with alert() loops
        // no preload: previewed pages get no AgentMob API at all
      },
    });
    this.ids.add(view.webContents.id);
    view.setBackgroundColor("#ffffff");
    view.setVisible(false);
    win.contentView.addChildView(view);
    const p: Preview = { view, shown: false, popup: null };
    this.previews.set(sessionId, p);

    const wc = view.webContents;
    this.noFullscreen(wc);
    wc.setWindowOpenHandler(({ url }) => this.openPopup(sessionId, url, false));
    this.watchState(sessionId, wc);
    return p;
  }

  /** setWindowOpenHandler for a session's page (and, denied, for its pop-up). */
  private openPopup(sessionId: string, url: string, fromPopup: boolean) {
    const decision = decidePopup(url, fromPopup);
    if (decision.action === "deny") return { action: "deny" as const };
    const webPreferences = popupWebPreferences(partitionFor(sessionId));
    return {
      action: "allow" as const,
      overrideBrowserWindowOptions: { show: false, webPreferences },
      // Electron creates the pop-up's WebContents (keeping window.opener and the
      // opener's partition); we host it in a view instead of a BrowserWindow.
      createWindow: (options: BrowserWindowConstructorOptions & { webContents?: WebContents }) =>
        this.createPopup(sessionId, options),
    };
  }

  private createPopup(sessionId: string, options: BrowserWindowConstructorOptions & { webContents?: WebContents }): WebContents {
    const p = this.previews.get(sessionId);
    const win = this.getWindow();
    // Max one per session: a new pop-up replaces the open one (SPEC §6).
    if (p?.popup) this.closePopup(sessionId);

    // Electron already created `options.webContents` with
    // overrideBrowserWindowOptions.webPreferences (popupWebPreferences) merged over
    // the opener's — both secure; the e2e checks the pop-up is sandboxed with no API.
    // webPreferences here only matter if no webContents was supplied.
    const view = new WebContentsView({
      ...(options.webContents ? { webContents: options.webContents } : {}),
      webPreferences: { ...options.webPreferences, ...popupWebPreferences(partitionFor(sessionId)) },
    });
    const wc = view.webContents;
    const wcId = wc.id;
    this.ids.add(wcId); // before it loads anything: the preview navigation policy applies
    wc.once("destroyed", () => this.ids.delete(wcId));
    this.noFullscreen(wc);
    view.setBackgroundColor("#ffffff");
    view.setVisible(false);
    wc.setWindowOpenHandler(({ url }) => this.openPopup(sessionId, url, true));

    if (!p || !win || win.isDestroyed()) {
      // Opener gone meanwhile: nothing to show it in.
      setImmediate(() => wc.close());
      return wc;
    }
    win.contentView.addChildView(view);
    const shown: Shown = { view, shown: false };
    p.popup = shown;
    this.serials.set(sessionId, ++this.popupSerial);

    wc.once("destroyed", () => {
      if (p.popup === shown) p.popup = null;
      const w = this.getWindow();
      if (w && !w.isDestroyed()) w.contentView.removeChildView(view);
      this.emit(sessionId); // panel collapses (SPEC §6)
    });
    for (const ev of ["did-navigate", "did-navigate-in-page", "page-title-updated"] as const) {
      wc.on(ev as "did-navigate", () => this.emit(sessionId));
    }
    this.emit(sessionId);
    return wc;
  }

  /** HTML fullscreen would take over the AgentMob window: leave it immediately. */
  private noFullscreen(wc: WebContents): void {
    wc.on("enter-html-full-screen", () => {
      void wc.executeJavaScript("document.exitFullscreen && document.exitFullscreen().catch(() => {})").catch(() => undefined);
      const win = this.getWindow();
      if (win && !win.isDestroyed() && win.isFullScreen()) win.setFullScreen(false);
    });
  }

  private watchState(sessionId: string, wc: WebContents): void {
    const push = () => this.emit(sessionId);
    for (const ev of ["did-navigate", "did-navigate-in-page", "did-start-loading", "did-stop-loading", "page-title-updated", "did-fail-load"] as const) {
      wc.on(ev as "did-stop-loading", push);
    }
  }

  private emit(sessionId: string): void {
    const p = this.previews.get(sessionId);
    if (!p || p.view.webContents.isDestroyed()) return;
    const wc = p.view.webContents;
    const popupWc = p.popup && !p.popup.view.webContents.isDestroyed() ? p.popup.view.webContents : null;
    this.pushState(sessionId, {
      url: wc.getURL().slice(0, 8192),
      title: wc.getTitle().slice(0, 500),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading(),
      popup: popupWc ? { url: popupWc.getURL().slice(0, 8192), serial: this.serials.get(sessionId) ?? 0 } : null,
    });
  }

  private detach(view: WebContentsView): void {
    this.ids.delete(view.webContents.id);
    const win = this.getWindow();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }

  /** Once per partition: deny permissions (camera, mic, notifications, geolocation…). */
  private harden(partition: string): void {
    if (this.hardened.has(partition)) return;
    this.hardened.add(partition);
    const ses = electronSession.fromPartition(partition);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(PREVIEW_ALLOWED_PERMISSIONS.has(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => PREVIEW_ALLOWED_PERMISSIONS.has(permission));
    ses.setDevicePermissionHandler(() => false);
    // No downloads from previews (a page could spam save dialogs).
    ses.on("will-download", (event) => event.preventDefault());
  }
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.round(Math.min(Math.max(n, lo), Math.max(lo, hi)));
}
