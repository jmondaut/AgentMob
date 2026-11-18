// PostToolUse (Edit|Write|MultiEdit): typecheck after editing TS files.
// Exit 2 = errors are shown to Claude as a warning (the edit already happened).
// When the errors are identical to the last report (e.g. several files written in
// one batch mid-refactor), print a one-line pointer instead of repeating them
// (iter-02 retro: the same list was printed 6× in a row).
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { logFriction } from "./friction-log.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const memo = join(root, ".artifacts", "typecheck-last.json");
const REPEAT_WINDOW_MS = 120_000;

let d = ""; for await (const c of process.stdin) d += c;
const input = JSON.parse(d || "{}");
const file = String(input.tool_input?.file_path ?? "");

if (!/\.(tsx?|mts)$/.test(file)) process.exit(0);
const pkgPath = join(root, "package.json");
if (!existsSync(pkgPath)) process.exit(0);
if (!JSON.parse(readFileSync(pkgPath, "utf8")).scripts?.typecheck) process.exit(0);

function readMemo() {
  try { return JSON.parse(readFileSync(memo, "utf8")); } catch { return null; }
}
function writeMemo(value) {
  try { mkdirSync(join(root, ".artifacts"), { recursive: true }); writeFileSync(memo, JSON.stringify(value)); } catch { /* best effort */ }
}

try {
  execSync("npm run -s typecheck", { cwd: root, stdio: "pipe", timeout: 80_000 });
  writeMemo(null);
  process.exit(0);
} catch (err) {
  const out = `${err.stdout ?? ""}${err.stderr ?? ""}`.trim().split("\n").slice(-40).join("\n");
  const hash = createHash("sha1").update(out).digest("hex");
  const last = readMemo();
  const count = (out.match(/error TS\d+/g) ?? []).length;
  if (last && last.hash === hash && Date.now() - last.at < REPEAT_WINDOW_MS) {
    process.stderr.write(`Typecheck still fails after editing ${file}: the same ${count} error(s) as reported after ${last.file}.\n`);
    process.exit(2);
  }
  writeMemo({ hash, at: Date.now(), file });
  logFriction({ kind: "typecheck-fail", file, excerpt: out.slice(0, 800) });
  process.stderr.write(`Typecheck failed after editing ${file}:\n${out}\n`);
  process.exit(2);
}
