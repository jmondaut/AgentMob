import { useState } from "react";
import { AGENT_LABELS, LAUNCHABLE_AGENTS, type AgentStatus, type Session } from "@shared/types";
import { Split } from "./Split";
import { TerminalPane } from "./TerminalPane";

interface Props {
  readonly session: Session;
  readonly status: AgentStatus;
  readonly maximized: boolean;
  readonly onFocus: () => void;
  readonly onToggleMaximize: () => void;
}

const SHORT: Record<(typeof LAUNCHABLE_AGENTS)[number], string> = { claude: "Claude", copilot: "Copilot", codex: "Codex" };

/** One session: header, agent pane above shell pane on the left, preview on the right. */
export function Tile({ session, status, maximized, onFocus, onToggleMaximize }: Props) {
  const [shellCollapsed, setShellCollapsed] = useState(false);
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const [error, setError] = useState("");
  const title = `Session ${session.slot + 1} – ${AGENT_LABELS[session.agent]} – ${session.branch}`;

  const launch = async (agent: (typeof LAUNCHABLE_AGENTS)[number]) => {
    setError("");
    const res = await window.agentmob.sessions.launch(session.id, agent);
    if (!res.ok) setError(res.error);
  };

  const terminals = (
    <Split
      direction="column"
      storageKey={`agentmob:split:${session.id}:terminals`}
      defaultRatio={0.66}
      collapseSecond={shellCollapsed}
      testId="split-terminals"
      first={<TerminalPane sessionId={session.id} pane="agent" />}
      second={<TerminalPane sessionId={session.id} pane="shell" />}
    />
  );

  const preview = (
    <div className="tile-preview" data-testid="preview-placeholder">
      <div className="preview-tabs">
        <span className="preview-tab">Diff</span>
        <span className="preview-tab">Preview</span>
      </div>
      <div className="preview-empty">Diff and preview arrive in later iterations.</div>
    </div>
  );

  return (
    <section
      className={`tile${maximized ? " tile-maximized" : ""}`}
      data-testid="tile"
      data-session-id={session.id}
      onFocusCapture={onFocus}
      onMouseDownCapture={onFocus}
    >
      <header className="tile-header" data-testid="tile-header" title={session.worktreePath}>
        <span className={`status-dot status-${status}`} data-testid="tile-status" data-status={status} />
        <span className="tile-title">{title}</span>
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
