import { describe, expect, it } from "vitest";
import type { AgentStatus } from "./types";
import { attentionOrder, nextSeen } from "./attention";

describe("attentionOrder", () => {
  it("puts waiting first, then by slot", () => {
    const items: { slot: number; status: AgentStatus }[] = [
      { slot: 0, status: "busy" },
      { slot: 1, status: "waiting" },
      { slot: 2, status: "idle" },
      { slot: 3, status: "waiting" },
    ];
    expect(attentionOrder(items, (i) => i.status).map((i) => i.slot)).toEqual([1, 3, 0, 2]);
  });
});

describe("nextSeen", () => {
  const statuses = (m: Record<string, AgentStatus>) => (id: string) => m[id];

  it("marks the waiting session the user is in as seen", () => {
    const seen = nextSeen(new Set(), statuses({ a: "waiting", b: "waiting" }), "a");
    expect([...seen]).toEqual(["a"]);
  });

  it("ignores looking at a session that isn't waiting, or looking at nothing", () => {
    const empty = new Set<string>();
    expect(nextSeen(empty, statuses({ a: "busy" }), "a")).toBe(empty);
    expect(nextSeen(empty, statuses({ a: "waiting" }), null)).toBe(empty);
  });

  it("stays seen after the user looks away, while it keeps waiting", () => {
    const seen = nextSeen(new Set(["a"]), statuses({ a: "waiting", b: "idle" }), "b");
    expect([...seen]).toEqual(["a"]);
  });

  it("forgets a session once it stops waiting, so its next wait asks again", () => {
    const afterBusy = nextSeen(new Set(["a"]), statuses({ a: "busy" }), null);
    expect(afterBusy.size).toBe(0);
    expect(nextSeen(afterBusy, statuses({ a: "waiting" }), null).has("a")).toBe(false);
  });

  it("forgets removed sessions", () => {
    expect(nextSeen(new Set(["gone"]), statuses({}), null).size).toBe(0);
  });

  it("returns the same set when nothing changed (no re-render loop)", () => {
    const prev = new Set(["a"]);
    expect(nextSeen(prev, statuses({ a: "waiting" }), "a")).toBe(prev);
  });
});
