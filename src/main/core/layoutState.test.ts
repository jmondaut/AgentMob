import { describe, expect, it } from "vitest";
import type { Session } from "@shared/types";
import { capOpenSessions, normalizeLayout } from "./layoutState";

const s = (id: string, visible: boolean, shownAt = 0, slot = 0): Session => ({
  id, name: null, repoPath: "/r", worktreePath: `/w/${id}`, branch: id, slot, port: 3100, agent: "shell", visible, shownAt,
});

describe("normalizeLayout", () => {
  it("keeps the stored order of visible sessions and drops hidden or unknown ids", () => {
    const sessions = [s("a", true), s("b", true), s("c", false)];
    expect(normalizeLayout(sessions, { order: ["b", "zz", "c", "a", "b"], perPage: 4 })).toEqual({ order: ["b", "a"], perPage: 4 });
  });

  it("appends newly visible sessions by the time they were shown", () => {
    const sessions = [s("a", true, 5), s("b", true, 30, 1), s("c", true, 20, 2)];
    expect(normalizeLayout(sessions, { order: ["a"], perPage: 4 }).order).toEqual(["a", "c", "b"]);
  });

  it("clamps tiles per page to 1–9", () => {
    expect(normalizeLayout([], { order: [], perPage: 0 }).perPage).toBe(1);
    expect(normalizeLayout([], { order: [], perPage: 40 }).perPage).toBe(9);
    expect(normalizeLayout([], { order: [], perPage: Number.NaN }).perPage).toBe(4);
  });
});

describe("capOpenSessions", () => {
  it("hides open sessions past the limit, keeping the first ones in layout order", () => {
    const sessions = Array.from({ length: 18 }, (_, i) => s(`s${i}`, true, i, i));
    const order = sessions.map((x) => x.id).reverse();
    const out = capOpenSessions(sessions, { order, perPage: 4 });
    expect(out.layout.order).toEqual(order.slice(0, 16));
    expect(out.sessions.filter((x) => !x.visible).map((x) => x.id)).toEqual(["s0", "s1"]);
  });
});
