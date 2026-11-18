#!/usr/bin/env node
// Checks that `npm run dev` comes up: builds main + preload, starts the renderer dev
// server, launches Electron, and stays up for a few seconds without errors. Then
// kills the whole process group. Uses a throwaway userData dir.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const userData = mkdtempSync(join(tmpdir(), "agentmob-dev-"));
const STARTED = /starting electron app/i;
const SETTLE_MS = 6000;
const TIMEOUT_MS = 90_000;

const p = spawn("npm", ["run", "dev"], {
  cwd: root,
  detached: true, // own process group, so we can kill vite + electron together
  env: { ...process.env, AGENTMOB_USER_DATA: userData },
});

let out = "";
let finished = false;
function finish(ok, why) {
  if (finished) return;
  finished = true;
  try { process.kill(-p.pid, "SIGTERM"); } catch { /* already gone */ }
  rmSync(userData, { recursive: true, force: true });
  if (!ok) console.error(out.split("\n").slice(-30).join("\n"));
  console.log(`check-dev: ${ok ? "ok" : "FAILED"} — ${why}`);
  process.exit(ok ? 0 : 1);
}

const onData = (d) => {
  const before = out;
  out += d;
  if (!STARTED.test(before) && STARTED.test(out)) {
    setTimeout(() => {
      const after = out.slice(out.search(STARTED));
      if (/\b(error|exception|failed)\b/i.test(after)) finish(false, "errors after Electron started");
      else finish(true, `Electron started and stayed up ${SETTLE_MS / 1000}s without errors`);
    }, SETTLE_MS);
  }
};
p.stdout.on("data", onData);
p.stderr.on("data", onData);
p.on("exit", (code) => finish(false, `dev exited early (code ${code})`));
setTimeout(() => finish(false, `no "starting electron app" within ${TIMEOUT_MS / 1000}s`), TIMEOUT_MS);
