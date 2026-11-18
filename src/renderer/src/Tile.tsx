import { AGENT_LABELS, type Session } from "@shared/types";
import { TerminalPane } from "./TerminalPane";

/** One session: header, agent pane above shell pane on the left, preview on the right. */
export function Tile({ session }: { readonly session: Session }) {
  const title = `Session ${session.slot + 1} – ${AGENT_LABELS[session.agent]} – ${session.branch}`;
  return (
    <section className="tile" data-testid="tile" data-session-id={session.id}>
      <header className="tile-header" data-testid="tile-header" title={session.worktreePath}>
        <span className="tile-title">{title}</span>
        <span className="tile-port">:{session.port}</span>
      </header>
      <div className="tile-body">
        <div className="tile-terminals">
          <TerminalPane sessionId={session.id} pane="agent" />
          <TerminalPane sessionId={session.id} pane="shell" />
        </div>
        <div className="tile-preview" data-testid="preview-placeholder">
          <div className="preview-tabs">
            <span className="preview-tab">Diff</span>
            <span className="preview-tab">Preview</span>
          </div>
          <div className="preview-empty">Diff and preview arrive in later iterations.</div>
        </div>
      </div>
    </section>
  );
}
