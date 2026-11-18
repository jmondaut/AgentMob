import { useEffect, useState, type FormEvent } from "react";
import { AGENT_LABELS, type AgentKind, type Repo, type Session, type Worktree } from "@shared/types";

interface Props {
  readonly repo: Repo;
  readonly sessions: readonly Session[];
  readonly onClose: () => void;
}

type Mode = "new-branch" | "existing";

/** Create a session on a new branch (new worktree) or on an existing worktree. */
export function NewSessionDialog({ repo, sessions, onClose }: Props) {
  const [mode, setMode] = useState<Mode>("new-branch");
  const [branch, setBranch] = useState("");
  const [agent, setAgent] = useState<AgentKind>("claude");
  const [worktrees, setWorktrees] = useState<Worktree[]>([]);
  const [worktreePath, setWorktreePath] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Every worktree already has a (maybe hidden) session; adopting one shows it.
  const taken = new Set(sessions.filter((s) => s.visible).map((s) => s.worktreePath));
  const free = worktrees.filter((w) => !w.bare && !taken.has(w.path));

  useEffect(() => {
    let live = true;
    void window.agentmob.repos.worktrees(repo.path).then((res) => {
      if (!live) return;
      if (res.ok) setWorktrees(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [repo.path]);

  const selectedPath = worktreePath || free[0]?.path || "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res =
      mode === "new-branch"
        ? await window.agentmob.sessions.create({ kind: "new-branch", repoPath: repo.path, branch: branch.trim(), agent })
        : await window.agentmob.sessions.create({ kind: "existing", repoPath: repo.path, worktreePath: selectedPath, agent });
    setBusy(false);
    if (res.ok) onClose();
    else setError(res.error);
  };

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <form
        className="dialog"
        data-testid="new-session-dialog"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => void submit(e)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <h2>New session in {repo.name}</h2>

        <div className="dialog-modes" role="radiogroup">
          <label>
            <input type="radio" checked={mode === "new-branch"} onChange={() => setMode("new-branch")} data-testid="mode-new-branch" />
            New branch
          </label>
          <label>
            <input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} data-testid="mode-existing" disabled={free.length === 0} />
            Existing worktree
          </label>
        </div>

        {mode === "new-branch" ? (
          <label className="field">
            Branch
            <input
              autoFocus
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="feat/my-change"
              data-testid="branch-input"
            />
          </label>
        ) : (
          <label className="field">
            Worktree
            <select value={selectedPath} onChange={(e) => setWorktreePath(e.target.value)} data-testid="worktree-select">
              {free.map((w) => (
                <option key={w.path} value={w.path}>
                  {w.branch ?? "detached"} — {w.path}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="field">
          Agent
          <select value={agent} onChange={(e) => setAgent(e.target.value as AgentKind)} data-testid="agent-select">
            {(Object.keys(AGENT_LABELS) as AgentKind[]).map((a) => (
              <option key={a} value={a}>
                {AGENT_LABELS[a]}
              </option>
            ))}
          </select>
        </label>

        {error && (
          <p className="dialog-error" data-testid="dialog-error">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || (mode === "new-branch" ? branch.trim() === "" : !selectedPath)}
            data-testid="create-session"
          >
            {busy ? "Creating…" : "Create session"}
          </button>
        </div>
      </form>
    </div>
  );
}
