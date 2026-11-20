import { useEffect, useState, type FormEvent } from "react";
import type { AgentConfig, AgentKind, BranchInfo, Repo, Session } from "@shared/types";
import { agentLabel, SHELL_AGENT } from "@shared/agents";
import { displayName, whereLabel } from "@shared/names";

interface Props {
  readonly repo: Repo;
  readonly sessions: readonly Session[];
  readonly agents: readonly AgentConfig[];
  readonly onClose: () => void;
  /** Opens a session that already exists (its folder is there already). */
  readonly onOpen: (session: Session) => void;
  /** Something to tell after the dialog closed (the agent didn't start). */
  readonly onNotice: (message: string) => void;
}

type Mode = "new-branch" | "existing-branch";

/**
 * A new session = a new folder (git worktree) for a new or an existing branch.
 * Folders that already exist are already sessions: they're listed to open instead.
 */
export function NewSessionDialog({ repo, sessions, agents, onClose, onOpen, onNotice }: Props) {
  const [mode, setMode] = useState<Mode>("new-branch");
  const [branch, setBranch] = useState("");
  const [existing, setExisting] = useState("");
  const [agent, setAgent] = useState<AgentKind>(agents[0]?.id ?? SHELL_AGENT);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [start, setStart] = useState("");
  const [update, setUpdate] = useState(true);
  const [folder, setFolder] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const free = branches.filter((b) => b.checkedOutAt === null);
  const chosen = mode === "new-branch" ? branch.trim() : existing || free[0]?.name || "";
  // New branches start from the repo's default branch (main/master…) unless the user picks another.
  const startFrom = start || branches.find((b) => b.isDefault)?.name || branches[0]?.name || "";
  const mine = sessions.filter((s) => s.repoPath === repo.path);

  useEffect(() => {
    let live = true;
    void window.agentmob.repos.branches(repo.path).then((res) => {
      if (!live) return;
      if (res.ok) setBranches(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [repo.path]);

  // Show the folder that will be created, as the user types.
  useEffect(() => {
    let live = true;
    if (!chosen) return;
    void window.agentmob.repos.worktreePathFor(repo.path, chosen).then((p) => live && setFolder(p));
    return () => {
      live = false;
    };
  }, [repo.path, chosen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const taken = mode === "new-branch" && branches.some((b) => b.name === chosen);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await window.agentmob.sessions.create(
      mode === "new-branch"
        ? { kind: mode, repoPath: repo.path, branch: chosen, agent, ...(startFrom ? { startPoint: startFrom, update } : {}) }
        : { kind: mode, repoPath: repo.path, branch: chosen, agent },
    );
    if (!res.ok) {
      setBusy(false);
      setError(res.error);
      return;
    }
    // The chosen agent starts right away, like its preset button in the tile header.
    if (agent !== SHELL_AGENT) {
      const launched = await window.agentmob.sessions.launch(res.value.id, agent);
      if (!launched.ok) onNotice(`${agentLabel(agents, agent)} didn't start in ${res.value.branch}: ${launched.error}`);
    }
    setBusy(false);
    onClose();
  };

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <form className="dialog dialog-wide" data-testid="new-session-dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)}>
        <h2>New session in {repo.name}</h2>
        <p className="dialog-text">
          A session gets <strong>its own folder</strong> (a git worktree) on <strong>its own branch</strong>, so its agent never
          touches the files of another session. All folders share one repository: commits made in one are visible from the
          others.
        </p>

        <div className="dialog-modes" role="radiogroup" aria-label="Branch">
          <label>
            <input type="radio" name="mode" checked={mode === "new-branch"} onChange={() => setMode("new-branch")} data-testid="mode-new-branch" />
            New branch
          </label>
          <label title={free.length === 0 ? "Every branch is already open in a folder" : undefined}>
            <input
              type="radio"
              name="mode"
              checked={mode === "existing-branch"}
              onChange={() => setMode("existing-branch")}
              disabled={free.length === 0}
              data-testid="mode-existing-branch"
            />
            Existing branch{free.length === 0 ? " (none free)" : ""}
          </label>
        </div>

        {mode === "new-branch" ? (
          <label className="field">
            Branch name
            <input autoFocus value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="feat/my-change" data-testid="branch-input" />
          </label>
        ) : (
          <label className="field">
            Branch (not open in any folder yet)
            <select value={chosen} onChange={(e) => setExisting(e.target.value)} data-testid="branch-select">
              {free.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {mode === "new-branch" && branches.length > 0 && (
          <>
            <label className="field">
              Start from
              <select value={startFrom} onChange={(e) => setStart(e.target.value)} data-testid="start-select">
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                    {b.isDefault ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="checkbox-field">
              <input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} data-testid="update-check" />
              Update <strong>{startFrom}</strong> from the remote first (fetch + fast-forward)
            </label>
          </>
        )}

        {chosen && !taken && (
          <p className="dialog-text" data-testid="folder-preview">
            {mode === "new-branch" ? (
              <>
                Creates the branch <strong>{chosen}</strong> from <strong>{startFrom || "the repo's current commit"}</strong>, in a new folder:
              </>
            ) : (
              <>
                Checks out <strong>{chosen}</strong> in a new folder:
              </>
            )}
            <br />
            <span className="mono">{folder}</span>
          </p>
        )}
        {taken && (
          <p className="dialog-error" data-testid="branch-taken">
            {chosen} already exists — choose it under "Existing branch" (or open its folder below).
          </p>
        )}

        <label className="field">
          Agent
          <select value={agent} onChange={(e) => setAgent(e.target.value)} data-testid="agent-select">
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            <option value={SHELL_AGENT}>Shell (no agent)</option>
          </select>
        </label>

        {mine.length > 0 && (
          <div className="existing-folders" data-testid="existing-folders">
            <div className="removal-list-title">Already have a folder? It's already a session:</div>
            <ul>
              {mine.map((s) => (
                <li key={s.id} data-testid="existing-folder" data-branch={s.branch}>
                  <span>
                    <strong>{displayName(s)}</strong> <span className="muted">· {whereLabel(s)}</span>
                  </span>
                  {s.visible ? (
                    <span className="muted">open</span>
                  ) : (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => {
                        onOpen(s);
                        onClose();
                      }}
                      data-testid="open-existing"
                    >
                      Open
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p className="dialog-error" data-testid="dialog-error">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !chosen || taken} data-testid="create-session">
            {busy ? "Creating…" : "Create session"}
          </button>
        </div>
      </form>
    </div>
  );
}
