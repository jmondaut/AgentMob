import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

export const ROOT = resolve(__dirname, "..");
export const SCREENS = join(ROOT, ".artifacts/screens");

export interface Launched {
  app: ElectronApplication;
  page: Page;
  userData: string;
  close: () => Promise<void>;
}

/**
 * Launches the built app (package.json "main" → out/main/index.js) with a throwaway userData dir and the
 * test tmux socket. Never touches the user's profile, repos or default tmux server.
 */
export async function launchApp(): Promise<Launched> {
  const userData = mkdtempSync(join(tmpdir(), "agentmob-e2e-"));
  const app = await electron.launch({
    // The project dir, not out/main/index.js: Electron then reads package.json
    // (name, version, "main": out/main/index.js) like the real app does.
    args: [ROOT],
    cwd: ROOT,
    env: {
      ...process.env,
      AGENTMOB_USER_DATA: userData,
      AGENTMOB_TMUX_SOCKET: "agentmob-test",
      ELECTRON_RENDERER_URL: "", // always the built renderer, never a dev server
    },
  });
  const page = await app.firstWindow();
  mkdirSync(SCREENS, { recursive: true });
  return {
    app,
    page,
    userData,
    close: async () => {
      await app.close();
      rmSync(userData, { recursive: true, force: true });
    },
  };
}
