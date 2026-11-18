// Stop hook: if src/ has uncommitted changes, typecheck + unit tests must pass
// before Claude ends its turn. Exit 2 = keep working, stderr says why.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { logFriction } from "./friction-log.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
let d = ""; for await (const c of process.stdin) d += c;
const input = JSON.parse(d || "{}");

if (input.stop_hook_active) process.exit(0);              // avoid loops
if (!existsSync(join(root, "package.json"))) process.exit(0); // before iteration 0
if (!existsSync(join(root, ".git"))) process.exit(0);

let changed = "";
try { changed = execSync("git status --porcelain -- src", { cwd: root }).toString().trim(); } catch { process.exit(0); }
if (!changed) process.exit(0);

const run = (cmd) => execSync(cmd, { cwd: root, stdio: "pipe", timeout: 150_000 });
for (const [name, cmd] of [["typecheck", "npm run -s typecheck"], ["unit tests", "npm test --silent"]]) {
  try { run(cmd); } catch (err) {
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`.trim().split("\n").slice(-30).join("\n");
    logFriction({ kind: "stop-gate-fail", step: name, excerpt: out.slice(0, 800) });
    process.stderr.write(`src/ changed and ${name} failed. Fix before stopping (or tell the user why you can't):\n${out}\n`);
    process.exit(2);
  }
}
process.exit(0);
