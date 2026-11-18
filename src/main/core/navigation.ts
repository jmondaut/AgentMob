// Which URLs the app's own window may navigate to: only its own renderer entry.
// Anything else (a dropped file, a stray link) is blocked; links are handled
// explicitly elsewhere (preview pane, openExternal) in later iterations.

export function isAppUrl(url: string, appEntryUrl: string): boolean {
  let target: URL;
  let entry: URL;
  try {
    target = new URL(url);
    entry = new URL(appEntryUrl);
  } catch {
    return false;
  }
  if (target.protocol !== entry.protocol) return false;
  if (entry.protocol === "file:") return target.host === entry.host && target.pathname === entry.pathname;
  return target.origin === entry.origin;
}
