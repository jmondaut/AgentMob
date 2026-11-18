import { useEffect, useState } from "react";
import type { PreviewState } from "@shared/types";

/** Live navigation state of one session's preview (null until it has loaded anything). */
export function usePreviewState(sessionId: string): PreviewState | null {
  const [state, setState] = useState<PreviewState | null>(null);
  useEffect(() => {
    return window.agentmob.preview.onState((id, s) => {
      if (id === sessionId) setState(s);
    });
  }, [sessionId]);
  return state;
}
