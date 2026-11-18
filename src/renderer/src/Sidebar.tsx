import { AGENT_LABELS, type AppState, type Repo, type Session } from "@shared/types";

interface Props {
  readonly state: AppState;
  readonly loaded: boolean;
  readonly notice: string;
  readonly onAddRepo: () => void;
  readonly onNewSession: (repo: Repo) => void;
  readonly onSelect: (session: Session) => void;
  readonly onToggleVisible: (session: Session) => void;
}

/** Repos and their sessions: status dot, name, agent, branch, eye toggle (SPEC §3). */
export function Sidebar({ state, loaded, notice, onAddRepo, onNewSession, onSelect, onToggleVisible }: Props) {
  const sessions = [...state.sessions].sort((a, b) => a.slot - b.slot);
  return (
    <aside className="sidebar" data-testid="sidebar">
      <div className="brand">AgentMob</div>
      <button type="button" className="sidebar-button" onClick={onAddRepo} data-testid="add-repo">
        + Add repo
      </button>
      {notice && <p className="sidebar-notice">{notice}</p>}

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
                className={`session-row${s.visible ? "" : " session-hidden"}`}
                key={s.id}
                data-testid="session-row"
                data-session-id={s.id}
                data-branch={s.branch}
                data-visible={s.visible}
                onClick={() => onSelect(s)}
              >
                <span className="status-dot status-unknown" title="Status: unknown" />
                <span className="session-name">Session {s.slot + 1}</span>
                <span className="session-agent">{AGENT_LABELS[s.agent]}</span>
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
