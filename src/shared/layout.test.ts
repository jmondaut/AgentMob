import { describe, expect, it } from "vitest";
import { gridShape } from "./layout";

describe("gridShape", () => {
  it("lays out 0–4 tiles, 2×2 for 3 and 4", () => {
    expect(gridShape(0)).toEqual({ cols: 1, rows: 1 });
    expect(gridShape(1)).toEqual({ cols: 1, rows: 1 });
    expect(gridShape(2)).toEqual({ cols: 2, rows: 1 });
    expect(gridShape(3)).toEqual({ cols: 2, rows: 2 });
    expect(gridShape(4)).toEqual({ cols: 2, rows: 2 });
    expect(gridShape(9)).toEqual({ cols: 2, rows: 2 });
  });
});
