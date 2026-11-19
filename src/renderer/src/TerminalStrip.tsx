import { useCallback, useEffect, useState } from "react";
import { MAX_EXTRA_TERMINALS } from "@shared/types";
import { TerminalPane } from "./TerminalPane";

interface Props {
  readonly sessionId: string;
  readonly onLink: (url: string, external: boolean) => void;
  readonly onError: (message: string) => void;
}

/**
 * The tile's shell area: the main shell plus any extra terminals (a server next to
 * its client, a frontend next to its backend…), side by side, each with a title bar.
 * "+" adds one, "✕" kills it and whatever runs in it. Extras are tmux sessions, so
 * they survive closing the app; the list is read back from main on mount.
 */
export function TerminalStrip({ sessionId, onLink, onError }: Props) {
  const [extras, setExtras] = useState<readonly number[]>([]);
  const [fresh, setFresh] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    void window.agentmob.extras.list(sessionId).then((res) => {
      if (live && res.ok) setExtras(res.value);
    });
    return () => {
      live = false;
    };
  }, [sessionId]);

  const add = async () => {
    const res = await window.agentmob.extras.add(sessionId);
    if (!res.ok) return onError(res.error);
    setFresh(res.value);
    setExtras((prev) => (prev.includes(res.value) ? prev : [...prev, res.value].sort((a, b) => a - b)));
  };

  const drop = useCallback((n: number) => setExtras((prev) => prev.filter((x) => x !== n)), []);
  const kill = async (n: number) => {
    const res = await window.agentmob.extras.kill(sessionId, n);
    if (!res.ok) return onError(res.error);
    drop(n);
  };

  return (
    <div className="term-strip" data-testid="term-strip">
      <div className="term-col">
        <div className="term-bar">
          <span className="term-name">Shell</span>
          {/* Next to the label, not at the bar's right edge: in a very narrow tile the
              strip scrolls sideways and a right-hand button would scroll out of view. */}
          <button
            type="button"
            className="term-btn term-add"
            onClick={() => void add()}
            disabled={extras.length >= MAX_EXTRA_TERMINALS}
            title={extras.length >= MAX_EXTRA_TERMINALS ? `At most ${MAX_EXTRA_TERMINALS} extra terminals` : "New terminal next to this one"}
            aria-label="New terminal"
            data-testid="add-terminal"
          >
            +
          </button>
        </div>
        <TerminalPane sessionId={sessionId} pane="shell" onLink={onLink} />
      </div>
      {extras.map((n) => (
        <div className="term-col" key={n} data-testid="extra-terminal" data-n={n}>
          <div className="term-bar">
            <span className="term-name">Terminal {n + 1}</span>
            <button
              type="button"
              className="term-btn"
              onClick={() => void kill(n)}
              title="Kill this terminal and whatever runs in it"
              aria-label={`Kill terminal ${n + 1}`}
              data-testid="kill-terminal"
            >
              ✕
            </button>
          </div>
          <TerminalPane sessionId={sessionId} pane={`term-${n}`} autoFocus={fresh === n} onExited={() => drop(n)} onLink={onLink} />
        </div>
      ))}
    </div>
  );
}
