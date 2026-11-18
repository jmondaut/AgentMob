// Shared by the PreToolUse guard hook and scripts/check-security.mjs.
// Each rule: a regex that must NOT appear in source code, and why.
export const SECURITY_RULES = [
  { re: /nodeIntegration\s*:\s*true/, why: "nodeIntegration must stay false (CLAUDE.md › Security invariants)" },
  { re: /nodeIntegrationInSubFrames\s*:\s*true/, why: "nodeIntegrationInSubFrames must stay false" },
  { re: /contextIsolation\s*:\s*false/, why: "contextIsolation must stay true" },
  { re: /sandbox\s*:\s*false/, why: "sandbox must stay true for every window and view" },
  { re: /webSecurity\s*:\s*false/, why: "webSecurity must stay on" },
  { re: /allowRunningInsecureContent\s*:\s*true/, why: "allowRunningInsecureContent must stay off" },
  { re: /exposeInMainWorld\([^)]*\belectronAPI\b/, why: "don't expose @electron-toolkit's generic electronAPI; expose a small typed API instead" },
  { re: /exposeInMainWorld\([\s\S]{0,200}?\bipcRenderer\s*[,}:)]/, why: "never expose ipcRenderer itself to the renderer; wrap each channel in a typed function" },
];

// Text that is data, not commands: heredoc bodies and quoted strings. Mentioning
// "tmux" in a file being written or in an echo is not running it (iter-00 retro:
// both guard blocks in iteration 0 were such false positives).
// Exception: when the command hands text to another shell (`bash -c "…"`, `eval`,
// `bash <<EOF`), the quoted/heredoc text IS code, so nothing is stripped.
const SHELL_WORD = /(^|[\s;&|(])((ba|z|da|k)?sh|eval|source|xargs|\.)(\s|$)/;
const RUNS_QUOTED_AS_CODE = /(^|[\s;&|(])((ba|z|da|k)?sh\s+(-\w+\s+)*-c|eval|xargs)(\s|$)/;
// heredocs: <<EOF / <<-EOF / <<'EOF' / <<"EOF" … EOF
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n\s*\2\s*(?=\n|$)/g;

export function stripData(cmd) {
  // 1. Heredoc bodies are data unless a shell reads them: `bash <<EOF`,
  //    `cat <<EOF | sh`, `$(cat <<EOF)` fed to eval… — any shell word on the
  //    heredoc's opening line keeps the body as code.
  const noHeredocs = cmd.replace(HEREDOC, (whole, _q, _tag, restOfLine, _body, offset) => {
    const lineStart = cmd.lastIndexOf("\n", offset) + 1;
    const openingLine = cmd.slice(lineStart, offset) + " " + restOfLine;
    return SHELL_WORD.test(openingLine) ? whole : "<<HEREDOC" + restOfLine;
  });
  // 2. Quoted strings are data unless a shell runs them (judged outside heredocs).
  if (RUNS_QUOTED_AS_CODE.test(noHeredocs.replace(HEREDOC, ""))) return noHeredocs;
  return noHeredocs
    .replace(/'[^']*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

const TMUX_RULE = "tmux must always use AgentMob's socket: `tmux -L agentmob …` (or `-L agentmob-test` in tests). Never touch the user's default tmux server.";

// tmux commands must target AgentMob's own sockets so the user's tmux is never touched.
export function checkTmuxCommand(cmd) {
  const code = stripData(cmd);
  // tmux as a command word: start, whitespace, quote, backtick, ( or $( before it.
  const word = /(^|[\s;&|("'`])tmux(?=[\s"'`)]|$)/;
  if (!word.test(code)) return null;
  const segments = code.split(/&&|\|\||;|\||\n/);
  for (const seg of segments) {
    if (!word.test(seg)) continue;
    if (/(^|\s)tmux\s+-V\s*$/.test(seg)) continue; // version check: no server involved
    if (!/\btmux\s(.*\s)?-L\s*agentmob[\w-]*(\s|$)/.test(seg)) return TMUX_RULE;
  }
  return null;
}

export function findViolations(text) {
  return SECURITY_RULES.filter((r) => r.re.test(text)).map((r) => r.why);
}
