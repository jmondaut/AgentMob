import { describe, expect, it } from "vitest";
import { matchFiles } from "./fileMatch";

const FILES = [
  "README.md",
  "src/main/diffService.ts",
  "src/main/core/diff.ts",
  "src/main/core/diff.test.ts",
  "src/renderer/src/DiffView.tsx",
  "src/renderer/src/PreviewPane.tsx",
  "docs/SPEC.md",
  "e2e/diff.spec.ts",
];
const paths = (q: string, limit?: number) => matchFiles(FILES, q, limit).map((m) => m.path);

describe("matchFiles", () => {
  it("returns nothing for an empty query", () => {
    expect(matchFiles(FILES, "")).toEqual([]);
    expect(matchFiles(FILES, "   ")).toEqual([]);
  });

  it("ranks a file name starting with the query first, shorter paths before longer", () => {
    expect(paths("diff")).toEqual([
      "src/main/core/diff.ts",
      "e2e/diff.spec.ts",
      "src/main/core/diff.test.ts",
      "src/renderer/src/DiffView.tsx",
      "src/main/diffService.ts",
    ]);
  });

  it("is case-insensitive", () => {
    expect(paths("spec")[0]).toBe("docs/SPEC.md");
  });

  it("matches folders too, after file names", () => {
    expect(paths("renderer")).toEqual(["src/renderer/src/DiffView.tsx", "src/renderer/src/PreviewPane.tsx"]);
  });

  it("matches letters in order (fuzzy) when nothing contains the query", () => {
    expect(paths("pvpn")).toEqual(["src/renderer/src/PreviewPane.tsx"]);
    expect(paths("zzz")).toEqual([]);
  });

  it("needs every space-separated word to match", () => {
    expect(paths("core test")).toEqual(["src/main/core/diff.test.ts"]);
    expect(paths("main ts")).toContain("src/main/diffService.ts");
    expect(paths("main md")).toEqual([]);
  });

  it("a query with a slash matches against the whole path", () => {
    expect(paths("core/d")).toEqual(["src/main/core/diff.ts", "src/main/core/diff.test.ts"]);
  });

  it("caps the number of results", () => {
    expect(paths("s", 3)).toHaveLength(3);
  });

  it("marks matched characters for highlighting", () => {
    const [m] = matchFiles(["src/DiffView.tsx"], "view");
    expect(m?.hits).toEqual([8, 9, 10, 11]);
  });
});
