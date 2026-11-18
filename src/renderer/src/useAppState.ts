import { useEffect, useState } from "react";
import type { AppState } from "@shared/types";

const EMPTY: AppState = { repos: [], sessions: [] };

/** App state from main, kept current through `state:changed` pushes. */
export function useAppState(): { state: AppState; loaded: boolean } {
  const [state, setState] = useState<AppState>(EMPTY);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    const off = window.agentmob.state.onChanged((s) => {
      if (live) setState(s);
    });
    void window.agentmob.state.get().then((s) => {
      if (!live) return;
      setState(s);
      setLoaded(true);
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  return { state, loaded };
}
