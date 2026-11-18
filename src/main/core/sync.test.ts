import { describe, expect, it } from "vitest";
import type { Session, Worktree } from "@shared/types";
import { setVisibility, syncSessions } from "./sync";
import { sessionIdFor } from "./sessions";

const wt = (path: string, branch: string | null, extra: Partial<Worktree> = {}): Worktree => ({
  path,
  head: "abcdef1234567890",
  branch,
  bare: false,
  detached: branch === null,
  locked: false,
  prunable: false,
  ...extra,
});

const session = (path: string, slot: number, extra: Partial<Session> = {}): Session => ({
  id: sessionIdFor(path),
  name: null,
  repoPath: "/r",
  worktreePath: path,
  branch: "b",
  slot,
  port: 3100 + 100 * slot,
  agent: "claude",
  visible: true,
  shownAt: 1,
  ...extra,
});

const always = () => true;
const never = () => false;

describe("syncSessions", () => {
  it("adds discovered worktrees as hidden shell sessions in free slots", () => {
    const current = [session("/r", 1, { branch: "main" })];
    const { sessions, changed } = syncSessions(current, [{ repoPath: "/r", worktrees: [wt("/r", "main"), wt("/w/a", "feat/a")] }], always);
    expect(changed).toBe(true);
    expect(sessions).toHaveLength(2);
    expect(sessions[1]).toEqual({
      id: sessionIdFor("/w/a"),
      repoPath: "/r",
      worktreePath: "/w/a",
      branch: "feat/a",
      slot: 0,
      port: 3100,
      agent: "shell",
      visible: false,
      shownAt: 0,
      name: null,
    });
  });

  it("skips worktree paths that are relative, contain control characters or don't exist", () => {
    const listed = [wt("rel/path", "a"), wt("/w/x\ny", "b"), wt("/w/missing", "c"), wt("/w/ok", "d")];
    const exists = (p: string) => p !== "/w/missing";
    const { sessions } = syncSessions([], [{ repoPath: "/r", worktrees: listed }], exists);
    expect(sessions.map((s) => s.worktreePath)).toEqual(["/w/ok"]);
  });

  it("skips bare and prunable worktrees", () => {
    const { sessions } = syncSessions([], [{ repoPath: "/r", worktrees: [wt("/r.git", null, { bare: true }), wt("/gone", "x", { prunable: true })] }], always);
    expect(sessions).toEqual([]);
  });

  it("refreshes branch labels and reports no change when nothing moved", () => {
    const current = [session("/r", 0, { branch: "main" })];
    expect(syncSessions(current, [{ repoPath: "/r", worktrees: [wt("/r", "main")] }], always)).toEqual({ sessions: current, changed: false });
    const renamed = syncSessions(current, [{ repoPath: "/r", worktrees: [wt("/r", null)] }], always);
    expect(renamed.changed).toBe(true);
    expect(renamed.sessions[0]?.branch).toBe("detached@abcdef1");
  });

  it("drops a session only when its worktree is unlisted AND gone from disk", () => {
    const current = [session("/w/a", 0)];
    expect(syncSessions(current, [{ repoPath: "/r", worktrees: [] }], always).sessions).toHaveLength(1);
    expect(syncSessions(current, [{ repoPath: "/r", worktrees: [] }], never)).toEqual({ sessions: [], changed: true });
  });

  it("keeps everything when git failed for the repo", () => {
    const current = [session("/w/a", 0)];
    expect(syncSessions(current, [{ repoPath: "/r", worktrees: null }], never)).toEqual({ sessions: current, changed: false });
  });
});

describe("setVisibility", () => {
  const four = [0, 1, 2, 3].map((i) => session(`/w/${i}`, i, { shownAt: 10 + i }));
  const fifth = session("/w/4", 4, { visible: false, shownAt: 0 });
  const firstId = sessionIdFor("/w/0");

  it("hides and shows", () => {
    const hidden = setVisibility(four, firstId, false, 100);
    expect(hidden.filter((s) => s.visible)).toHaveLength(3);
    const shown = setVisibility(hidden, firstId, true, 200);
    expect(shown.find((s) => s.id === firstId)).toMatchObject({ visible: true, shownAt: 200 });
  });

  it("never hides other sessions: pages hold the rest (SPEC §3)", () => {
    const next = setVisibility([...four, fifth], fifth.id, true, 100);
    expect(next.filter((s) => s.visible).map((s) => s.slot)).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps shownAt when an open session is shown again", () => {
    expect(setVisibility(four, firstId, true, 999).find((s) => s.id === firstId)?.shownAt).toBe(10);
  });

  it("ignores unknown ids", () => {
    expect(setVisibility(four, "nope", true, 1)).toEqual(four);
  });
});
