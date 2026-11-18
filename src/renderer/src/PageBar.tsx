import { useState, type DragEvent } from "react";
import { MAX_PER_PAGE, MIN_PER_PAGE } from "@shared/layout";
import { DRAG_MIME } from "./drag";

interface Props {
  readonly pages: number;
  readonly current: number;
  readonly perPage: number;
  /** Pages (other than the current one) holding a session that waits for input. */
  readonly waiting: ReadonlySet<number>;
  readonly dragging: boolean;
  readonly onSelect: (page: number) => void;
  /** A tile dropped on a page tab (`page` = pages → the very end). */
  readonly onDropOnPage: (sessionId: string, page: number) => void;
  readonly onPerPage: (perPage: number) => void;
}

const PER_PAGE_CHOICES = Array.from({ length: MAX_PER_PAGE - MIN_PER_PAGE + 1 }, (_, i) => i + MIN_PER_PAGE);

/** Status-bar page tabs (SPEC §3): switch, see waiting pages, drop tiles; tiles per page. */
export function PageBar({ pages, current, perPage, waiting, dragging, onSelect, onDropOnPage, onPerPage }: Props) {
  const [over, setOver] = useState<number | null>(null);

  const dropProps = (page: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(page);
    },
    onDragLeave: () => setOver((p) => (p === page ? null : p)),
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(DRAG_MIME);
      setOver(null);
      if (!id) return;
      e.preventDefault();
      onDropOnPage(id, page);
    },
  });

  const showTabs = pages > 1 || dragging;
  return (
    <span className="pagebar" data-testid="pagebar">
      {showTabs && (
        <span className="page-tabs" role="tablist">
          {Array.from({ length: pages }, (_, p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={p === current}
              className={`page-tab${p === current ? " page-tab-on" : ""}${over === p ? " drop-over" : ""}`}
              title={`Page ${p + 1} (⌘⇧[ / ⌘⇧])`}
              onClick={() => onSelect(p)}
              data-testid="page-tab"
              data-page={p}
              {...dropProps(p)}
            >
              {p + 1}
              {waiting.has(p) && <span className="status-dot status-waiting page-waiting" data-testid="page-waiting" />}
            </button>
          ))}
          {dragging && (
            <span className={`page-tab page-tab-end${over === pages ? " drop-over" : ""}`} title="Move to the end" data-testid="page-end" {...dropProps(pages)}>
              +
            </span>
          )}
        </span>
      )}
      <label className="per-page" title="Tiles per page">
        Tiles per page
        <select value={perPage} onChange={(e) => onPerPage(Number(e.target.value))} data-testid="per-page">
          {PER_PAGE_CHOICES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </span>
  );
}
