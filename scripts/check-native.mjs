#!/usr/bin/env node
// Proves node-pty loads and spawns inside Electron's runtime (its Node ABI, not
// the system Node's): runs Electron as Node and spawns `/bin/echo ok` through a pty.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const electron = require("electron"); // path to the Electron binary (downloads it on first use)
const root = fileURLToPath(new URL("..", import.meta.url));

const probe = `
  const pty = require(${JSON.stringify(join(root, "node_modules/node-pty"))});
  const p = pty.spawn("/bin/echo", ["ok"], { cols: 80, rows: 24, cwd: process.cwd(), env: process.env });
  let out = "";
  p.onData((d) => (out += d));
  p.onExit(({ exitCode }) => {
    process.stdout.write(JSON.stringify({ out: out.trim(), exitCode, electron: process.versions.electron, abi: process.versions.modules }));
    process.exit(exitCode);
  });
  setTimeout(() => { process.stdout.write("timeout"); process.exit(1); }, 5000);
`;

const r = spawnSync(electron, ["-e", probe], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  encoding: "utf8",
  timeout: 15_000,
});
let res;
try { res = JSON.parse(r.stdout); } catch { res = null; }
if (r.status === 0 && res?.out === "ok") {
  console.log(`check-native: node-pty spawns under Electron ${res.electron} (ABI ${res.abi})`);
  process.exit(0);
}
console.error(`check-native: node-pty failed under Electron\nstatus=${r.status}\nstdout=${r.stdout}\nstderr=${r.stderr}`);
process.exit(1);
