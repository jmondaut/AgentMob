// PostToolUse (Edit|Write|MultiEdit): typecheck after editing TS files.
// Exit 2 = errors are shown to Claude as a warning (the edit already happened).
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { logFriction } from "./friction-log.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
let d = ""; for await (const c of process.stdin) d += c;
const input = JSON.parse(d || "{}");
const file = String(input.tool_input?.file_path ?? "");

if (!/\.(tsx?|mts)$/.test(file)) process.exit(0);
const pkgPath = join(root, "package.json");
if (!existsSync(pkgPath)) process.exit(0);
if (!JSON.parse(readFileSync(pkgPath, "utf8")).scripts?.typecheck) process.exit(0);

try {
  execSync("npm run -s typecheck", { cwd: root, stdio: "pipe", timeout: 80_000 });
  process.exit(0);
} catch (err) {
  const out = `${err.stdout ?? ""}${err.stderr ?? ""}`.trim().split("\n").slice(-40).join("\n");
  logFriction({ kind: "typecheck-fail", file, excerpt: out.slice(0, 800) });
  process.stderr.write(`Typecheck failed after editing ${file}:\n${out}\n`);
  process.exit(2);
}
