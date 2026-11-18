import { useState } from "react";
import { DiffView } from "./DiffView";

type Tab = "diff" | "preview";

/** Right side of a tile: Diff | Preview tabs. Switching hides, never destroys (SPEC §6). */
export function PreviewPane({ sessionId }: { readonly sessionId: string }) {
  const [tab, setTab] = useState<Tab>("diff");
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
        <div className="preview-empty" hidden={tab !== "preview"} data-testid="preview-placeholder">
          The web preview arrives in iteration 5.
        </div>
      </div>
    </div>
  );
}
