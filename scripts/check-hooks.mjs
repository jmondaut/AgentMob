#!/usr/bin/env node
// Self-test for the harness hooks in .claude/hooks: feeds each one sample payloads
// and checks the exit code (0 = allow, 2 = block). Run by /verify and by
// /harness-retro after changing a hook. Restores the friction log afterwards so
// the self-test's own blocks don't count as friction.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const hooks = join(root, ".claude/hooks");
const log = join(root, ".artifacts/harness-log.jsonl");

// Built from pieces so this file itself never trips the guard it tests.
const TM = "tm" + "ux";
const BAD = "nodeIntegration" + ": true";
const src = (f) => join(root, "src", f);
const bash = (command) => ({ tool_name: "Bash", tool_input: { command } });

// A project dir without node_modules (a fresh worktree).
const bare = mkdtempSync(join(tmpdir(), "agentmob-hooks-"));

/** [hook, description, payload, expected exit, { projectDir?, stdout? (substring) }] */
const cases = [
  ["session-start", "prints status", {}, 0],
  ["session-start", "says npm ci when node_modules is missing", {}, 0, { projectDir: bare, stdout: "npm ci" }],
  ["guard", "safe TS edit", { tool_name: "Write", tool_input: { file_path: src("x.ts"), content: "const a = 1;" } }, 0],
  ["guard", "unsafe TS edit", { tool_name: "Write", tool_input: { file_path: src("x.ts"), content: `new BrowserWindow({ webPreferences: { ${BAD} } })` } }, 2],
  ["guard", "raw nbsp in a TS file", { tool_name: "Write", tool_input: { file_path: src("x.ts"), content: `const s = "a${String.fromCharCode(0xa0)}b";` } }, 2],
  ["guard", "unsafe edit in a .md file is ignored", { tool_name: "Write", tool_input: { file_path: join(root, "notes.md"), content: BAD } }, 0],
  ["guard", "plain bash", bash("ls -la"), 0],
  ["guard", `${TM} on default socket`, bash(`${TM} ls`), 2],
  ["guard", `bare ${TM}`, bash(TM), 2],
  ["guard", `${TM} after &&`, bash(`ls && ${TM} attach`), 2],
  ["guard", `${TM} on agentmob-test socket`, bash(`${TM} -L agentmob-test ls`), 0],
  ["guard", `${TM} -V`, bash(`${TM} -V`), 0],
  ["guard", `${TM} mentioned in a heredoc body`, bash(`cat > f.ts <<'EOF'\n// uses the test ${TM} socket\nEOF\necho done`), 0],
  ["guard", `${TM} mentioned in a quoted string`, bash(`echo "run ${TM} ls later"`), 0],
  ["guard", `${TM} inside bash -c`, bash(`bash -c "${TM} kill-server"`), 2],
  ["guard", `agentmob socket inside bash -c`, bash(`bash -c "${TM} -L agentmob-test ls"`), 0],
  ["guard", "/verify cleanup command", bash(`${TM} -L agentmob-test kill-server 2>/dev/null || true`), 0],
  ["guard", `heredoc body that talks about "sh -c" and ${TM}`, bash(`python3 - <<'EOF'\ns = "guard: bash -c / bash << / ${TM} ls"\nEOF`), 0],
  ["guard", `${TM} after a heredoc that was data`, bash(`cat > f <<'EOF'\nhello\nEOF\n${TM} ls`), 2],
  ["guard", `${TM} in a heredoc piped to a shell`, bash(`cat <<EOF | sh\n${TM} ls\nEOF`), 2],
  ["guard", `${TM} in a heredoc fed to a shell`, bash(`bash <<EOF\n${TM} ls\nEOF`), 2],
  ["typecheck-on-edit", "TS file", { tool_name: "Edit", tool_input: { file_path: src("main/core/ports.ts") } }, 0],
  ["typecheck-on-edit", "non-TS file", { tool_name: "Edit", tool_input: { file_path: join(root, "README.md") } }, 0],
  ["friction-log", "logs a failure", { tool_name: "Bash", tool_input: { command: "false" }, error: "exit 1" }, 0],
  ["stop-gate", "runs gate", { stop_hook_active: false }, 0],
  ["stop-gate", "loop guard", { stop_hook_active: true }, 0],
];

const savedLog = existsSync(log) ? readFileSync(log, "utf8") : null;
let failed = 0;
try {
  for (const [hook, what, payload, want, opts = {}] of cases) {
    const t = Date.now();
    const r = spawnSync("node", [join(hooks, `${hook}.mjs`)], {
      input: JSON.stringify(payload),
      env: { ...process.env, CLAUDE_PROJECT_DIR: opts.projectDir ?? root },
      encoding: "utf8",
      timeout: 170_000,
    });
    const ok = r.status === want && (!opts.stdout || (r.stdout ?? "").includes(opts.stdout));
    if (!ok) failed++;
    const note = ok ? "" : `  ${(r.stderr || r.stdout || "").trim().split("\n")[0]?.slice(0, 120) ?? ""}`;
    console.log(`${ok ? "✓" : "✗"} ${hook}: ${what} → exit ${r.status} (want ${want}, ${Date.now() - t} ms)${note}`);
  }
} finally {
  rmSync(bare, { recursive: true, force: true });
  if (savedLog === null) rmSync(log, { force: true });
  else writeFileSync(log, savedLog);
}
console.log(failed ? `check-hooks: ${failed} of ${cases.length} case(s) failed` : `check-hooks: ${cases.length} cases passed`);
process.exit(failed ? 1 : 0);
