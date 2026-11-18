// PreToolUse guard (Edit|Write|MultiEdit|Bash).
// Exit 2 blocks the tool call and shows stderr to Claude.
import { findViolations, checkTmuxCommand } from "./security-patterns.mjs";
import { logFriction } from "./friction-log.mjs";

const input = JSON.parse(await new Promise((res) => {
  let d = ""; process.stdin.on("data", (c) => (d += c)); process.stdin.on("end", () => res(d || "{}"));
}));
const tool = input.tool_name ?? "";
const ti = input.tool_input ?? {};

function block(reason) {
  logFriction({ kind: "guard-block", tool, reason, file: ti.file_path, command: ti.command });
  process.stderr.write(`Blocked by AgentMob harness: ${reason}\n`);
  process.exit(2);
}

if (tool === "Bash") {
  const why = checkTmuxCommand(String(ti.command ?? ""));
  if (why) block(why);
  process.exit(0);
}

// Only scan source files, and only the text being written (not old_string).
const file = String(ti.file_path ?? "");
if (!/\.(m?[jt]sx?)$/.test(file) || /\/\.claude\//.test(file) || /check-security\.mjs$/.test(file)) process.exit(0);

const written = [
  ti.content, ti.new_string,
  ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e?.new_string) : []),
].filter((s) => typeof s === "string").join("\n");

// Hygiene (iter-04 retro): a raw U+00A0 ended up in source twice when an escape was
// meant; ESLint only caught it at /verify. Stop it at write time instead.
if (written.includes(String.fromCharCode(0xa0))) {
  block(`${file}: contains a raw non-breaking space (U+00A0). In e2e use normalizeSpaces() from e2e/helpers.ts; elsewhere build it with String.fromCharCode(0xa0).`);
}

const violations = findViolations(written);
if (violations.length) block(`${file}: ${violations.join("; ")}. If a requirement truly needs this, stop and ask the user.`);
process.exit(0);
