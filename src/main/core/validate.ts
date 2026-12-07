// Runtime validation of IPC payloads. Types say what the renderer *should* send;
// these functions check what it *did* send before main acts on it.
import { clampPerPage, MAX_PER_PAGE, MIN_PER_PAGE } from "@shared/layout";
import { normalizeName } from "@shared/names";
import { isSessionAgent } from "./presets";
import { extraNumber } from "./sessions";
import type { CreateSessionRequest, LayoutState, PaneId, PaneKind, RemoveRequest, Repo, Result, Session, TerminalOpenRequest } from "@shared/types";

const PANES: readonly PaneKind[] = ["agent", "shell"];
const isPaneId = (x: unknown): x is PaneId => typeof x === "string" && (PANES.includes(x as PaneKind) || x === "files" || extraNumber(x) !== null);
const MAX_PATH = 4096;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const err = <T>(error: string): Result<T> => ({ ok: false, error });

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export function isAbsolutePath(x: unknown): x is string {
  return typeof x === "string" && x.length > 1 && x.length <= MAX_PATH && x.startsWith("/") && !x.includes("\0");
}

export function isTermId(x: unknown): x is string {
  return typeof x === "string" && /^t[0-9]{1,9}$/.test(x);
}

export function isTermSize(cols: unknown, rows: unknown): boolean {
  const ok1 = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 2 && n <= 1000;
  return ok1(cols) && ok1(rows);
}

export function parseCreateSession(x: unknown): Result<CreateSessionRequest> {
  if (!isRecord(x)) return err("request must be an object");
  const { kind, repoPath, agent } = x;
  if (!isAbsolutePath(repoPath)) return err("repoPath must be an absolute path");
  // Main also checks the id against the configured agents (sessions.create).
  if (!isSessionAgent(agent)) return err("unknown agent");
  if (kind === "new-branch" || kind === "existing-branch") {
    if (typeof x.branch !== "string" || x.branch.length > 200) return err("branch must be a string");
    if (kind === "existing-branch") return ok({ kind, repoPath, branch: x.branch, agent });
    const { startPoint, update } = x;
    if (startPoint !== undefined && (typeof startPoint !== "string" || startPoint.length > 200)) return err("startPoint must be a string");
    if (update !== undefined && typeof update !== "boolean") return err("update must be a boolean");
    return ok({ kind, repoPath, branch: x.branch, agent, ...(startPoint ? { startPoint } : {}), ...(update ? { update } : {}) });
  }
  if (kind === "existing") {
    if (!isAbsolutePath(x.worktreePath)) return err("worktreePath must be an absolute path");
    return ok({ kind, repoPath, worktreePath: x.worktreePath, agent });
  }
  return err("unknown request kind");
}

export function parseTerminalOpen(x: unknown): Result<TerminalOpenRequest> {
  if (!isRecord(x)) return err("request must be an object");
  const { sessionId, pane, cols, rows } = x;
  if (typeof sessionId !== "string" || !/^[0-9a-f]{10}$/.test(sessionId)) return err("bad sessionId");
  if (!isPaneId(pane)) return err("bad pane");
  if (!isTermSize(cols, rows)) return err("bad size");
  return ok({ sessionId, pane, cols: cols as number, rows: rows as number });
}

