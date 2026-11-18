import { describe, expect, it } from "vitest";
import { repoRemovalPrompt } from "./repoRemoval";

describe("repoRemovalPrompt", () => {
  it("says nothing on disk is deleted", () => {
    const p = repoRemovalPrompt("demo", 2, 0, "/code/demo");
    expect(p.message).toBe("Remove demo from AgentMob?");
    expect(p.detail).toContain("Nothing is deleted: /code/demo");
    expect(p.detail).toContain("2 sessions leave the sidebar (nothing is running in them)");
    expect(p.buttons).toEqual(["Remove", "Cancel"]);
    expect(p.checkboxLabel).toBeUndefined();
  });

  it("warns about running sessions and offers to save their history", () => {
    const p = repoRemovalPrompt("demo", 3, 1, "/code/demo");
    expect(p.detail).toContain("1 session still running will be stopped");
    expect(p.detail).toContain("all 3 leave the sidebar");
    expect(p.buttons[0]).toBe("Stop and remove");
    expect(p.checkboxLabel).toBe("Save their terminal history first");
  });

  it("words the single-session cases", () => {
    expect(repoRemovalPrompt("demo", 1, 1, "/d").detail).toContain("1 session still running will be stopped (agent and shell), and it leaves");
    expect(repoRemovalPrompt("demo", 1, 0, "/d").detail).toContain("Its 1 session leaves the sidebar (nothing is running in it)");
    expect(repoRemovalPrompt("demo", 0, 0, "/d").detail).toContain("It has no sessions.");
  });
});
