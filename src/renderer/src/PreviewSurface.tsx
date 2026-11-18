import { useContext, useEffect, useRef } from "react";
import { OverlayContext } from "./overlay";

interface Props {
  readonly sessionId: string;
  /** Preview tab selected and the tile on screen. */
  readonly active: boolean;
  /** The view has a page to show. */
  readonly hasPage: boolean;
}

/**
 * The placeholder the session's WebContentsView is laid over. Main owns the view;
 * this keeps its bounds in sync and hides it when the tab, a dialog or the tile
 * says so. Unmounting (tile hidden) drops the view (SPEC §6).
 */
export function PreviewSurface({ sessionId, active, hasPage }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const overlay = useContext(OverlayContext);
  const show = active && hasPage && !overlay;

  useEffect(() => {
    const api = window.agentmob.preview;
    const node = el.current;
    if (!show || !node) {
      api.hide(sessionId);
      return;
    }
    let last = "";
    const sync = () => {
      const r = node.getBoundingClientRect();
      // Hidden ancestor (maximised sibling, collapsed pane): nothing to show.
      if (r.width < 2 || r.height < 2) {
        if (last !== "hidden") api.hide(sessionId);
        last = "hidden";
        return;
      }
      const b = { x: r.left, y: r.top, width: r.width, height: r.height };
      const key = `${b.x},${b.y},${b.width},${b.height}`;
      if (key !== last) api.show(sessionId, b);
      last = key;
    };
    sync();
    // Size changes come from ResizeObserver; position-only moves (a neighbour tile
    // hidden, a divider dragged) are caught by a light poll.
    const ro = new ResizeObserver(sync);
    ro.observe(node);
    const timer = window.setInterval(sync, 150);
    window.addEventListener("resize", sync);
    return () => {
      ro.disconnect();
      window.clearInterval(timer);
      window.removeEventListener("resize", sync);
      api.hide(sessionId);
    };
  }, [sessionId, show]);

  // Leaving the DOM = tile hidden or session gone: drop the view.
  useEffect(() => () => window.agentmob.preview.close(sessionId), [sessionId]);

  return <div className="preview-surface" ref={el} data-testid="preview-surface" data-shown={show} />;
}
