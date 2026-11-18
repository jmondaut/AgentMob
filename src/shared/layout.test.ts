import { describe, expect, it } from "vitest";
import type { Session } from "./types";
import { gridPlacement, indexForPage, moveInOrder, openSessions, pageCount, pageOfIndex, rowSizes } from "./layout";

describe("rowSizes", () => {
  it("grows progressively, fuller rows first", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(rowSizes)).toEqual([
      [], [1], [2], [2, 1], [2, 2], [3, 2], [3, 3], [3, 2, 2], [3, 3, 2], [3, 3, 3],
    ]);
  });
});

describe("gridPlacement", () => {
  it("gives every row's tiles an equal share of the width", () => {
    expect(gridPlacement(3)).toEqual({
      columns: 2,
      rows: 2,
      cells: [{ row: 1, column: 1, span: 1 }, { row: 1, column: 2, span: 1 }, { row: 2, column: 1, span: 2 }],
    });
    const five = gridPlacement(5);
    expect(five.columns).toBe(6);
    expect(five.cells.map((c) => [c.row, c.column, c.span])).toEqual([[1, 1, 2], [1, 3, 2], [1, 5, 2], [2, 1, 3], [2, 4, 3]]);
  });

  it("handles no tiles", () => {
    expect(gridPlacement(0)).toEqual({ columns: 1, rows: 1, cells: [] });
  });
});

describe("pages", () => {
  it("counts pages and finds a tile's page", () => {
    expect(pageCount(0, 4)).toBe(1);
    expect(pageCount(4, 4)).toBe(1);
    expect(pageCount(5, 4)).toBe(2);
    expect(pageCount(9, 1)).toBe(9);
    expect(pageOfIndex(3, 4)).toBe(0);
    expect(pageOfIndex(4, 4)).toBe(1);
  });

  it("lists open sessions in layout order", () => {
    const mk = (id: string, visible: boolean) => ({ id, visible }) as Session;
    const sessions = [mk("a", true), mk("b", true), mk("c", false)];
    expect(openSessions(sessions, { order: ["b", "c", "a"], perPage: 4 }).map((s) => s.id)).toEqual(["b", "a"]);
  });
});

describe("moveInOrder", () => {
  const order = ["a", "b", "c", "d", "e"];
  it("moves a tile into another tile's place", () => {
    expect(moveInOrder(order, "a", 3)).toEqual(["b", "c", "d", "a", "e"]);
    expect(moveInOrder(order, "e", 0)).toEqual(["e", "a", "b", "c", "d"]);
  });
  it("clamps and ignores unknown ids", () => {
    expect(moveInOrder(order, "b", 99)).toEqual(["a", "c", "d", "e", "b"]);
    expect(moveInOrder(order, "b", -3)).toEqual(["b", "a", "c", "d", "e"]);
    expect(moveInOrder(order, "zz", 0)).toEqual(order);
  });
  it("drops on a page tab at the end of that page", () => {
    // 2 per page: [a b] [c d] [e]. Dropped on page 1, a becomes its last tile: [b c] [d a] [e].
    const to = indexForPage(order, "a", 1, 2);
    expect(moveInOrder(order, "a", to)).toEqual(["b", "c", "d", "a", "e"]);
    expect(moveInOrder(order, "e", indexForPage(order, "e", 0, 2))).toEqual(["a", "e", "b", "c", "d"]);
    expect(indexForPage(order, "a", 9, 2)).toBe(4);
  });
});
