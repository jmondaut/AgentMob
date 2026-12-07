// SessionStart: print where the project stands so every session starts oriented.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : "");

const roadmap = read("docs/ROADMAP.md");
const iters = [...roadmap.matchAll(/^## (Iteration \d+[^\n]*?)\s*·\s*status:\s*([^\n]+)$/gm)]
  .map((m) => ({ title: m[1].trim(), status: m[2].trim() }));
const next = iters.find((i) => i.status !== "done");

const log = read(".artifacts/harness-log.jsonl").trim().split("\n").filter(Boolean);

const lines = ["[AgentMob harness]"];
lines.push(next ? `Current iteration: ${next.title} (${next.status}). Run /iterate to work on it.`
                : "All roadmap iterations are done. Ask the user what's next.");
lines.push(`Done: ${iters.filter((i) => i.status === "done").length}/${iters.length} iterations.`);
// A fresh git worktree has no node_modules: every typecheck fails with a cryptic
// "Cannot find type definition file for 'node'" until it's installed (iter-21).
if (!existsSync(join(root, "node_modules"))) lines.push("node_modules is missing in this checkout (a fresh worktree?): run `npm ci` before editing — typechecks and tests fail until then.");
if (log.length) lines.push(`Friction events logged since last retro: ${log.length} (.artifacts/harness-log.jsonl).`);
lines.push("Spec: docs/SPEC.md · Harness changelog: docs/HARNESS.md");
process.stdout.write(lines.join("\n") + "\n");
