import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { matchFiles, type FileMatch } from "@shared/fileMatch";
import type { FileList, Result } from "@shared/types";
import { TerminalPane } from "./TerminalPane";

interface Props {
  readonly sessionId: string;
  readonly active: boolean;
  /** A link clicked inside vim (same handling as the tile's terminals). */
  readonly onLink: (url: string, external: boolean) => void;
}

/**
 * Files tab (SPEC §6): type part of a file name, pick one of the suggestions with
 * ↑/↓ and Enter, and it opens in vim below. Not a file tree, not an editor of our
 * own: quitting vim (`:q`) brings the search box back.
 */
export function FilesView({ sessionId, active, onLink }: Props) {
  const [files, setFiles] = useState<readonly string[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  /** Bumped per new vim: a fresh terminal attaches to it. */
  const [generation, setGeneration] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const api = window.agentmob.files;

  const apply = useCallback((res: Result<FileList>) => {
    if (!res.ok) return setError(res.error);
    setFiles(res.value.files);
    setTruncated(res.value.truncated);
    setEditorOpen(res.value.editorOpen);
  }, []);
  const refresh = () => void api.list(sessionId).then(apply);

  // Read the file list when the tab is shown (files come and go while agents work);
  // a vim left open before a restart is found again here.
  useEffect(() => {
    if (!active) return;
    let live = true;
    void api.list(sessionId).then((res) => {
      if (live) apply(res);
    });
    return () => {
      live = false;
    };
  }, [active, api, sessionId, apply]);

  const matches = useMemo(() => matchFiles(files, query), [files, query]);
  const showList = focused && query.trim() !== "";

  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [selected, matches]);

  const open = async (path: string) => {
    setError("");
    const res = await api.open(sessionId, path);
    if (!res.ok) return setError(res.error);
    setQuery("");
    input.current?.blur();
    if (editorOpen) focusEditor();
    else {
      setGeneration((g) => g + 1);
      setEditorOpen(true); // the new terminal focuses itself once attached
    }
  };

  const focusEditor = () => body.current?.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")?.focus();

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (matches.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setSelected((s) => (s + step + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = matches[Math.min(selected, matches.length - 1)];
      if (pick) void open(pick.path);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (query) setQuery("");
      else if (editorOpen) focusEditor();
    }
  };

  const onExited = useCallback(() => {
    setEditorOpen(false);
    // Back to the search box, ready for the next file.
    window.setTimeout(() => input.current?.focus(), 0);
  }, []);

  return (
    <div className="files-view" data-testid="files-view" hidden={!active}>
      <div className="files-search">
        <input
          ref={input}
          className="files-input"
          value={query}
          placeholder={editorOpen ? "Open another file…" : "Find a file by name…"}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
          onFocus={() => {
            setFocused(true);
            refresh();
          }}
          onBlur={() => setFocused(false)}
          spellCheck={false}
          role="combobox"
          aria-expanded={showList}
          aria-controls={`files-list-${sessionId}`}
          data-testid="files-input"
        />
        {showList && (
          <div className="files-list" id={`files-list-${sessionId}`} role="listbox" ref={list} data-testid="files-list">
            {matches.length === 0 && <div className="files-none">No file matches.</div>}
            {matches.map((m, i) => (
              <div
                key={m.path}
                role="option"
                aria-selected={i === selected}
                className={`files-option${i === selected ? " files-option-selected" : ""}`}
                // mousedown, not click: the input would blur (and the list close) first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  void open(m.path);
                }}
                onMouseMove={() => setSelected(i)}
                title={m.path}
                data-testid="files-option"
                data-path={m.path}
              >
                {highlight(m)}
              </div>
            ))}
          </div>
        )}
      </div>
      {error && (
        <div className="files-error" data-testid="files-error">
          {error}
        </div>
      )}
      <div className="files-body" ref={body}>
        {editorOpen ? (
          <TerminalPane key={generation} sessionId={sessionId} pane="files" autoFocus onExited={onExited} onLink={onLink} />
        ) : (
          <div className="preview-empty" data-testid="files-empty">
            Type part of a file name above, choose with ↑ ↓ and press Enter to open it in vim.
            <br />
            Quit vim (<code>:q</code>) to come back here.
            <br />
            <span className="files-count">
              {files.length} file{files.length === 1 ? "" : "s"}
              {truncated && " (only the first ones are searched)"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/** The path with its folder dimmed and the matched characters marked. */
function highlight({ path, hits }: FileMatch): ReactNode[] {
  const nameStart = path.lastIndexOf("/") + 1;
  const marked = new Set(hits);
  const out: ReactNode[] = [];
  let i = 0;
  while (i < path.length) {
    const isHit = marked.has(i);
    const inDir = i < nameStart;
    let j = i + 1;
    while (j < path.length && marked.has(j) === isHit && j < nameStart === inDir) j++;
    const text = path.slice(i, j);
    const cls = `${inDir ? "files-dir" : "files-name"}${isHit ? " files-hit" : ""}`;
    out.push(
      <span key={i} className={cls}>
        {text}
      </span>,
    );
    i = j;
  }
  return out;
}
