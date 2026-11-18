import { useEffect, useState } from "react";
import { AGENT_LABELS, type AgentStatus, type AppState, type Repo, type Session, type StatusMap } from "@shared/types";
import { attentionOrder } from "@shared/attention";
import { HookBanner } from "./HookBanner";

const STATUS_LABEL: Record<AgentStatus, string> = {
  busy: "Busy",
  waiting: "Waiting for input",
  idle: "Idle",
  unknown: "Status unknown",
};

interface Props {
  readonly state: AppState;
  readonly statuses: StatusMap;
  readonly loaded: boolean;
  readonly notice: string;
  /** Page of an open session when there are several pages, else null. */
  readonly pageOf: (sessionId: string) => number | null;
  readonly onAddRepo: () => void;
  readonly onNewSession: (repo: Repo) => void;
  readonly onSelect: (session: Session) => void;
  readonly onToggleVisible: (session: Session) => void;
  readonly onEnd: (session: Session) => void;
  readonly onRemove: (session: Session) => void;
}

/** Repos and their sessions: status dot, name, agent, branch, eye toggle (SPEC §3). */
export function Sidebar({ state, statuses, loaded, notice, pageOf, onAddRepo, onNewSession, onSelect, onToggleVisible, onEnd, onRemove }: Props) {
  const [menuFor, setMenuFor] = useState<string | null>(null);
  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menuFor]);
  const statusOf = (s: Session): AgentStatus => statuses[s.id] ?? "unknown";
  const sessions = attentionOrder(state.sessions, statusOf);
  const needsHook = state.sessions.some((s) => s.agent === "claude");
  return (
    <aside className="sidebar" data-testid="sidebar">
      <div className="brand">AgentMob</div>
      <button type="button" className="sidebar-button" onClick={onAddRepo} data-testid="add-repo">
        + Add repo
      </button>
      {notice && <p className="sidebar-notice">{notice}</p>}
      <HookBanner needed={needsHook} />

      {state.repos.map((repo) => (
        <div className="repo" key={repo.path} data-testid="repo" data-repo={repo.name}>
          <div className="repo-row">
            <span className="repo-name" title={repo.path}>
              {repo.name}
            </span>
            <button type="button" className="link-button" onClick={() => onNewSession(repo)} data-testid="new-session">
              + Session
            </button>
          </div>
          {sessions
            .filter((s) => s.repoPath === repo.path)
            .map((s) => (
              <div
                className={`session-row${s.visible ? "" : " session-hidden"}${statusOf(s) === "waiting" ? " session-waiting" : ""}`}
                key={s.id}
                data-testid="session-row"
                data-session-id={s.id}
                data-branch={s.branch}
                data-visible={s.visible}
                data-status={statusOf(s)}
                onClick={() => onSelect(s)}
              >
                <span className={`status-dot status-${statusOf(s)}`} title={STATUS_LABEL[statusOf(s)]} data-testid="status-dot" />
                <span className="session-name">Session {s.slot + 1}</span>
                <span className="session-agent">
                  {pageOf(s.id) !== null && (
                    <span className="page-badge" title="Page" data-testid="page-badge">
                      p{(pageOf(s.id) ?? 0) + 1}
                    </span>
                  )}
                  {AGENT_LABELS[s.agent]}
                </span>
                <span className="session-controls">
                <button
                  type="button"
                  className="row-menu-button"
                  title="End or remove…"
                  aria-haspopup="menu"
                  aria-expanded={menuFor === s.id}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuFor((m) => (m === s.id ? null : s.id));
                  }}
                  data-testid="row-menu"
                >
                  ⋯
                </button>
                <button
                  type="button"
                  className={`eye${s.visible ? " eye-on" : ""}`}
                  aria-pressed={s.visible}
                  title={s.visible ? "Hide (keeps running)" : "Show"}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleVisible(s);
                  }}
                  data-testid="eye-toggle"
                >
                  {s.visible ? "◉" : "○"}
                </button>
                </span>
                {menuFor === s.id && (
                  <div className="row-menu" role="menu" data-testid="row-menu-popup" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuFor(null);
                        onEnd(s);
                      }}
                      data-testid="menu-end"
                    >
                      End session…
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuFor(null);
                        onRemove(s);
                      }}
                      data-testid="menu-remove"
                    >
                      Remove session…
                    </button>
                  </div>
                )}
                <span className="session-branch" title={s.worktreePath}>
                  {s.branch}
                </span>
              </div>
            ))}
        </div>
      ))}

      {loaded && state.repos.length === 0 && <p className="empty">No repos yet. Add one to start a session.</p>}
    </aside>
  );
}
