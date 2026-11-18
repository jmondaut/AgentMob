import { describe, expect, it } from "vitest";
import { initPrompt, isUnsafeInitRoot, riskyEntries } from "./repoInit";

describe("riskyEntries", () => {
  it("flags dependency, build and secret folders when there's no .gitignore", () => {
    expect(riskyEntries(["src", "node_modules", ".env.local", "README.md", "dist", ".venv"], false)).toEqual([".env.local", ".venv", "dist", "node_modules"]);
    expect(riskyEntries(["node_modules"], true)).toEqual([]);
    expect(riskyEntries(["environment.ts", "builder"], false)).toEqual([]);
  });
});

describe("initPrompt", () => {
  it("offers commit-the-files, empty commit or cancel, and warns about risky entries", () => {
    const p = initPrompt("workshop", ["index.html", "node_modules"], false);
    expect(p.message).toBe("workshop isn't a git repository yet. Initialize one?");
    expect(p.choices).toEqual(["commit-files", "empty", "cancel"]);
    expect(p.buttons).toHaveLength(3);
    expect(p.detail).toContain("node_modules");
    expect(initPrompt("w", ["index.html"], false).detail).not.toContain(".gitignore first");
  });
  it("an empty folder only gets an empty first commit", () => {
    expect(initPrompt("w", [], false).choices).toEqual(["empty", "cancel"]);
  });
});

describe("isUnsafeInitRoot", () => {
  it("refuses /, the home folder and its parents; allows folders inside home", () => {
    expect(isUnsafeInitRoot("/", "/Users/me")).toBe(true);
    expect(isUnsafeInitRoot("/Users", "/Users/me")).toBe(true);
    expect(isUnsafeInitRoot("/Users/me/", "/Users/me")).toBe(true);
    expect(isUnsafeInitRoot("/Users/me/Documents/workshop", "/Users/me")).toBe(false);
    expect(isUnsafeInitRoot("/Users/meg", "/Users/me")).toBe(false);
  });
});

describe("initPrompt for a repository without commits", () => {
  it("offers the first commit instead of git init, and counts the entries", () => {
    const p = initPrompt("w", ["a", "b"], true, true);
    expect(p.message).toContain("without any commit yet");
    expect(p.buttons[0]).toBe("Commit the files");
    expect(p.detail).toContain("2 items");
  });
});
