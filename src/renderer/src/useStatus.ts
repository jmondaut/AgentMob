import { useEffect, useState } from "react";
import type { StatusMap } from "@shared/types";

/** Live status per session id (busy / waiting / idle / unknown). */
export function useStatus(): StatusMap {
  const [map, setMap] = useState<StatusMap>({});
  useEffect(() => {
    let live = true;
    const off = window.agentmob.status.onChanged((m) => {
      if (live) setMap(m);
    });
    void window.agentmob.status.get().then((m) => {
      if (live) setMap(m);
    });
    return () => {
      live = false;
      off();
    };
  }, []);
  return map;
}
