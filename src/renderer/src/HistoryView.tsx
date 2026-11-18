import { useEffect, useRef, useState } from "react";
import type { CommitDetail, CommitLog, FileDiff } from "@shared/types";
import { timeAgo } from "@shared/time";
import { STATUS_MARK } from "./DiffView";
import { useMonacoDiff } from "./useMonacoDiff";

/**
 * History tab (SPEC §6): the session's commits, newest first; click one for its
 * message and the files it changed, each as a diff against its first parent. Read-only.
 */
export function HistoryView({ sessionId, active }: { readonly sessionId: string; readonly active: boolean }) {
  const [log, setLog] = useState<CommitLog | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [file, setFile] = useState<FileDiff | null>(null);
  /** Bumped whenever the worktree's git state changes (pushed by the Diff tab's watcher). */
  const [changes, setChanges] = useState(0);
  /** When the list was loaded: "5 min ago" is relative to that. */
  const [now, setNow] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const api = window.agentmob.history;

  useEffect(() => window.agentmob.diff.onChanged((id) => id === sessionId && setChanges((c) => c + 1)), [sessionId]);

  // Load whenever the tab is shown, and on every change while it is (a commit, a checkout…).
  useEffect(() => {
    if (!active) return;
    let live = true;
    void api.log(sessionId).then((res) => {
      if (!live) return;
      if (res.ok) {
        setLog(res.value);
        setNow(Date.now());
        setError("");
      } else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [active, changes, sessionId, api]);

  const commits = log?.commits ?? [];
  const current = selected && commits.some((c) => c.hash === selected) ? selected : (commits[0]?.hash ?? null);

  useEffect(() => {
    if (!current) return;
    let live = true;
    void api.commit(sessionId, current).then((res) => {
      if (!live) return;
      if (res.ok) setDetail(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [sessionId, current, api]);

  const shownDetail = detail && detail.hash === current ? detail : null;
  const files = shownDetail?.files ?? [];
  const currentPath = path && files.some((f) => f.path === path) ? path : (files[0]?.path ?? null);

  useEffect(() => {
    if (!current || !currentPath) return;
    let live = true;
    void api.file(sessionId, current, currentPath).then((res) => {
      if (!live) return;
      if (res.ok) setFile(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [sessionId, current, currentPath, api]);

  const shown = shownDetail && file && file.path === currentPath ? file : null;
  useMonacoDiff(host, shown);

  const mineCount = commits.filter((c) => c.mine).length;
  const firstNotMine = mineCount > 0 ? commits.findIndex((c) => !c.mine) : -1;

  return (
    <div className="history-view" data-testid="history-view" hidden={!active}>
      <div className="history-commits" data-testid="history-commits">
        <div className="diff-base" data-testid="history-summary" title={log ? summaryHint(log) : "Loading…"}>
          {log ? summaryText(log, mineCount) : "…"}
        </div>
        {commits.map((c, i) => (
          <div key={c.hash}>
            {i === firstNotMine && log && (
              <div className="history-divider" data-testid="history-divider">
                {log.scope === "unpushed" ? `pushed to ${log.base}` : `${log.base} and earlier`}
              </div>
            )}
            <button
              type="button"
              className={`history-commit${c.mine ? " history-mine" : ""}${c.hash === current ? " diff-file-selected" : ""}`}
              onClick={() => setSelected(c.hash)}
              title={`${c.subject}\n${c.hash}\n${new Date(c.time * 1000).toLocaleString()}`}
              data-testid="commit"
              data-hash={c.hash}
              data-mine={c.mine}
            >
              <span className="history-subject">
                {c.parents > 1 && <span className="history-badge">merge</span>}
                {c.subject || "(no message)"}
              </span>
              <span className="history-meta">
                <span className="mono">{c.short}</span> · {c.author} · {timeAgo(c.time, now)}
              </span>
            </button>
          </div>
        ))}
        {log?.truncated && <div className="diff-empty">Only the latest {commits.length} commits are listed.</div>}
        {log && commits.length === 0 && <div className="diff-empty">No commits yet.</div>}
        {error && <div className="diff-error">{error}</div>}
      </div>
      <div className="history-detail">
        {shownDetail && (
          <div className="history-head" data-testid="commit-detail" data-hash={shownDetail.hash}>
            <div className="history-message" data-testid="commit-message">
              {shownDetail.message || "(no message)"}
            </div>
            <div className="history-meta">
              <span className="mono" title="Commit hash">
                {shownDetail.hash.slice(0, 12)}
              </span>{" "}
              · {shownDetail.author} · {new Date(shownDetail.time * 1000).toLocaleString()}
              {shownDetail.parents > 1 && " · merge (diff vs its first parent)"}
              {shownDetail.parents === 0 && " · first commit"}
            </div>
            <div className="history-files" data-testid="commit-files">
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className={`diff-file diff-${f.status}${f.path === currentPath ? " diff-file-selected" : ""}`}
                  onClick={() => setPath(f.path)}
                  title={f.path}
                  data-testid="commit-file"
                  data-path={f.path}
                  data-status={f.status}
                >
                  <span className="diff-mark">{STATUS_MARK[f.status]}</span>
                  <span className="diff-path">
                    <bdi>{f.path}</bdi>
                  </span>
                </button>
              ))}
              {files.length === 0 && <div className="diff-empty">No file changes in this commit.</div>}
              {shownDetail.truncated && <div className="diff-empty">Only the first {files.length} files are listed.</div>}
            </div>
          </div>
        )}
        <div className="diff-editor-wrap">
          {shown?.skipped && (
            <div className="diff-skipped" data-testid="history-skipped">
              {shown.skipped === "binary" ? "Binary file — not shown." : "File too large to show."}
            </div>
          )}
          <div className="diff-editor" ref={host} data-testid="history-editor" data-path={shown?.path ?? ""} />
        </div>
      </div>
    </div>
  );
}

function summaryText(log: CommitLog, mine: number): string {
  const n = log.commits.length;
  const where = log.branch ?? "detached HEAD";
  if (log.scope === "branch") return `${mine} commit${mine === 1 ? "" : "s"} on ${where} since ${log.base}`;
  if (log.scope === "unpushed") return `${mine} not pushed to ${log.base}`;
  return `${where} · ${n}${log.truncated ? "+" : ""} commit${n === 1 ? "" : "s"}`;
}

function summaryHint(log: CommitLog): string {
  if (log.scope === "branch") return `Highlighted: commits made on ${log.branch ?? "this folder"} since it left ${log.base}. Below: ${log.base}'s history.`;
  if (log.scope === "unpushed") return `You're on ${log.branch} itself: highlighted commits aren't pushed to ${log.base} yet.`;
  return "Every commit reachable from this folder's HEAD, newest first.";
}
