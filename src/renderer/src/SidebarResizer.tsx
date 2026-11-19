import { useEffect, useState } from "react";
import { clampSidebarWidth, parseStoredSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } from "@shared/sidebar";

const STORAGE_KEY = "agentmob:sidebar-width";
const KEY_STEP = 16;

/** The sidebar's width, remembered across launches (UI state: localStorage). */
export function useSidebarWidth(): [number, (w: number) => void] {
  const [width, setWidth] = useState(() => parseStoredSidebarWidth(localStorage.getItem(STORAGE_KEY)));
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(width));
  }, [width]);
  return [width, (w) => setWidth(clampSidebarWidth(w, window.innerWidth))];
}

interface Props {
  readonly width: number;
  readonly onWidth: (w: number) => void;
  /** True while dragging: previews (native layers) hide so the drag isn't swallowed. */
  readonly onDragging: (on: boolean) => void;
}

/** Vertical handle on the sidebar's right edge: drag, arrow keys, double-click resets. */
export function SidebarResizer({ width, onWidth, onDragging }: Props) {
  const [dragging, setDragging] = useState(false);
  const set = (on: boolean) => {
    setDragging(on);
    onDragging(on);
  };
  return (
    <div
      className={`sidebar-resizer${dragging ? " sidebar-resizer-dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the sidebar"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerMove={(e) => {
        if (dragging) onWidth(e.clientX);
      }}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId);
        set(false);
      }}
      onLostPointerCapture={() => dragging && set(false)}
      onDoubleClick={() => onWidth(SIDEBAR_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onWidth(width - KEY_STEP);
        else if (e.key === "ArrowRight") onWidth(width + KEY_STEP);
        else return;
        e.preventDefault();
      }}
      data-testid="sidebar-resizer"
    />
  );
}
