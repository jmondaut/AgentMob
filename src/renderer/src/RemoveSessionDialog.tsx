import { useEffect, useState, type ReactNode } from "react";
import { displayName } from "@shared/names";
import { removalSummary } from "@shared/removalSummary";
import type { RemovalCheck, RemoveOutcome, Session } from "@shared/types";

export type RemoveMode = "end" | "remove";

interface Props {
  readonly session: Session;
  readonly mode: RemoveMode;
  readonly onClose: () => void;
}

/**
 * End or remove a session (SPEC §5). Shows what git says is at stake before anything
 * happens; main re-checks before acting. Defaults lose nothing.
 */
export function RemoveSessionDialog({ session, mode, onClose }: Props) {
  const [check, setCheck] = useState<RemovalCheck | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<RemoveOutcome | null>(null);
  const [opts, setOpts] = useState({
    removeWorktree: true,
    stash: true,
    ignoredAcknowledged: false,
    deleteBranch: false,
    clearPreview: false,
    saveHistory: true,
  });
  const set = (k: keyof typeof opts) => (v: boolean) => setOpts((o) => ({ ...o, [k]: v }));

  useEffect(() => {
    if (mode !== "remove") return;
    let live = true;
    void window.agentmob.sessions.removalCheck(session.id).then((res) => {
      if (!live) return;
      if (res.ok) {
        setCheck(res.value);
        if (res.value.isMain || res.value.locked || !res.value.listed) setOpts((o) => ({ ...o, removeWorktree: false }));
      } else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [session.id, mode]);

  // Escape closes it wherever focus is (a terminal may still hold it).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, busy]);

  const dirty = !!check && check.changedCount + check.untrackedCount > 0;
  const removable = !!check && !check.isMain && !check.locked && check.listed;
  const blocker = (() => {
    if (mode === "end" || !check) return null;
    if (opts.removeWorktree && dirty && !opts.stash) return "Uncommitted or untracked files: stash them, or keep the worktree.";
    if (opts.removeWorktree && check.ignoredCount > 0 && !opts.ignoredAcknowledged) return "Confirm the ignored files below may be deleted.";
    return null;
  })();

  const submit = async () => {
    setBusy(true);
    setError("");
    const res =
      mode === "end"
        ? await window.agentmob.sessions.end(session.id, opts.saveHistory)
        : await window.agentmob.sessions.remove({
            sessionId: session.id,
            ...opts,
            stash: opts.removeWorktree && dirty && opts.stash,
            ignoredSeen: check?.ignoredCount ?? 0,
            deleteBranch: opts.removeWorktree && opts.deleteBranch,
          });
    setBusy(false);
    if (res.ok) setOutcome(res.value);
    else setError(res.error);
  };

  const name = displayName(session);
  const title = mode === "end" ? `Stop the agent & shell of ${name}?` : `Delete the session ${name}?`;
  const summary = removalSummary(mode, check, { ...opts, deleteBranch: opts.removeWorktree && opts.deleteBranch }, {
    folder: session.worktreePath,
    branch: session.branch,
  });
  const deleting = mode === "remove" && removable && opts.removeWorktree;
  return (
    <div className="dialog-backdrop" onMouseDown={() => !busy && onClose()}>
      <div
        className="dialog dialog-wide"
        role="dialog"
        data-testid="remove-dialog"
        data-mode={mode}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>

        {outcome ? (
          <>
            <ul className="removal-done" data-testid="removal-done">
              {outcome.done.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {outcome.problem && (
              <p className="dialog-error" data-testid="removal-problem">
                {outcome.problem}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="primary" onClick={onClose} autoFocus data-testid="removal-close">
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            {mode === "end" ? (
              <p className="dialog-text mono">{session.worktreePath}</p>
            ) : !check ? (
              !error && <p className="dialog-text">Checking the worktree…</p>
            ) : (
              <>
                <p className="dialog-text mono">{check.worktreePath}</p>
                {!removable && (
                  <p className="dialog-text" data-testid="not-removable">
                    {check.isMain
                      ? "This is the repository's own folder: it can be stopped, never deleted from here."
                      : check.locked
                        ? "This worktree is locked (git worktree lock): unlock it to delete it."
                        : "git doesn't list this folder as a worktree any more: it can only be stopped."}
                  </p>
                )}
                <Facts check={check} />
                <FileList title="Uncommitted changes" items={check.changed} count={check.changedCount} testId="list-changed" />
                <FileList title="Untracked files" items={check.untracked} count={check.untrackedCount} testId="list-untracked" />
                <FileList
                  title="Ignored files the worktree removal deletes (not stashed)"
                  items={check.ignored}
                  count={check.ignoredCount}
                  testId="list-ignored"
                  warn
                />
              </>
            )}

            <div className="removal-options">
              <Check label="Save the terminal history to a file first" value={opts.saveHistory} onChange={set("saveHistory")} testId="opt-history" />
              {mode === "remove" && check && (
                <>
                  <Check
                    label="Delete the folder (the worktree)"
                    value={opts.removeWorktree}
                    onChange={set("removeWorktree")}
                    disabled={!removable}
                    testId="opt-worktree"
                  />
                  {opts.removeWorktree && dirty && (
                    <Check label="Stash the uncommitted and untracked changes first (kept in git stash)" value={opts.stash} onChange={set("stash")} testId="opt-stash" indent />
                  )}
                  {opts.removeWorktree && check.ignoredCount > 0 && (
                    <Check
                      label={`I've saved what I need from the ${check.ignoredCount} ignored item(s) above`}
                      value={opts.ignoredAcknowledged}
                      onChange={set("ignoredAcknowledged")}
                      testId="opt-ignored"
                      indent
                    />
                  )}
                  <Check
                    label={check.branch ? `Delete the branch ${check.branch} (only if it's merged — git refuses otherwise)` : "Delete the branch (detached HEAD: none)"}
                    value={opts.deleteBranch && opts.removeWorktree}
                    onChange={set("deleteBranch")}
                    disabled={!removable || !opts.removeWorktree || !check.branch}
                    testId="opt-branch"
                  />
                  <Check label="Clear the preview's cookies and storage" value={opts.clearPreview} onChange={set("clearPreview")} testId="opt-preview" />
                </>
              )}
            </div>

            {(mode === "end" || check) && (
              <div className="removal-summary" data-testid="removal-summary">
                <div>
                  <div className="removal-summary-title">What happens</div>
                  <ul data-testid="summary-happens">
                    {summary.happens.map((h) => (
                      <li key={h} className={h.startsWith("Deletes") || h.startsWith("Clears") ? "gone" : ""}>
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="removal-summary-title">What's kept</div>
                  <ul data-testid="summary-kept">
                    {summary.kept.map((k) => (
                      <li key={k}>{k}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {(error || blocker) && (
              <p className="dialog-error" data-testid="removal-blocker">
                {error || blocker}
              </p>
            )}

            <div className="dialog-actions">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className={deleting ? "danger" : "primary"}
                disabled={busy || !!blocker || (mode === "remove" && !check)}
                onClick={() => void submit()}
                data-testid="removal-confirm"
              >
                {busy ? "Working…" : deleting ? "Delete session" : "Stop agent & shell"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Facts({ check }: { check: RemovalCheck }) {
  const facts: ReactNode[] = [];
  if (check.branch && check.base && check.notOnBase !== null) {
    facts.push(
      check.notOnBase === 0
        ? `Branch ${check.branch}: everything is on ${check.base}.`
        : `Branch ${check.branch}: ${check.notOnBase} commit(s) not on ${check.base}.`,
    );
  }
  if (check.upstream) {
    facts.push(check.notPushed ? `${check.notPushed} commit(s) not pushed to ${check.upstream}.` : `Pushed to ${check.upstream}.`);
  } else if (check.branch) {
    facts.push("No upstream: the branch isn't pushed anywhere.");
  }
  if (check.changedCount + check.untrackedCount + check.ignoredCount === 0) facts.push("No uncommitted, untracked or ignored files.");
  return (
    <ul className="removal-facts" data-testid="removal-facts">
      {facts.map((f, i) => (
        <li key={i}>{f}</li>
      ))}
    </ul>
  );
}

function FileList({ title, items, count, testId, warn }: { title: string; items: readonly string[]; count: number; testId: string; warn?: boolean }) {
  if (count === 0) return null;
  return (
    <div className={`removal-list${warn ? " removal-list-warn" : ""}`} data-testid={testId}>
      <div className="removal-list-title">
        {title} ({count})
      </div>
      <ul>
        {items.map((p) => (
          <li key={p} className="mono">
            {p}
          </li>
        ))}
        {count > items.length && <li>… and {count - items.length} more</li>}
      </ul>
    </div>
  );
}

function Check({
  label,
  value,
  onChange,
  disabled,
  testId,
  indent,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  testId: string;
  indent?: boolean;
}) {
  return (
    <label className={`removal-check${indent ? " indent" : ""}${disabled ? " disabled" : ""}`}>
      <input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      {label}
    </label>
  );
}
