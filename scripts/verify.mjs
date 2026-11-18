#!/usr/bin/env node
// Runs AgentMob's whole verification in order and stops at the first failure.
// One command instead of a shell chain: `set -e` didn't stop a failed step in the
// agent's shell during iteration 1, and a red lint scrolled past unnoticed.
//
//   node scripts/verify.mjs            all steps
//   node scripts/verify.mjs --from e2e  resume from a step (after fixing it)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const TEST_SOCKET = "agentmob-test";

const steps = [
  ["typecheck", "npm", ["run", "-s", "typecheck"]],
  ["lint", "npm", ["run", "-s", "lint"]],
  ["security", "node", ["scripts/check-security.mjs"]],
  ["hooks", "node", ["scripts/check-hooks.mjs"]],
  ["unit", "npm", ["test", "--silent"]],
  ["dev", "node", ["scripts/check-dev.mjs"]],
  ["build", "npm", ["run", "-s", "build"]],
  ["e2e", "npm", ["run", "-s", "test:e2e"]],
];

const fromIdx = process.argv.indexOf("--from");
const from = fromIdx === -1 ? steps[0][0] : process.argv[fromIdx + 1];
const start = steps.findIndex(([name]) => name === from);
if (start === -1) {
  console.error(`unknown step "${from}"; steps: ${steps.map(([n]) => n).join(", ")}`);
  process.exit(2);
}

const results = [];
let failed = null;
for (const [name, cmd, args] of steps.slice(start)) {
  const t = Date.now();
  const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  const last = out.split("\n").filter((l) => l.trim()).pop() ?? "";
  const ok = r.status === 0;
  results.push({ name, ok, ms: Date.now() - t, note: last.slice(0, 100) });
  if (!ok) {
    failed = name;
    console.log(`\n── ${name} failed — last 60 lines ──\n${out.split("\n").slice(-60).join("\n")}\n`);
    break;
  }
}

// Never leave the e2e tmux server behind.
spawnSync("tmux", ["-L", TEST_SOCKET, "kill-server"], { stdio: "ignore" });

console.log("step        result   time    note");
for (const r of results) {
  console.log(`${r.name.padEnd(11)} ${r.ok ? "✓ pass" : "✗ FAIL"}   ${(r.ms / 1000).toFixed(1).padStart(5)}s  ${r.note}`);
}
if (failed) {
  console.log(`\nverify: FAILED at ${failed}. Fix it, then: node scripts/verify.mjs --from ${failed}`);
  process.exit(1);
}
console.log("\nverify: all steps passed. Now Read every screenshot in .artifacts/screens/.");
