import { useState } from "react";
import { AGENT_LABELS, type Repo } from "@shared/types";
import { gridShape, MAX_VISIBLE_TILES } from "@shared/layout";
import { NewSessionDialog } from "./NewSessionDialog";
import { Tile } from "./Tile";
import { useAppState } from "./useAppState";

export function App() {
  const { versions } = window.agentmob;
  const { state, loaded } = useAppState();
  const [dialogRepo, setDialogRepo] = useState<Repo | null>(null);
  const [notice, setNotice] = useState("");

  const sessions = [...state.sessions].sort((a, b) => a.slot - b.slot);
  const visible = sessions.filter((s) => s.visible).slice(0, MAX_VISIBLE_TILES);
  const shape = gridShape(visible.length);

  const addRepo = async () => {
    setNotice("");
    const res = await window.agentmob.repos.add();
    if (res && !res.ok) setNotice(res.error);
  };

  return (
    <div className="app" data-testid="app-root">
      <aside className="sidebar" data-testid="sidebar">
        <div className="brand">AgentMob</div>
        <button type="button" className="sidebar-button" onClick={() => void addRepo()} data-testid="add-repo">
          + Add repo
        </button>
        {notice && <p className="sidebar-notice">{notice}</p>}

        {state.repos.map((repo) => (
          <div className="repo" key={repo.path} data-testid="repo" data-repo={repo.name}>
            <div className="repo-row">
              <span className="repo-name" title={repo.path}>
                {repo.name}
              </span>
              <button type="button" className="link-button" onClick={() => setDialogRepo(repo)} data-testid="new-session">
                + Session
              </button>
            </div>
            {sessions
              .filter((s) => s.repoPath === repo.path)
              .map((s) => (
                <div className="session-row" key={s.id} data-testid="session-row" data-session-id={s.id}>
                  <span className="session-name">Session {s.slot + 1}</span>
                  <span className="session-agent">{AGENT_LABELS[s.agent]}</span>
                  <span className="session-branch" title={s.worktreePath}>
                    {s.branch}
                  </span>
                </div>
              ))}
          </div>
        ))}

        {loaded && state.repos.length === 0 && <p className="empty">No repos yet. Add one to start a session.</p>}
      </aside>

      <main
        className="grid"
        data-testid="grid"
        style={{
          gridTemplateColumns: `repeat(${shape.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${shape.rows}, minmax(0, 1fr))`,
        }}
      >
        {visible.map((s) => (
          <Tile key={s.id} session={s} />
        ))}
        {loaded && visible.length === 0 && <div className="grid-empty">No visible sessions.</div>}
      </main>

      <footer className="statusbar" data-testid="statusbar">
        AgentMob {versions.app} · Electron {versions.electron}
      </footer>

      {dialogRepo && <NewSessionDialog repo={dialogRepo} sessions={state.sessions} onClose={() => setDialogRepo(null)} />}
    </div>
  );
}
