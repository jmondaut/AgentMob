import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { parseStoredRatio, ratioAt } from "@shared/split";

interface Props {
  /** `row`: side by side (vertical divider). `column`: stacked (horizontal divider). */
  readonly direction: "row" | "column";
  /** localStorage key for the ratio; ratios are UI state, kept per session. */
  readonly storageKey: string;
  readonly defaultRatio: number;
  readonly first: ReactNode;
  readonly second: ReactNode;
  readonly collapseSecond?: boolean;
  readonly testId?: string;
}

/** Two panes with a draggable divider. Collapsing keeps the pane mounted (hidden). */
export function Split({ direction, storageKey, defaultRatio, first, second, collapseSecond = false, testId }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(() => parseStoredRatio(localStorage.getItem(storageKey), defaultRatio));
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    localStorage.setItem(storageKey, String(ratio));
  }, [storageKey, ratio]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }, []);

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging || !box.current) return;
      const r = box.current.getBoundingClientRect();
      setRatio((prev) =>
        direction === "row" ? ratioAt(e.clientX, r.left, r.width, prev) : ratioAt(e.clientY, r.top, r.height, prev),
      );
    },
    [dragging, direction],
  );

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
  }, []);

  const firstBasis = collapseSecond ? "100%" : `${ratio * 100}%`;
  return (
    <div ref={box} className={`split split-${direction}${dragging ? " split-dragging" : ""}`} data-testid={testId}>
      <div className="split-pane" style={{ flexBasis: firstBasis }}>
        {first}
      </div>
      <div
        className="split-divider"
        role="separator"
        aria-orientation={direction === "row" ? "vertical" : "horizontal"}
        hidden={collapseSecond}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={() => setRatio(defaultRatio)}
        data-testid={testId ? `${testId}-divider` : undefined}
      />
      <div className="split-pane split-pane-second" hidden={collapseSecond}>
        {second}
      </div>
    </div>
  );
}
