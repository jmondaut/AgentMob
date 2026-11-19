// Keys xterm.js can't express on its own, sent as the bytes terminal agents expect.

export interface KeyLike {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/** ESC CR: Option+Enter. Claude Code (and zsh) read it as "new line", not "submit". */
export const NEWLINE_SEQUENCE = "\x1b\r";

/**
 * Bytes to send instead of xterm's own handling, or null to let xterm handle the key.
 * Shift+Enter would otherwise send a plain CR (submit) — it becomes a new line, the way
 * Claude Code's `/terminal-setup` configures iTerm2 and VS Code.
 */
export function keyOverride(e: KeyLike): string | null {
  if (e.key === "Enter" && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) return NEWLINE_SEQUENCE;
  return null;
}
