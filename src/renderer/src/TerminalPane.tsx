import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { keyOverride } from "@shared/keys";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import type { PaneId } from "@shared/types";
import { claimTerminal, initTerminalBus } from "./terminalBus";

interface Props {
  readonly sessionId: string;
  readonly pane: PaneId;
  /** Focus the terminal once attached (a terminal the user just added). */
  readonly autoFocus?: boolean;
  /** The shell ended: the owner drops the pane instead of showing "start a new shell". */
  readonly onExited?: () => void;
  /** A link was clicked: `external` when Cmd/Ctrl was held (SPEC §6). */
  readonly onLink: (url: string, external: boolean) => void;
}

const THEME = {
  background: "#16181d",
  foreground: "#d7dae0",
  cursor: "#d7dae0",
  selectionBackground: "#3a3f4b",
};

/** One xterm.js terminal attached (through main) to a session pane's tmux session. */
export function TerminalPane({ sessionId, pane, autoFocus, onExited, onLink }: Props) {
  const host = useRef<HTMLDivElement>(null);
  // Latest callback without re-creating the terminal when it changes.
  const linkRef = useRef(onLink);
  useEffect(() => {
    linkRef.current = onLink;
  }, [onLink]);
  // Only matters at attach time: read it then, never re-create the terminal for it.
  const focusRef = useRef(autoFocus);
  const exitedRef = useRef(onExited);
  useEffect(() => {
    exitedRef.current = onExited;
  }, [onExited]);
  const [status, setStatus] = useState<"connecting" | "live" | "exited" | "error">("connecting");
  const [error, setError] = useState("");
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    initTerminalBus();
    const api = window.agentmob.terminals;
    const term = new Terminal({
      fontFamily: 'Menlo, "SF Mono", Monaco, monospace',
      fontSize: 12,
      scrollback: 10_000,
      theme: THEME,
      allowProposedApi: false,
      // OSC 8 hyperlinks (SPEC §6): same handling as plain-text URLs.
      linkHandler: {
        activate: (event, text) => linkRef.current(text, event.metaKey || event.ctrlKey),
        allowNonHttpProtocols: false,
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    // Plain-text URLs: click → this tile's Preview; Cmd/Ctrl+click → Chrome.
    term.loadAddon(new WebLinksAddon((event, uri) => linkRef.current(uri, event.metaKey || event.ctrlKey)));
    term.open(el);
    fit.fit();

    let termId: string | null = null;
    let release: (() => void) | null = null;
    let disposed = false;

    // Keys typed before the attach finishes are queued, not dropped.
    let queued = "";
    const send = (d: string) => {
      if (termId) api.write(termId, d);
      else if (queued.length < 64 * 1024) queued += d;
    };
    const input = term.onData(send);
    // Shift+Enter → new line in Claude Code & co. (xterm alone would send a plain CR).
    term.attachCustomKeyEventHandler((e) => {
      const seq = keyOverride(e);
      if (seq === null) return true;
      e.preventDefault();
      if (e.type === "keydown") send(seq);
      return false;
    });
    const resize = new ResizeObserver(() => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return;
      fit.fit();
      if (termId) api.resize(termId, term.cols, term.rows);
    });
    resize.observe(el);

    void api.open({ sessionId, pane, cols: Math.max(2, term.cols), rows: Math.max(2, term.rows) }).then((res) => {
      if (!res.ok) {
        setStatus("error");
        setError(res.error);
        return;
      }
      if (disposed) {
        api.close(res.value);
        return;
      }
      termId = res.value;
      release = claimTerminal(
        res.value,
        (data) => term.write(data),
        () => {
          setStatus("exited");
          exitedRef.current?.();
        },
      );
      setStatus("live");
      if (focusRef.current) term.focus();
      api.resize(res.value, term.cols, term.rows);
      if (queued) {
        api.write(res.value, queued);
        queued = "";
      }
    });

    return () => {
      disposed = true;
      resize.disconnect();
      input.dispose();
      release?.();
      if (termId) api.close(termId);
      term.dispose();
    };
  }, [sessionId, pane, generation]);

  const restart = () => {
    setStatus("connecting");
    setGeneration((g) => g + 1);
  };

  return (
    <div className={`pane pane-${pane}`} data-testid={`pane-${pane}`} data-status={status}>
      <div className="pane-term" ref={host} />
      {(status === "error" || (status === "exited" && !onExited)) && (
        <div className="pane-error">
          {status === "error" ? `Couldn't attach: ${error}` : "The shell in this pane exited."}{" "}
          <button type="button" onClick={restart} data-testid="pane-restart">
            Start a new shell
          </button>
        </div>
      )}
    </div>
  );
}
