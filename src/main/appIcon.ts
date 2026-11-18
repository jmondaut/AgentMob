// AgentMob's icon for the Dock and native dialogs while running from source. Without
// it, macOS shows the Electron bundle's icon in message boxes. A packaged `.app`
// has build/icon.icns as its bundle icon, so nothing is needed there.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, dialog, nativeImage, type BrowserWindow, type MessageBoxOptions, type MessageBoxReturnValue, type NativeImage } from "electron";

let cached: NativeImage | null | undefined;

export function devAppIcon(): NativeImage | null {
  if (cached !== undefined) return cached;
  const file = join(app.getAppPath(), "build", "icon.png");
  const image = !app.isPackaged && existsSync(file) ? nativeImage.createFromPath(file) : null;
  cached = image && !image.isEmpty() ? image : null;
  return cached;
}

/** `dialog.showMessageBox` with AgentMob's icon (every native message box goes through here). */
export function showMessageBox(win: BrowserWindow, opts: MessageBoxOptions): Promise<MessageBoxReturnValue> {
  const icon = opts.icon ?? devAppIcon() ?? undefined;
  return dialog.showMessageBox(win, icon ? { ...opts, icon } : opts);
}
