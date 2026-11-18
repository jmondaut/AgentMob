import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

// Defaults: entries src/main/index.ts, src/preload/index.ts, src/renderer/index.html;
// main and preload externalize dependencies (node-pty stays a runtime require).
const shared = { "@shared": resolve(__dirname, "src/shared") };

// The shipped CSP has `connect-src 'self'`. Only the dev server widens it so Vite's
// hot-reload WebSocket can connect; production builds never allow local sockets.
const devCsp: Plugin = {
  name: "agentmob-dev-csp",
  apply: "serve",
  transformIndexHtml: (html) => html.replace("connect-src 'self'", "connect-src 'self' ws://localhost:*"),
};

export default defineConfig({
  main: { resolve: { alias: shared } },
  preload: { resolve: { alias: shared } },
  renderer: {
    resolve: { alias: shared },
    plugins: [react(), devCsp],
  },
});
