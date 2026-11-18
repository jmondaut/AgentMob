// URL handling for the Preview pane (SPEC §6) and external links.

/** Only these load in a preview or open externally. */
export function isWebUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 8192) return false;
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "";
  } catch {
    return false;
  }
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|[\w-]+\.localhost)(:\d+)?([/?#]|$)/i;
const BARE_PORT = /^:?\d{2,5}([/?#]|$)/;

/**
 * What the user typed in the URL bar → a URL to load, or null.
 * - `localhost:3200` / `127.0.0.1:5173/x` → `http://…` (dev servers are plain HTTP)
 * - `:3200` or `3200` → `http://localhost:3200`
 * - `example.com/path` → `https://example.com/path`
 * - full http(s) URLs pass through; any other scheme (file:, javascript:, data:…) → null
 */
export function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return isWebUrl(s) ? new URL(s).href : null;
  if (/^(javascript|data|file|about|blob|chrome|devtools|view-source):/i.test(s)) return null;
  if (BARE_PORT.test(s)) {
    const port = s.replace(/^:/, "").match(/^\d+/)?.[0] ?? "";
    const rest = s.replace(/^:?\d+/, "");
    const n = Number(port);
    if (n < 1 || n > 65535) return null;
    return finish(`http://localhost:${port}${rest}`);
  }
  if (LOCAL_HOST.test(s)) return finish(`http://${s}`);
  // Looks like a host (has a dot or a port) → https.
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(s)) return finish(`https://${s}`);
  return null;
}

function finish(candidate: string): string | null {
  return isWebUrl(candidate) ? new URL(candidate).href : null;
}

/** Preview webContents may only navigate to web URLs (plus about:blank). */
export function isPreviewNavigationAllowed(url: string): boolean {
  return url === "about:blank" || isWebUrl(url);
}

/** Subframes inside a previewed page: web URLs plus the in-page schemes apps use. */
export function isPreviewSubframeAllowed(url: string): boolean {
  return isPreviewNavigationAllowed(url) || /^(about:srcdoc|blob:https?:|data:)/i.test(url);
}

/**
 * Chromium permissions a previewed web app may use without asking. Not fullscreen:
 * HTML fullscreen in a view can take over the whole AgentMob window (spoofing).
 */
export const PREVIEW_ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(["clipboard-sanitized-write"]);
