// Preview pane (SPEC §6): one WebContentsView per visible session, owned by main.
// Each view: sandboxed, no preload, its own partition `persist:agentmob-<id>`, web
// URLs only, permissions denied by default. Views are dropped for hidden sessions.
import { execFile } from "node:child_process";
import { appendFileSync } from "node:fs";
import { session as electronSession, shell, WebContentsView, type BrowserWindow, type WebContents } from "electron";
import type { PreviewBounds, PreviewState, Result } from "@shared/types";
import { isWebUrl, normalizeUrl, PREVIEW_ALLOWED_PERMISSIONS } from "./core/url";

interface Preview {
  readonly view: WebContentsView;
  shown: boolean;
}

export function partitionFor(sessionId: string): string {
  return `persist:agentmob-${sessionId}`;
}

export class PreviewManager {
  private readonly previews = new Map<string, Preview>();
  /** webContents ids of preview views (the global navigation guard asks). */
  private readonly ids = new Set<number>();
  private readonly hardened = new Set<string>();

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

  show(sessionId: string, bounds: PreviewBounds): void {
    const p = this.previews.get(sessionId);
    const win = this.getWindow();
    if (!p || !win) return;
    const [w, h] = win.getContentSize();
    const x = clamp(bounds.x, 0, w ?? 0);
    const y = clamp(bounds.y, 0, h ?? 0);
    p.view.setBounds({
      x,
      y,
      width: clamp(bounds.width, 0, (w ?? 0) - x),
      height: clamp(bounds.height, 0, (h ?? 0) - y),
    });
    if (!p.shown) {
      p.view.setVisible(true);
      p.shown = true;
    }
  }

  hide(sessionId: string): void {
    const p = this.previews.get(sessionId);
    if (!p || !p.shown) return;
    p.view.setVisible(false);
    p.shown = false;
  }

  /** Drops the view: hidden sessions don't keep a live web page (SPEC §6). */
  close(sessionId: string): void {
    const p = this.previews.get(sessionId);
    if (!p) return;
    this.previews.delete(sessionId);
    this.ids.delete(p.view.webContents.id);
    const win = this.getWindow();
    if (win && !win.isDestroyed()) win.contentView.removeChildView(p.view);
    if (!p.view.webContents.isDestroyed()) p.view.webContents.close();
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
    const p: Preview = { view, shown: false };
    this.previews.set(sessionId, p);

    const wc = view.webContents;
    // Pop-ups arrive in iteration 6; until then a preview can't open windows.
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    const push = () => {
      if (wc.isDestroyed()) return;
      this.pushState(sessionId, {
        url: wc.getURL().slice(0, 8192),
        title: wc.getTitle().slice(0, 500),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        loading: wc.isLoading(),
      });
    };
    for (const ev of ["did-navigate", "did-navigate-in-page", "did-start-loading", "did-stop-loading", "page-title-updated", "did-fail-load"] as const) {
      wc.on(ev as "did-stop-loading", push);
    }
    return p;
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
