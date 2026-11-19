import { useCallback, useState } from "react";
import { AGENT_LABELS, LAUNCHABLE_AGENTS, type AgentStatus, type Session } from "@shared/types";
import { displayName, whereLabel } from "@shared/names";
import { DRAG_MIME } from "./drag";
import { PreviewPane, type LinkRequest } from "./PreviewPane";
import { Split } from "./Split";
import { TerminalPane } from "./TerminalPane";

interface Props {
  readonly session: Session;
  readonly status: AgentStatus;
  /** Waiting, and already seen by the user: no pulse. */
  readonly seen: boolean;
  readonly maximized: boolean;
  readonly onFocus: () => void;
  readonly onToggleMaximize: () => void;
  /** Dragging the header moves the tile (onto another tile or a page tab). */
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
}

const SHORT: Record<(typeof LAUNCHABLE_AGENTS)[number], string> = { claude: "Claude", copilot: "Copilot", codex: "Codex" };

/** One session: header, agent pane above shell pane on the left, preview on the right. */
export function Tile({ session, status, seen, maximized, onFocus, onToggleMaximize, onDragStart, onDragEnd }: Props) {
  // A session with an agent opens on the agent pane alone; Shell and Preview are one
  // click away (header chips). A plain shell session opens with everything (SPEC §3).
  const agentOnly = session.agent !== "shell";
  const [shellCollapsed, setShellCollapsed] = useState(agentOnly);
  const [previewCollapsed, setPreviewCollapsed] = useState(agentOnly);
  const [error, setError] = useState("");
  const [link, setLink] = useState<LinkRequest | null>(null);
  const name = displayName(session);

  const launch = async (agent: (typeof LAUNCHABLE_AGENTS)[number]) => {
    setError("");
    const res = await window.agentmob.sessions.launch(session.id, agent);
    if (!res.ok) setError(res.error);
  };

  // Link in a terminal: click → this tile's Preview, Cmd/Ctrl+click → Chrome.
  const onLink = useCallback((url: string, external: boolean) => {
    if (external) {
      void window.agentmob.preview.openInBrowser(url).then((res) => {
        if (!res.ok) setError(res.error);
      });
    } else {
      setPreviewCollapsed(false);
      setLink((prev) => ({ url, n: (prev?.n ?? 0) + 1 }));
    }
  }, []);

  const terminals = (
    <Split
      direction="column"
      storageKey={`agentmob:split:${session.id}:terminals`}
      defaultRatio={0.66}
      collapseSecond={shellCollapsed}
      testId="split-terminals"
      first={<TerminalPane sessionId={session.id} pane="agent" onLink={onLink} />}
      second={<TerminalPane sessionId={session.id} pane="shell" onLink={onLink} />}
    />
  );

  const preview = <PreviewPane sessionId={session.id} port={session.port} link={link} />;

  return (
    <section
      className={`tile${maximized ? " tile-maximized" : ""}`}
      data-testid="tile"
      data-session-id={session.id}
      data-branch={session.branch}
      onFocusCapture={onFocus}
      onMouseDownCapture={onFocus}
    >
      <header
        className="tile-header"
        data-testid="tile-header"
        title={`${name} — ${whereLabel(session)}: ${session.worktreePath}\nDrag the header to move the tile.`}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_MIME, session.id);
          e.dataTransfer.effectAllowed = "move";
          // Re-render after the drag has started: changing the DOM inside dragstart
          // can cancel the drag in Chromium.
          window.setTimeout(onDragStart, 0);
        }}
        onDragEnd={onDragEnd}
      >
        <span className={`status-dot status-${status}${seen ? " status-seen" : ""}`} data-testid="tile-status" data-status={status} data-seen={seen} />
        <span className="tile-title" data-testid="tile-title">
          <span className="tile-name">{name}</span>
          <span className="tile-agent"> · {AGENT_LABELS[session.agent]}</span>
          {name !== session.branch && <span className="tile-branch"> · ⎇ {session.branch}</span>}
        </span>
        <span className="tile-actions">
          {LAUNCHABLE_AGENTS.map((a) => (
            <button
              key={a}
              type="button"
              className="chip"
              title={`Type "${a}" into the agent pane`}
              onClick={() => void launch(a)}
              data-testid={`preset-${a}`}
            >
              {SHORT[a]}
            </button>
          ))}
          <span className="tile-sep" />
          <button type="button" className={`chip${shellCollapsed ? "" : " chip-on"}`} onClick={() => setShellCollapsed((v) => !v)} title="Show/hide the shell pane" data-testid="toggle-shell">
            Shell
          </button>
          <button type="button" className={`chip${previewCollapsed ? "" : " chip-on"}`} onClick={() => setPreviewCollapsed((v) => !v)} title="Show/hide the preview pane" data-testid="toggle-preview">
            Preview
          </button>
          <button type="button" className="chip" onClick={onToggleMaximize} title="Maximise / restore (⌘↵)" data-testid="maximize">
            {maximized ? "⤡" : "⤢"}
          </button>
          <span className="tile-port">:{session.port}</span>
        </span>
      </header>
      {error && <div className="tile-error">{error}</div>}
      <div className="tile-body">
        <Split
          direction="row"
          storageKey={`agentmob:split:${session.id}:preview`}
          defaultRatio={0.5}
          collapseSecond={previewCollapsed}
          testId="split-preview"
          first={terminals}
          second={preview}
        />
      </div>
    </section>
  );
}
