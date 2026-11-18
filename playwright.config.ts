import { defineConfig } from "@playwright/test";

// Electron e2e: tests launch the *built* app (`npm run build` first).
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results",
});
