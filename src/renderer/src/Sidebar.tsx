import { useEffect, useState } from "react";
import {
  type AgentStatus,
  type AppState,
  type Repo,
  type Session,
  type StatusMap,
} from "@shared/types";
import { attentionOrder } from "@shared/attention";
import { agentLabel, findAgent } from "@shared/agents";
import {
  defaultName,
  displayName,
  MAX_NAME_LENGTH,
  whereLabel,
} from "@shared/names";
import { HookBanner } from "./HookBanner";
import { Logo } from "./Logo";

const STATUS_LABEL: Record<AgentStatus, string> = {
  busy: "Busy",
  waiting: "Waiting for input",
  idle: "Idle",
  unknown: "Running (status unknown)",
  stopped: "Stopped — nothing is running",
};

interface Props {
  readonly state: AppState;
  readonly statuses: StatusMap;
  /** Waiting sessions the user has already seen (SPEC §3): no pulse, no highlight. */
  readonly seenWaiting: ReadonlySet<string>;
  readonly loaded: boolean;
  readonly notice: string;
  /** Outcome of the last action that went well (e.g. a repo removed). */
  readonly info: string;
  /** Page of an open session when there are several pages, else null. */
  readonly pageOf: (sessionId: string) => number | null;
  readonly onAddRepo: () => void;
  readonly onNewSession: (repo: Repo) => void;
  readonly onRemoveRepo: (repo: Repo) => void;
  readonly onHelp: () => void;
  readonly onSelect: (session: Session) => void;
  readonly onToggleVisible: (session: Session) => void;
  readonly onRename: (session: Session, name: string) => void;
  readonly onEnd: (session: Session) => void;
  readonly onRemove: (session: Session) => void;
}

const COLLAPSED_KEY = "agentmob.collapsedRepos";

/** Which repos are folded in the sidebar, remembered across launches (UI state: localStorage). */
function useCollapsedRepos(): [ReadonlySet<string>, (path: string) => void] {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => {
    try {
      const raw: unknown = JSON.parse(
        localStorage.getItem(COLLAPSED_KEY) ?? "[]",
      );
      return new Set(
        Array.isArray(raw)
          ? raw.filter((x): x is string => typeof x === "string")
          : [],
      );
    } catch {
      return new Set();
    }
  });
  const toggle = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      return next;
    });
  return [collapsed, toggle];
}

/** Repos and their sessions: status, name, agent, where the files live, eye, menu (SPEC §3). */
export function Sidebar(props: Props) {
  const {
    state,
    statuses,
    loaded,
    notice,
    info,
    pageOf,
    onAddRepo,
    onNewSession,
    onRemoveRepo,
    onHelp,
  } = props;
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [collapsed, toggleCollapsed] = useCollapsedRepos();
  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menuFor]);
  const statusOf = (s: Session): AgentStatus => statuses[s.id] ?? "unknown";
  const sessions = attentionOrder(state.sessions, statusOf);
  // The banner is for the default Claude Code account; accounts with their own folder
  // get their hook from the Agents dialog.
  const needsHook = state.sessions.some((s) => {
    const agent = findAgent(state.agents, s.agent);
    return agent?.kind === "claude" && agent.claudeConfigDir === null;
  });

  return (
    <aside className="sidebar" data-testid="sidebar">
      <div className="brand">
        <Logo size={20} />
        AgentMob
      </div>
      <button
        type="button"
        className="sidebar-button"
        onClick={onAddRepo}
        data-testid="add-repo"
      >
        + Add repo
      </button>
      {notice && <p className="sidebar-notice">{notice}</p>}
      {info && (
        <p className="sidebar-info" data-testid="sidebar-info">
          {info}
        </p>
      )}
      <HookBanner needed={needsHook} />

      {state.repos.map((repo) => {
        const repoSessions = sessions.filter((s) => s.repoPath === repo.path);
        const folded = collapsed.has(repo.path);
        const first = repoSessions[0];
        return (
          <div
            className="repo"
            key={repo.path}
            data-testid="repo"
            data-repo={repo.name}
            data-collapsed={folded}
          >
            <div className="repo-row">
              <button
                type="button"
                className="repo-toggle"
                onClick={() => toggleCollapsed(repo.path)}
                aria-expanded={!folded}
                title={`${folded ? "Expand" : "Collapse"} ${repo.name}`}
                data-testid="repo-toggle"
              >
                <span className="repo-chevron" aria-hidden="true">
                  {folded ? "▸" : "▾"}
                </span>
                <span className="repo-name" title={repo.path}>
                  {repo.name}
                </span>
                {folded && first && (
                  <span
                    className="repo-summary"
                    data-testid="repo-summary"
                    title={`${repoSessions.length} session${repoSessions.length === 1 ? "" : "s"}`}
                  >
                    <span
                      className={`status-dot status-${statusOf(first)}`}
                    />
                    {repoSessions.length}
                  </span>
                )}
              </button>
              <span className="repo-actions">
                <button
                  type="button"
                  className="help-button"
                  onClick={onHelp}
                  title="How sessions and worktrees work"
                  data-testid="help"
                >
                  ?
                </button>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => onNewSession(repo)}
                  data-testid="new-session"
                >
                  + Session
                </button>
                <button
                  type="button"
                  className="row-menu-button"
                  title="Repo actions…"
                  aria-haspopup="menu"
                  aria-expanded={menuFor === repoMenuId(repo)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() =>
                    setMenuFor(
                      menuFor === repoMenuId(repo) ? null : repoMenuId(repo),
                    )
                  }
                  data-testid="repo-menu"
                >
                  ⋯
                </button>
              </span>
              {menuFor === repoMenuId(repo) && (
                <div
                  className="row-menu"
                  role="menu"
                  data-testid="repo-menu-popup"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuFor(null);
                      onRemoveRepo(repo);
                    }}
                    data-testid="menu-remove-repo"
                  >
                    <span className="menu-label">Remove from AgentMob…</span>
                    <span className="menu-hint">
                      Stops its sessions. Folder, worktrees and branches stay on
                      disk.
                    </span>
                  </button>
                </div>
              )}
            </div>
            {!folded &&
              repoSessions.map((s) => (
                <SessionRow
                  key={s.id}
                  session={s}
                  status={statusOf(s)}
                  page={pageOf(s.id)}
                  menuOpen={menuFor === s.id}
                  renaming={renaming === s.id}
                  onMenu={(open) => setMenuFor(open ? s.id : null)}
                  onRenaming={(on) => setRenaming(on ? s.id : null)}
                  {...props}
                />
              ))}
          </div>
        );
      })}

      {loaded && state.repos.length === 0 && (
        <div className="empty">
          <p>No repos yet. Add a git repository to start a session.</p>
          <button
            type="button"
            className="link-button"
            onClick={onHelp}
            data-testid="help-empty"
          >
            How does it work?
          </button>
        </div>
      )}
    </aside>
  );
}

