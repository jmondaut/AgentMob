#!/usr/bin/env node
// node-pty 1.1.0 ships N-API prebuilds (ABI-stable, so they load in Electron without
// a rebuild), but the prebuilt `spawn-helper` lands without its exec bit and every
// spawn then fails with "posix_spawnp failed". Restore it.
import { chmodSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const helpers = [
  join(root, "node_modules/node-pty/prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"),
  join(root, "node_modules/node-pty/build/Release/spawn-helper"),
];
for (const p of helpers) {
  if (!existsSync(p)) continue;
  const mode = statSync(p).mode;
  if ((mode & 0o111) !== 0o111) {
    chmodSync(p, mode | 0o111);
    console.log(`postinstall: made ${p.slice(root.length)} executable`);
  }
}
