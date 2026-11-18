#!/usr/bin/env node
// Scans src/ for violations of AgentMob's Electron security invariants.
// Same rules as the PreToolUse guard, but over the whole tree — catches template
// code and anything written outside Claude Code.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { SECURITY_RULES } from "../.claude/hooks/security-patterns.mjs";

const root = new URL("..", import.meta.url).pathname;
const src = join(root, "src");
if (!existsSync(src)) { console.log("check-security: no src/ yet — skipped"); process.exit(0); }

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "node_modules") walk(p); }
    else if (/\.(m?[jt]sx?)$/.test(name)) files.push(p);
  }
})(src);

// App-consistency rules (not security invariants, so not in the guard hook): a
// pattern allowed only in the listed files.
const SCOPED_RULES = [
  {
    re: /\bdialog\.showMessageBox\s*\(/,
    only: ["src/main/appIcon.ts"],
    why: "use showMessageBox() from src/main/appIcon.ts — it gives native dialogs AgentMob's icon (iter-11: the git init box showed Electron's)",
  },
];

let failures = 0;
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const rule of SCOPED_RULES) {
    const m = rule.only.includes(relative(root, f)) ? null : rule.re.exec(text);
    if (m) {
      console.log(`✗ ${relative(root, f)}:${text.slice(0, m.index).split("\n").length} — ${rule.why}`);
      failures++;
    }
  }
  for (const rule of SECURITY_RULES) {
    const m = rule.re.exec(text);
    if (m) {
      const line = text.slice(0, m.index).split("\n").length;
      console.log(`✗ ${relative(root, f)}:${line} — ${rule.why}`);
      failures++;
    }
  }
}
console.log(failures ? `check-security: ${failures} violation(s)` : `check-security: ${files.length} files clean`);
process.exit(failures ? 1 : 0);
