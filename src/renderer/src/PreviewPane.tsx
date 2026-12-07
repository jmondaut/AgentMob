import { useEffect, useState, type FormEvent } from "react";
import { DiffView } from "./DiffView";
import { FilesView } from "./FilesView";
import { HistoryView } from "./HistoryView";
import { PreviewSurface } from "./PreviewSurface";
import { Split } from "./Split";
import { usePreviewState } from "./usePreviewState";

type Tab = "diff" | "history" | "files" | "preview";
const TAB_LABEL: Record<Tab, string> = { diff: "Diff", history: "History", files: "Files", preview: "Preview" };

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

/** Right side of a tile: Diff | History | Files | Preview tabs. Switching hides, never destroys (SPEC §6). */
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
        {(["diff", "history", "files", "preview"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`preview-tab${tab === t ? " preview-tab-active" : ""}`}
            onClick={() => setTab(t)}
            data-testid={`tab-${t}`}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="preview-body">
        <DiffView sessionId={sessionId} active={tab === "diff"} />
        <HistoryView sessionId={sessionId} active={tab === "history"} />
        <FilesView sessionId={sessionId} active={tab === "files"} onLink={(url, external) => (external ? void api.openInBrowser(url) : void go(url))} />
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
          {(() => {
            const page = (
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
                <PreviewSurface sessionId={sessionId} target="page" active={tab === "preview"} hasPage={hasPage} />
              </div>
            );
            const popup = state?.popup ?? null;
            // SPEC §6: the pop-up is a second panel under the page, with a divider.
            // The Split is always rendered (second panel collapsed when there's no
            // pop-up) so the page never remounts — remounting would drop its view.
            return (
              <Split
                direction="column"
                storageKey={`agentmob:split:${sessionId}:popup`}
                defaultRatio={0.5}
                collapseSecond={!popup}
                testId="split-popup"
                first={page}
                second={popup ? <PopupPanel sessionId={sessionId} url={popup.url} serial={popup.serial} active={tab === "preview"} /> : <div />}
              />
            );
          })()}
        </div>
      </div>
    </div>
  );
}

/** The pop-up's panel: read-only URL + close; flashes when a pop-up replaces another. */
function PopupPanel({ sessionId, url, serial, active }: { sessionId: string; url: string; serial: number; active: boolean }) {
  const [flash, setFlash] = useState(false);
  const [seen, setSeen] = useState(serial);
  if (serial !== seen) {
    // A new pop-up arrived (render-time state update, no effect needed).
    setSeen(serial);
    setFlash(true);
  }
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(false), 1200);
    return () => window.clearTimeout(t);
  }, [flash]);

  return (
    <div className={`popup-panel${flash ? " popup-flash" : ""}`} data-testid="popup-panel" data-serial={serial}>
      <div className="popup-header">
        <span className="popup-label">Pop-up</span>
        <span className="popup-url" title={url} data-testid="popup-url">
          {url || "about:blank"}
        </span>
        <button type="button" className="chip" onClick={() => window.agentmob.preview.closePopup(sessionId)} title="Close the pop-up" data-testid="popup-close">
          ✕
        </button>
      </div>
      <div className="browser-page">
        <PreviewSurface sessionId={sessionId} target="popup" active={active} hasPage />
      </div>
    </div>
  );
}
