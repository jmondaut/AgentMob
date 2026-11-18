export function App() {
  const { versions } = window.agentmob;
  return (
    <div className="app" data-testid="app-root">
      <aside className="sidebar" data-testid="sidebar">
        <div className="brand">AgentMob</div>
        <p className="empty">No sessions yet.</p>
      </aside>
      <main className="grid" data-testid="grid" />
      <footer className="statusbar" data-testid="statusbar">
        AgentMob {versions.app} · Electron {versions.electron}
      </footer>
    </div>
  );
}
