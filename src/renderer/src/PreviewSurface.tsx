import { useContext, useEffect, useRef } from "react";
import type { PreviewTarget } from "@shared/types";
import { OverlayContext } from "./overlay";

interface Props {
  readonly sessionId: string;
  /** The page, or the session's pop-up panel. */
  readonly target: PreviewTarget;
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
export function PreviewSurface({ sessionId, target, active, hasPage }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const overlay = useContext(OverlayContext);
  const show = active && hasPage && !overlay;

  useEffect(() => {
    const api = window.agentmob.preview;
    const node = el.current;
    if (!show || !node) {
      api.hide(sessionId, target);
      return;
    }
    let last = "";
    const sync = () => {
      const r = node.getBoundingClientRect();
      // Hidden ancestor (maximised sibling, collapsed pane): nothing to show.
      if (r.width < 2 || r.height < 2) {
        if (last !== "hidden") api.hide(sessionId, target);
        last = "hidden";
        return;
      }
      const b = { x: r.left, y: r.top, width: r.width, height: r.height };
      const key = `${b.x},${b.y},${b.width},${b.height}`;
      if (key !== last) api.show(sessionId, b, target);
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
      api.hide(sessionId, target);
    };
  }, [sessionId, target, show]);

  // The page surface leaving the DOM = tile hidden or session gone: drop the views
  // (page and pop-up). A pop-up panel unmounting only means the pop-up closed.
  useEffect(() => {
    if (target !== "page") return;
    return () => window.agentmob.preview.close(sessionId);
  }, [sessionId, target]);

  return <div className="preview-surface" ref={el} data-testid={`preview-surface-${target}`} data-shown={show} />;
}
