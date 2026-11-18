import { useEffect, useRef, useState } from "react";
import type { DiffFile, DiffSummary, FileDiff } from "@shared/types";
import { languageFor, monaco } from "./monaco";

const STATUS_MARK: Record<DiffFile["status"], string> = { added: "A", modified: "M", deleted: "D", untracked: "U" };

/** Diff tab (SPEC §6): file list + Monaco diff of the worktree vs its base, live. */
export function DiffView({ sessionId, active }: { readonly sessionId: string; readonly active: boolean }) {
  const [summary, setSummary] = useState<DiffSummary | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [file, setFile] = useState<FileDiff | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);

  // Watch the worktree while this view exists (hidden tabs keep watching: switching
  // tabs never loses state, SPEC §6).
  useEffect(() => {
    let live = true;
    const off = window.agentmob.diff.onChanged((id, s) => {
      if (!live || id !== sessionId) return;
      setSummary(s);
      setRevision((r) => r + 1);
    });
    void window.agentmob.diff.watch(sessionId).then((res) => {
      if (!live) return;
      if (res.ok) setSummary(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
      off();
      window.agentmob.diff.unwatch(sessionId);
    };
  }, [sessionId]);

  // Keep a valid selection: the current file if still listed, else the first one.
  const files = summary?.files ?? [];
  const current = selected && files.some((f) => f.path === selected) ? selected : (files[0]?.path ?? null);

  useEffect(() => {
    let live = true;
    if (!current) return;
    void window.agentmob.diff.file(sessionId, current).then((res) => {
      if (!live) return;
      if (res.ok) setFile(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [sessionId, current, revision]);

  // What's shown: only the loaded file that matches the current selection.
  const shown = file && file.path === current ? file : null;

  // One diff editor per view; models swapped when the file changes.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ed = monaco.editor.createDiffEditor(el, {
      theme: "agentmob-dark",
      readOnly: true,
      originalEditable: false,
      automaticLayout: true,
      minimap: { enabled: false },
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: true,
      renderSideBySideInlineBreakpoint: 700,
      scrollBeyondLastLine: false,
      fontSize: 12,
      renderOverviewRuler: false,
    });
    editor.current = ed;
    return () => {
      const model = ed.getModel();
      ed.dispose();
      model?.original.dispose();
      model?.modified.dispose();
      editor.current = null;
    };
  }, []);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const old = ed.getModel();
    if (!shown || shown.skipped) {
      ed.setModel(null);
    } else {
      const lang = languageFor(shown.path);
      ed.setModel({
        original: monaco.editor.createModel(shown.original, lang),
        modified: monaco.editor.createModel(shown.modified, lang),
      });
    }
    old?.original.dispose();
    old?.modified.dispose();
  }, [shown]);

  return (
    <div className="diff-view" data-testid="diff-view" hidden={!active}>
      <div className="diff-files" data-testid="diff-files">
        <div className="diff-base" title={summary ? scopeHint(summary) : "Loading…"} data-testid="diff-base" data-scope={summary?.scope ?? ""}>
          {summary?.scope === "uncommitted" ? (
            <>uncommitted only</>
          ) : (
            <>
              vs <strong>{summary?.base ?? "…"}</strong>
              {summary?.scope === "unpushed" && " (not pushed)"}
            </>
          )}{" "}
          · {files.length} file{files.length === 1 ? "" : "s"}
        </div>
        {files.map((f) => (
          <button
            key={f.path}
            type="button"
            className={`diff-file diff-${f.status}${f.path === current ? " diff-file-selected" : ""}`}
            onClick={() => setSelected(f.path)}
            title={f.path}
            data-testid="diff-file"
            data-path={f.path}
            data-status={f.status}
            data-nested={f.nested ? "true" : undefined}
          >
            <span className="diff-mark">{f.nested ? "▸" : STATUS_MARK[f.status]}</span>
            {/* <bdi>: the list is right-to-left (long paths cut on the left) — keep slashes in place. */}
            <span className="diff-path">
              <bdi>{f.nested ? `${f.path}/` : f.path}</bdi>
            </span>
          </button>
        ))}
        {summary?.truncated && <div className="diff-empty">Only the first {files.length} files are listed.</div>}
        {summary && files.length === 0 && <div className="diff-empty">No changes.</div>}
        {error && <div className="diff-error">{error}</div>}
      </div>
      <div className="diff-editor-wrap">
        {summary && files.length === 0 && (
          <div className="diff-skipped diff-empty-explained" data-testid="diff-empty">
            {emptyText(summary)}
          </div>
        )}
        {shown?.skipped && (
          <div className="diff-skipped" data-testid="diff-skipped">
            {shown.skipped === "binary"
              ? "Binary file — not shown."
              : shown.skipped === "nested"
                ? `${shown.path}/ is a folder with its own git repository (a nested repo or a worktree of another project). Its files aren't part of this diff.`
                : "File too large to show."}
          </div>
        )}
        <div className="diff-editor" ref={host} data-testid="diff-editor" data-path={shown?.path ?? ""} />
      </div>
    </div>
  );
}

/** What the list is compared with, in words (SPEC §6). */
function scopeHint(s: DiffSummary): string {
  const branch = s.branch ?? "this folder";
  if (s.scope === "branch") return `Everything on ${branch} since it left ${s.base} — commits and uncommitted edits.`;
  if (s.scope === "unpushed") return `You're on ${branch} itself: commits not pushed to ${s.base}, plus uncommitted edits.`;
  return `You're on ${branch} itself with no upstream: only edits not committed yet are shown.`;
}

function emptyText(s: DiffSummary): string {
  const branch = s.branch ?? "this folder";
  if (s.scope === "branch") return `No changes: nothing committed on ${branch} since it left ${s.base}, and no uncommitted edits.`;
  if (s.scope === "unpushed") return `No changes: everything on ${branch} is pushed to ${s.base}, and nothing is uncommitted.`;
  return `No uncommitted edits. You're on ${branch} itself, so commits made here aren't listed — work on a branch of its own to see them.`;
}
