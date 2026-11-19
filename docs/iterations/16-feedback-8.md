# Iteration 16 — Eighth round of user feedback

## Feedback → fix
1. **"When I hit Shift+Enter it doesn't make a new line."** xterm.js sends a plain CR
   for Shift+Enter, the same as Enter, so Claude Code submitted. Terminals that work
   (iTerm2, VS Code after Claude Code's `/terminal-setup`) send ESC CR (= Option+Enter)
   for it. AgentMob's terminals now do the same: a custom key handler turns
   Shift+Enter (no other modifier) into ESC CR; everything else is left to xterm.

## Decisions (not in spec)
- ESC CR rather than a CSI-u / kitty-protocol sequence: it goes through tmux unchanged
  and every agent CLI that has a multi-line input understands Meta+Enter. ⌘⇧↵ and
  Ctrl+Shift+Enter aren't touched.
- In a plain shell, Shift+Enter now behaves like Option+Enter (zsh inserts a newline in
  the command line; bash ignores it).

## Friction
- Proving the bytes in e2e took three tries: a readiness marker that the typed command
  already contained; `od` waiting for EOF in raw mode (Ctrl+D is just a byte there);
  then `\bready\b` not matching "saneready". Final: `stty raw -echo; echo rea""dy;
  head -c 4 | od -An -c`.

## Result
- Shipped: `keyOverride` in `src/shared/keys.ts` (unit tests), TerminalPane key
  handler, e2e `round8.spec.ts`. Verified by bytes, not against a real Claude Code
  (tests never start one): the user should confirm.
- Deferred: none.
- Harness changes: none. No IPC/preload/web-view change.
