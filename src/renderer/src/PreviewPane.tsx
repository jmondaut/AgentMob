import { useEffect, useState, type FormEvent } from "react";
import { DiffView } from "./DiffView";
import { PreviewSurface } from "./PreviewSurface";
import { usePreviewState } from "./usePreviewState";

type Tab = "diff" | "preview";

export interface LinkRequest {
  readonly url: string;
  /** Increments per click so the same URL twice still navigates. */
  readonly n: number;
}

interface Props {
  readonly sessionId: string;
  readonly port: number;
  /** A link clicked in this tile's terminals. */
  readonly link: LinkRequest | null;
}

/** Right side of a tile: Diff | Preview tabs. Switching hides, never destroys (SPEC §6). */
export function PreviewPane({ sessionId, port, link }: Props) {
  const [tab, setTab] = useState<Tab>("diff");
  const state = usePreviewState(sessionId);
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState("");
  const api = window.agentmob.preview;
  const hasPage = !!state && state.url !== "" && state.url !== "about:blank";

  const go = async (input: string) => {
    setError("");
    setTab("preview");
    const res = await api.navigate(sessionId, input);
    if (res.ok) setTyped(null);
    else setError(res.error);
  };

  // Link clicked in a terminal → open here and switch to the Preview tab.
  useEffect(() => {
    if (!link) return;
    let live = true;
    void api.navigate(sessionId, link.url).then((res) => {
      if (!live) return;
      setTab("preview");
      setError(res.ok ? "" : res.error);
    });
    return () => {
      live = false;
    };
  }, [link, sessionId, api]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (typed !== null) void go(typed);
  };

  return (
    <div className="tile-preview" data-testid="preview-pane" data-tab={tab}>
      <div className="preview-tabs" role="tablist">
        {(["diff", "preview"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`preview-tab${tab === t ? " preview-tab-active" : ""}`}
            onClick={() => setTab(t)}
            data-testid={`tab-${t}`}
          >
            {t === "diff" ? "Diff" : "Preview"}
          </button>
        ))}
      </div>
      <div className="preview-body">
        <DiffView sessionId={sessionId} active={tab === "diff"} />
        <div className="browser" hidden={tab !== "preview"} data-testid="browser">
          <form className="browser-bar" onSubmit={submit}>
            <button type="button" className="chip" disabled={!state?.canGoBack} onClick={() => api.back(sessionId)} title="Back" data-testid="browser-back">
              ←
            </button>
            <button type="button" className="chip" disabled={!state?.canGoForward} onClick={() => api.forward(sessionId)} title="Forward" data-testid="browser-forward">
              →
            </button>
            <button type="button" className="chip" disabled={!hasPage} onClick={() => api.reload(sessionId)} title="Reload" data-testid="browser-reload">
              {state?.loading ? "×" : "⟳"}
            </button>
            <input
              className="browser-url"
              value={typed ?? (hasPage ? (state?.url ?? "") : "")}
              placeholder={`localhost:${port}`}
              onChange={(e) => setTyped(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              spellCheck={false}
              data-testid="browser-url"
            />
            <button
              type="button"
              className="chip"
              disabled={!hasPage}
              onClick={() => state && void api.openInBrowser(state.url)}
              title="Open in Chrome"
              data-testid="browser-external"
            >
              ⧉
            </button>
            <button type="button" className="chip" disabled={!hasPage} onClick={() => api.devtools(sessionId)} title="DevTools" data-testid="browser-devtools">
              ⚙
            </button>
          </form>
          {error && (
            <div className="browser-error" data-testid="browser-error">
              {error}
            </div>
          )}
          <div className="browser-page">
            {!hasPage && (
              <div className="preview-empty">
                Type a URL above, or click a link in a terminal.
                <br />
                <button type="button" className="link-button" onClick={() => void go(`localhost:${port}`)} data-testid="open-port">
                  Open localhost:{port}
                </button>
              </div>
            )}
            <PreviewSurface sessionId={sessionId} active={tab === "preview"} hasPage={hasPage} />
          </div>
        </div>
      </div>
    </div>
  );
}