/** Drops malformed entries from a loaded state.json (hand-edited or from an old version). */
export function sanitizeStoredState(raw: unknown): { repos: Repo[]; sessions: Session[]; layout: LayoutState } {
  const r = isRecord(raw) ? raw : {};
  const repos = (Array.isArray(r.repos) ? r.repos : []).filter(
    (x): x is Repo => isRecord(x) && isAbsolutePath(x.path) && typeof x.name === "string",
  );
  const known = new Set(repos.map((x) => x.path));
  const seen = new Set<string>();
  const sessions = (Array.isArray(r.sessions) ? r.sessions : [])
    // Sessions stored before iteration 2 have no shownAt, before iteration 9 no name.
    .map((x) => (isRecord(x) && x.shownAt === undefined ? { ...x, shownAt: 0 } : x))
    .map((x) => (isRecord(x) ? { ...x, name: normalizeName(x.name) ?? null } : x))
    .filter((x): x is Session => {
    if (!isRecord(x)) return false;
    const valid =
      typeof x.id === "string" && /^[0-9a-f]{10}$/.test(x.id) &&
      isAbsolutePath(x.repoPath) && known.has(x.repoPath) &&
      isAbsolutePath(x.worktreePath) &&
      typeof x.branch === "string" &&
      Number.isInteger(x.slot) && (x.slot as number) >= 0 &&
      Number.isInteger(x.port) && (x.port as number) > 0 && (x.port as number) < 65536 &&
      // Any well-formed id: a session whose agent was removed is kept, never dropped.
      isSessionAgent(x.agent) &&
      typeof x.visible === "boolean" &&
      typeof x.shownAt === "number" && Number.isFinite(x.shownAt) &&
      !seen.has(x.id);
    if (valid) seen.add(x.id as string);
    return valid;
  });
  // Stored before iteration 7: no layout — the visible sessions, by slot, 4 per page.
  const rawLayout = isRecord(r.layout) ? r.layout : {};
  const order = Array.isArray(rawLayout.order)
    ? rawLayout.order.filter((x): x is string => isSessionId(x))
    : [...sessions].filter((s) => s.visible).sort((a, b) => a.slot - b.slot).map((s) => s.id);
  return { repos, sessions, layout: { order, perPage: clampPerPage(rawLayout.perPage) } };
}

const REMOVE_FLAGS = ["removeWorktree", "stash", "ignoredAcknowledged", "deleteBranch", "clearPreview", "saveHistory"] as const;

/** A removal request: a session id, six booleans and a count, nothing else kept. */
export function parseRemoveRequest(x: unknown): Result<RemoveRequest> {
  if (!isRecord(x) || !isSessionId(x.sessionId)) return err("bad session");
  if (!REMOVE_FLAGS.every((k) => typeof x[k] === "boolean")) return err("bad options");
  if (!Number.isInteger(x.ignoredSeen) || (x.ignoredSeen as number) < 0 || (x.ignoredSeen as number) > 1_000_000) return err("bad options");
  const flags = Object.fromEntries(REMOVE_FLAGS.map((k) => [k, x[k] as boolean])) as Record<(typeof REMOVE_FLAGS)[number], boolean>;
  return ok({ sessionId: x.sessionId, ...flags, ignoredSeen: x.ignoredSeen as number });
}

/** Tiles per page from the renderer: an integer 1–9. */
export function isPerPage(x: unknown): x is number {
  return Number.isInteger(x) && (x as number) >= MIN_PER_PAGE && (x as number) <= MAX_PER_PAGE;
}

/** A target index in the page order: a non-negative integer (main clamps it). */
export function isOrderIndex(x: unknown): x is number {
  return Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 10_000;
}

export function isSessionId(x: unknown): x is string {
  return typeof x === "string" && /^[0-9a-f]{10}$/.test(x);
}

/** Preview bounds from the renderer: four finite numbers in a sane range. */
export function parseBounds(x: unknown): { x: number; y: number; width: number; height: number } | null {
  if (!isRecord(x)) return null;
  const vals = [x.x, x.y, x.width, x.height];
  if (!vals.every((v) => typeof v === "number" && Number.isFinite(v) && v >= -10_000 && v <= 100_000)) return null;
  const [bx, by, w, h] = vals as number[];
  if ((w ?? -1) < 0 || (h ?? -1) < 0) return null;
  return { x: bx ?? 0, y: by ?? 0, width: w ?? 0, height: h ?? 0 };
}

/** An extra terminal number (1…MAX_EXTRA_TERMINALS). */
export const isExtraNumber = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && extraNumber(`term-${x}`) !== null;
