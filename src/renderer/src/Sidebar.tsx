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
}

/** Repos and their sessions: status dot, name, agent, branch, eye toggle (SPEC §3). */
export function Sidebar({ state, statuses, loaded, notice, pageOf, onAddRepo, onNewSession, onSelect, onToggleVisible }: Props) {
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
