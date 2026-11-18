import { useCallback, useEffect, useState } from "react";
import type { Repo, Session } from "@shared/types";
import { gridShape, MAX_VISIBLE_TILES } from "@shared/layout";
import { NewSessionDialog } from "./NewSessionDialog";
import { Sidebar } from "./Sidebar";
import { Tile } from "./Tile";
import { useAppState } from "./useAppState";
import { useStatus } from "./useStatus";
import { OverlayContext } from "./overlay";

/** Cmd+Enter (SPEC §3 focus mode): one key maximises the focused tile, same key restores. */
const isFocusKey = (e: KeyboardEvent) => e.key === "Enter" && e.metaKey && !e.shiftKey && !e.altKey && !e.ctrlKey;

export function App() {
  const { versions } = window.agentmob;
  const { state, loaded } = useAppState();
  const statuses = useStatus();
  const [dialogRepo, setDialogRepo] = useState<Repo | null>(null);
  const [notice, setNotice] = useState("");
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [maximizedId, setMaximizedId] = useState<string | null>(null);

  const visible = [...state.sessions]
    .filter((s) => s.visible)
    .sort((a, b) => a.slot - b.slot)
    .slice(0, MAX_VISIBLE_TILES);
  const maximized = visible.find((s) => s.id === maximizedId) ?? null;
  const shape = gridShape(maximized ? 1 : visible.length);

  const toggleMaximize = useCallback(
    (id: string | null) => setMaximizedId((current) => (current ? null : id)),
    [],
  );

  // Capture phase so the key never reaches xterm (and never the agent).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isFocusKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      toggleMaximize(focusedId ?? visible[0]?.id ?? null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focusedId, visible, toggleMaximize]);

  const addRepo = async () => {
    setNotice("");
    const res = await window.agentmob.repos.add();
    if (res && !res.ok) setNotice(res.error);
  };

  const setVisible = async (s: Session, v: boolean) => {
    const res = await window.agentmob.sessions.setVisible(s.id, v);
    if (!res.ok) setNotice(res.error);
    if (!v && maximizedId === s.id) setMaximizedId(null);
  };

  const select = (s: Session) => {
    setFocusedId(s.id);
    if (!s.visible) void setVisible(s, true);
  };

  return (
    <OverlayContext.Provider value={dialogRepo !== null}>
    <div className="app" data-testid="app-root">
      <Sidebar
        state={state}
        statuses={statuses}
        loaded={loaded}
        notice={notice}
        onAddRepo={() => void addRepo()}
        onNewSession={setDialogRepo}
        onSelect={select}
        onToggleVisible={(s) => void setVisible(s, !s.visible)}
      />

      <main
        className="grid"
        data-testid="grid"
        data-maximized={maximized ? maximized.id : ""}
        style={{
          gridTemplateColumns: `repeat(${shape.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${shape.rows}, minmax(0, 1fr))`,
        }}
      >
        {visible.map((s) => (
          // Non-maximised tiles stay mounted (hidden) so their terminals stay attached.
          <div className="tile-slot" key={s.id} hidden={!!maximized && maximized.id !== s.id}>
            <Tile
              session={s}
              status={statuses[s.id] ?? "unknown"}
              maximized={maximized?.id === s.id}
              onFocus={() => setFocusedId(s.id)}
              onToggleMaximize={() => toggleMaximize(s.id)}
            />
          </div>
        ))}
        {loaded && visible.length === 0 && (
          <div className="grid-empty">
            {state.sessions.length > 0 ? "All sessions are hidden — use the eye in the sidebar." : "No sessions yet."}
          </div>
        )}
      </main>

      <footer className="statusbar" data-testid="statusbar">
        AgentMob {versions.app} · Electron {versions.electron}
      </footer>

      {dialogRepo && <NewSessionDialog repo={dialogRepo} sessions={state.sessions} onClose={() => setDialogRepo(null)} />}
    </div>
    </OverlayContext.Provider>
  );
}
