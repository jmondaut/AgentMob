import { useCallback, useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";
import type { Repo, Session } from "@shared/types";
import { gridPlacement, indexForPage, openSessions, pageCount, pageOfIndex } from "@shared/layout";
import { DRAG_MIME } from "./drag";
import { NewSessionDialog } from "./NewSessionDialog";
import { AgentsDialog } from "./AgentsDialog";
import { HelpDialog } from "./HelpDialog";
import { PageBar } from "./PageBar";
import { RemoveSessionDialog, type RemoveMode } from "./RemoveSessionDialog";
import { Sidebar } from "./Sidebar";
import { SidebarResizer, useSidebarWidth } from "./SidebarResizer";
import { Tile } from "./Tile";
import { useAppState } from "./useAppState";
import { useStatus } from "./useStatus";
import { OverlayContext } from "./overlay";
import { nextSeen } from "@shared/attention";

const plainMeta = (e: KeyboardEvent) => e.metaKey && !e.altKey && !e.ctrlKey;
/** Cmd+Enter (SPEC §3 focus mode): one key maximises the focused tile, same key restores. */
const isFocusKey = (e: KeyboardEvent) => e.key === "Enter" && plainMeta(e) && !e.shiftKey;
/** Cmd+Shift+] / [ : next / previous page (browser-tab keys; terminals never see Cmd). */
const pageStep = (e: KeyboardEvent): number =>
  plainMeta(e) && e.shiftKey ? (e.code === "BracketRight" ? 1 : e.code === "BracketLeft" ? -1 : 0) : 0;

export function App() {
  const { versions } = window.agentmob;
  const { state, loaded } = useAppState();
  const statuses = useStatus();
  const [dialogRepo, setDialogRepo] = useState<Repo | null>(null);
  const [notice, setNotice] = useState("");
  const [info, setInfo] = useState("");
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [maximizedId, setMaximizedId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOver, setDropOver] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ session: Session; mode: RemoveMode } | null>(null);
  const [help, setHelp] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  const [resizingSidebar, setResizingSidebar] = useState(false);
  /** Focus mode follows a session clicked in the sidebar once it's on screen. */
  const maximizeNext = useRef<string | null>(null);

  const perPage = state.layout.perPage;
  const open = openSessions(state.sessions, state.layout);
  const pages = pageCount(open.length, perPage);
  const current = Math.min(page, pages - 1);
  const onPage = open.slice(current * perPage, (current + 1) * perPage);
  const maximized = onPage.find((s) => s.id === maximizedId) ?? null;
  const placement = gridPlacement(maximized ? 1 : onPage.length);

  // "Seen" waiting sessions (SPEC §3): you're in its tile, on screen, with AgentMob in
  // front → the pulse stops (the dot stays yellow) until its next wait.
  const [windowFocused, setWindowFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const on = () => setWindowFocused(true);
    const off = () => setWindowFocused(false);
    window.addEventListener("focus", on);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("focus", on);
      window.removeEventListener("blur", off);
    };
  }, []);
  const onScreen = maximized ? [maximized] : onPage;
  // A dialog over the grid means you're not looking at any tile.
  const dialogOpen = dialogRepo !== null || removing !== null || help || agentsOpen;
  const looking = windowFocused && !dialogOpen && focusedId !== null && onScreen.some((s) => s.id === focusedId) ? focusedId : null;
  const [seenWaiting, setSeenWaiting] = useState<ReadonlySet<string>>(() => new Set());
  const nextSeenWaiting = nextSeen(seenWaiting, (id) => statuses[id], looking);
  if (nextSeenWaiting !== seenWaiting) setSeenWaiting(nextSeenWaiting); // render-time update, no effect needed
  const needsAttention = (id: string) => statuses[id] === "waiting" && !nextSeenWaiting.has(id);
  const pageOf = useCallback(
    (id: string): number | null => {
      const i = open.findIndex((s) => s.id === id);
      return i < 0 ? null : pageOfIndex(i, perPage);
    },
    [open, perPage],
  );

  const goToPage = useCallback((p: number) => {
    setMaximizedId(null); // changing pages leaves focus mode
    setPage(p);
  }, []);

  // A session that just opened (eye, sidebar, new session) → show its page.
  const seen = useRef<Set<string> | null>(null);
  const openKey = open.map((s) => s.id).join(",");
  useEffect(() => {
    if (!loaded) return;
    const ids = openKey ? openKey.split(",") : [];
    const before = seen.current;
    seen.current = new Set(ids);
    if (!before) return; // first load: stay on page 1
    const added = ids.filter((id) => !before.has(id));
    const last = added[added.length - 1];
    if (last) {
      goToPage(pageOfIndex(ids.indexOf(last), perPage));
      if (maximizeNext.current === last) {
        maximizeNext.current = null;
        setMaximizedId(last);
      }
    }
  }, [loaded, openKey, perPage, goToPage]);

  const toggleMaximize = useCallback(
    (id: string | null) => setMaximizedId((m) => (m ? null : id)),
    [],
  );

  // Capture phase so the keys never reach xterm (and never the agent).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = pageStep(e);
      if (!isFocusKey(e) && step === 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (step !== 0) {
        goToPage(Math.min(pages - 1, Math.max(0, current + step)));
        return;
      }
      const target = focusedId && onPage.some((s) => s.id === focusedId) ? focusedId : (onPage[0]?.id ?? null);
      toggleMaximize(target);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focusedId, onPage, pages, current, toggleMaximize, goToPage]);

  const report = (res: { ok: boolean; error?: string }) => {
    if (!res.ok) setNotice(res.error ?? "failed");
  };

  const addRepo = async () => {
    setNotice("");
    setInfo("");
    const res = await window.agentmob.repos.add();
    if (res) report(res);
  };

  const removeRepo = async (repo: Repo) => {
    setNotice("");
    setInfo("");
    const res = await window.agentmob.repos.remove(repo.path);
    if (!res) return;
    if (!res.ok) return setNotice(res.error);
    if (res.value.problem) setNotice(res.value.problem);
    else setInfo(res.value.done.join("\n"));
  };

  const setVisible = async (s: Session, v: boolean) => {
    setNotice("");
    report(await window.agentmob.sessions.setVisible(s.id, v));
    if (!v && maximizedId === s.id) setMaximizedId(null);
  };

  const select = (s: Session) => {
    setFocusedId(s.id);
    // In focus mode, clicking another session puts *that* session in focus.
    const follow = maximized !== null && maximized.id !== s.id;
    const p = pageOf(s.id);
    if (p === null) {
      if (follow) maximizeNext.current = s.id;
      void setVisible(s, true);
      return;
    }
    if (p !== current) goToPage(p);
    if (follow) setMaximizedId(s.id);
  };

  const rename = async (s: Session, name: string) => {
    if (name.trim() === (s.name ?? "")) return;
    report(await window.agentmob.sessions.rename(s.id, name));
  };

  const move = async (id: string, toIndex: number) => report(await window.agentmob.sessions.move(id, toIndex));

  const setPerPage = async (n: number) => {
    // Keep the first tile of the current page in view.
    const first = current * perPage;
    report(await window.agentmob.layout.setPerPage(n));
    goToPage(Math.floor(first / n));
  };

  const order = state.layout.order;
  const waitingPages = new Set(
    open.flatMap((s, i) => (needsAttention(s.id) && pageOfIndex(i, perPage) !== current ? [pageOfIndex(i, perPage)] : [])),
  );

  const tileDrop = (target: Session, index: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDropOver(target.id);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOver((d) => (d === target.id ? null : d));
    },
    onDrop: (e: DragEvent) => {
      const id = e.dataTransfer.getData(DRAG_MIME);
      setDropOver(null);
      // Only a drag this window started (a previewed page can't fake one).
      if (!id || id !== dragId || id === target.id) return;
      e.preventDefault();
      void move(id, index);
    },
  });

  return (
    // Previews are native layers above the DOM: hide them under dialogs and while
    // dragging, so drop targets get the mouse.
    <OverlayContext.Provider value={dialogOpen || dragId !== null || resizingSidebar}>
    <div className="app" data-testid="app-root" style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
      <SidebarResizer width={sidebarWidth} onWidth={setSidebarWidth} onDragging={setResizingSidebar} />
      <Sidebar
        state={state}
        statuses={statuses}
        seenWaiting={nextSeenWaiting}
        loaded={loaded}
        notice={notice}
        info={info}
        pageOf={pages > 1 ? pageOf : () => null}
        onAddRepo={() => void addRepo()}
        onNewSession={setDialogRepo}
        onRemoveRepo={(r) => void removeRepo(r)}
        onSelect={select}
        onToggleVisible={(s) => void setVisible(s, !s.visible)}
        onHelp={() => setHelp(true)}
        onRename={(s, name) => void rename(s, name)}
        onEnd={(s) => setRemoving({ session: s, mode: "end" })}
        onRemove={(s) => setRemoving({ session: s, mode: "remove" })}
      />

      <main
        className="grid"
        data-testid="grid"
        data-page={current}
        data-maximized={maximized ? maximized.id : ""}
        style={{
          gridTemplateColumns: `repeat(${placement.columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${placement.rows}, minmax(0, 1fr))`,
        }}
      >
        {/* Every open session stays mounted in this one parent (stable keys): a tile
            on another page, or behind a maximised one, keeps its terminals attached
            and its preview loaded, and moving it never remounts it. */}
        {open.map((s, i) => {
          const local = i - current * perPage;
          const onThisPage = local >= 0 && local < perPage;
          const shown = onThisPage && (!maximized || maximized.id === s.id);
          const cell = maximized ? { row: 1, column: 1, span: placement.columns } : placement.cells[local];
          return (
            <div
              className={`tile-slot${dropOver === s.id ? " drop-over" : ""}${dragId === s.id ? " dragging" : ""}`}
              key={s.id}
              hidden={!shown}
              data-testid="tile-slot"
              data-page={pageOfIndex(i, perPage)}
              style={shown && cell ? { gridRow: cell.row, gridColumn: `${cell.column} / span ${cell.span}` } : undefined}
              {...tileDrop(s, i)}
            >
              <Tile
                session={s}
                agents={state.agents}
                status={statuses[s.id] ?? "unknown"}
                seen={nextSeenWaiting.has(s.id)}
                maximized={maximized?.id === s.id}
                onFocus={() => setFocusedId(s.id)}
                onToggleMaximize={() => toggleMaximize(s.id)}
                onDragStart={() => setDragId(s.id)}
                onDragEnd={() => {
                  setDragId(null);
                  setDropOver(null);
                }}
              />
            </div>
          );
        })}
        {loaded && open.length === 0 && (
          <div className="grid-empty">
            {state.sessions.length > 0 ? "All sessions are hidden — use the eye in the sidebar." : "No sessions yet."}
          </div>
        )}
      </main>

      <footer className="statusbar" data-testid="statusbar">
        <PageBar
          pages={pages}
          current={current}
          perPage={perPage}
          waiting={waitingPages}
          dragging={dragId !== null}
          onSelect={goToPage}
          onDropOnPage={(id, p) => id === dragId && void move(id, p >= pages ? order.length - 1 : indexForPage(order, id, p, perPage))}
          onPerPage={(n) => void setPerPage(n)}
        />
        <button type="button" className="statusbar-button" onClick={() => setAgentsOpen(true)} title="Agents and Claude Code accounts" data-testid="open-agents">
          Agents…
        </button>
        <span className="statusbar-version">
          AgentMob {versions.app} · Electron {versions.electron}
        </span>
      </footer>

      {help && <HelpDialog onClose={() => setHelp(false)} />}
      {removing && <RemoveSessionDialog session={removing.session} mode={removing.mode} onClose={() => setRemoving(null)} />}
      {agentsOpen && <AgentsDialog agents={state.agents} onClose={() => setAgentsOpen(false)} />}
      {dialogRepo && <NewSessionDialog repo={dialogRepo} sessions={state.sessions} agents={state.agents} onClose={() => setDialogRepo(null)} onOpen={select} onNotice={setNotice} />}
    </div>
    </OverlayContext.Provider>
  );
}
