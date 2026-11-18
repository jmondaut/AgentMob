import { describe, expect, it } from "vitest";
import type { AgentStatus } from "./types";
import { attentionOrder } from "./attention";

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
