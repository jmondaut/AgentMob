// Renders build/icon.svg to build/icon.png (1024²) and build/icon.icns.
// Run: npx electron scripts/make-icon.mjs   (Electron rasterises the SVG; sips +
// iconutil, both part of macOS, make the icon set.)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow } from "electron";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(join(root, "build", "icon.svg"));

// No top-level await before "ready": in an ESM main script it would block the event.
setTimeout(() => {
  console.error("make-icon: timed out");
  app.exit(1);
}, 30_000).unref();
app.dock?.hide();
app.whenReady().then(render).catch((e) => {
  console.error(e);
  app.exit(1);
});

async function render() {
const win = new BrowserWindow({
  width: 1024,
  height: 1024,
  show: false,
  transparent: true,
  frame: false,
  backgroundColor: "#00000000",
  useContentSize: true,
  webPreferences: { offscreen: true, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true },
});
win.webContents.setFrameRate(1);
const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${svg.toString("base64")}" width="1024" height="1024"></body></html>`;
await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString("base64")}`);
await new Promise((r) => setTimeout(r, 500));
const image = (await win.webContents.capturePage()).resize({ width: 1024, height: 1024 });
const png = join(root, "build", "icon.png");
writeFileSync(png, image.toPNG());

const set = join(root, "build", "icon.iconset");
rmSync(set, { recursive: true, force: true });
mkdirSync(set);
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const px = size * scale;
    const name = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`;
    execFileSync("/usr/bin/sips", ["-z", String(px), String(px), png, "--out", join(set, name)], { stdio: "ignore" });
  }
}
execFileSync("/usr/bin/iconutil", ["-c", "icns", set, "-o", join(root, "build", "icon.icns")]);
rmSync(set, { recursive: true, force: true });
console.log("wrote build/icon.png and build/icon.icns");
app.exit(0);
}
