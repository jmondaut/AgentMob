import { useEffect } from "react";

/** "How sessions and worktrees work" — for people new to git worktrees. */
export function HelpDialog({ onClose }: { readonly onClose: () => void }) {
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

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div className="dialog dialog-wide help" role="dialog" data-testid="help-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <h2>How sessions and worktrees work</h2>
        <p>
          Every <strong>session</strong> is one agent at work: a terminal for the agent, a shell for you, and a diff /
          preview of what it does. Each session works in <strong>its own folder</strong>, so two agents never edit the same
          files.
        </p>

        <div className="help-diagram" aria-label="Diagram: one repository, several folders">
          <div className="help-repo">
            <div className="help-box help-main">
              <strong>demo/</strong>
              <span>repo folder · branch main</span>
            </div>
            <div className="help-arrow">git worktree add →</div>
            <div className="help-stack">
              <div className="help-box">
                <strong>demo-worktrees/feat-login/</strong>
                <span>branch feat/login · Claude</span>
              </div>
              <div className="help-box">
                <strong>demo-worktrees/fix-api/</strong>
                <span>branch fix/api · Copilot</span>
              </div>
            </div>
          </div>
          <div className="help-shared">One repository underneath: commits, branches and stashes are shared by every folder.</div>
        </div>

        <dl className="help-terms">
          <dt>Worktree</dt>
          <dd>
            A second (third…) checkout of the same repository in another folder, on another branch. Making one is fast and
            doesn't copy the history. A branch can be checked out in only one folder at a time.
          </dd>
          <dt>New session → New branch</dt>
          <dd>Creates the branch from the repo's current commit and a folder for it next to the repo.</dd>
          <dt>New session → Existing branch</dt>
          <dd>Makes a folder for a branch you already have (one that isn't open in another folder).</dd>
          <dt>Repo folder</dt>
          <dd>Your original checkout. It shows up as a session too; it can be stopped but never deleted from here.</dd>
          <dt>Getting the work back into main</dt>
          <dd>
            Commits made in a worktree are already in the repository. Merge the branch (<code>git merge feat/login</code> in
            the repo folder) or push it and open a pull request (<code>gh pr create</code> in the session's shell).
          </dd>
          <dt>Hide, stop, delete</dt>
          <dd>
            <strong>Hide</strong> (the eye) only takes the tile off the screen; everything keeps running.{" "}
            <strong>Stop agent &amp; shell</strong> ends the programs; the folder stays. <strong>Delete session</strong> removes
            the folder, after showing what would be lost; your changes go to <code>git stash</code> and the branch stays unless
            you ask.
          </dd>
        </dl>

        <div className="dialog-actions">
          <button type="button" className="primary" onClick={onClose} autoFocus data-testid="help-close">
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