const repoMenuId = (repo: Repo) => `repo:${repo.path}`;

interface RowProps extends Props {
  readonly session: Session;
  readonly status: AgentStatus;
  readonly page: number | null;
  readonly menuOpen: boolean;
  readonly renaming: boolean;
  readonly onMenu: (open: boolean) => void;
  readonly onRenaming: (on: boolean) => void;
}

function SessionRow({
  session: s,
  state: { agents },
  status,
  seenWaiting,
  page,
  menuOpen,
  renaming,
  onMenu,
  onRenaming,
  onSelect,
  onToggleVisible,
  onRename,
  onEnd,
  onRemove,
}: RowProps) {
  const name = displayName(s);
  const seen = status === "waiting" && seenWaiting.has(s.id);
  const showBranch = name !== s.branch;
  const item = (
    testId: string,
    label: string,
    hint: string,
    run: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        onMenu(false);
        run();
      }}
      data-testid={testId}
    >
      <span className="menu-label">{label}</span>
      <span className="menu-hint">{hint}</span>
    </button>
  );
  return (
    <div
      className={`session-row${s.visible ? "" : " session-hidden"}${status === "waiting" && !seen ? " session-waiting" : ""}`}
      data-testid="session-row"
      data-session-id={s.id}
      data-branch={s.branch}
      data-name={name}
      data-visible={s.visible}
      data-status={status}
      data-seen={seen}
      onClick={() => !renaming && onSelect(s)}
    >
      <span
        className={`status-dot status-${status}${seen ? " status-seen" : ""}`}
        title={seen ? `${STATUS_LABEL[status]} (seen)` : STATUS_LABEL[status]}
        data-testid="status-dot"
      />
      {renaming ? (
        <input
          className="rename-input"
          autoFocus
          defaultValue={s.name ?? ""}
          placeholder={defaultName(s)}
          maxLength={MAX_NAME_LENGTH}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
              onRename(s, e.currentTarget.value);
              onRenaming(false);
            } else if (e.key === "Escape") onRenaming(false);
          }}
          onBlur={(e) => {
            onRename(s, e.currentTarget.value);
            onRenaming(false);
          }}
          data-testid="rename-input"
        />
      ) : (
        <span
          className="session-name"
          title={`${name} — double-click to rename`}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onRenaming(true);
          }}
          data-testid="session-name"
        >
          {name}
        </span>
      )}
      <span className="session-agent">
        {page !== null && (
          <span className="page-badge" title="Page" data-testid="page-badge">
            p{page + 1}
          </span>
        )}
        {agentLabel(agents, s.agent)}
      </span>
      <span className="session-controls">
        <button
          type="button"
          className="row-menu-button"
          title="Rename, stop or delete…"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onMenu(!menuOpen);
          }}
          data-testid="row-menu"
        >
          ⋯
        </button>
        <button
          type="button"
          className={`eye${s.visible ? " eye-on" : ""}`}
          aria-pressed={s.visible}
          title={
            s.visible
              ? "Hide the tile (everything keeps running)"
              : "Show the tile"
          }
          onClick={(e) => {
            e.stopPropagation();
            onToggleVisible(s);
          }}
          data-testid="eye-toggle"
        >
          {s.visible ? "◉" : "○"}
        </button>
      </span>
      {menuOpen && (
        <div
          className="row-menu"
          role="menu"
          data-testid="row-menu-popup"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {item("menu-rename", "Rename…", `Default: ${defaultName(s)}`, () =>
            onRenaming(true),
          )}
          {status === "stopped"
            ? item(
                "menu-end",
                "Stop agent & shell…",
                "Already stopped: nothing is running.",
                () => undefined,
                true,
              )
            : item(
                "menu-end",
                "Stop agent & shell…",
                "Ends what runs in it. Folder, files and branch stay.",
                () => onEnd(s),
              )}
          {item(
            "menu-remove",
            "Delete session…",
            "Deletes its folder after showing what would be lost.",
            () => onRemove(s),
          )}
        </div>
      )}
      <span
        className="session-branch"
        title={s.worktreePath}
        data-testid="session-where"
      >
        {showBranch && (
          <span className="session-branch-name">⎇ {s.branch} · </span>
        )}
        {whereLabel(s)}
      </span>
    </div>
  );
}
