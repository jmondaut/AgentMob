// Appends one JSON line per friction event to .artifacts/harness-log.jsonl.
// /harness-retro reads this file to decide how the harness should evolve.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();

export function logFriction(event) {
  try {
    const dir = join(root, ".artifacts");
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "harness-log.jsonl"),
      JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n");
  } catch { /* logging must never break a hook */ }
}

// When run directly (PostToolUseFailure hook): log the failure, never block.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let d = "";
  process.stdin.on("data", (c) => (d += c));
  process.stdin.on("end", () => {
    let e = {};
    try { e = JSON.parse(d || "{}"); } catch { /* not JSON: log what we have */ }
    const ti = e.tool_input ?? {};
    logFriction({
      kind: "tool-failure",
      tool: e.tool_name,
      file: ti.file_path,
      command: typeof ti.command === "string" ? ti.command.slice(0, 300) : undefined,
      error: JSON.stringify(e.error ?? e.tool_response ?? "").slice(0, 600),
    });
    process.exit(0);
  });
}
