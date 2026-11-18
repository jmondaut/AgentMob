import { describe, expect, it } from "vitest";
import { isCommitHash, MAX_MESSAGE, parseDetail, parseLog } from "./history";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const rec = (...f: string[]) => f.join("\x1f");

describe("isCommitHash", () => {
  it("accepts full SHA-1 and SHA-256 ids only", () => {
    expect(isCommitHash(A)).toBe(true);
    expect(isCommitHash("f".repeat(64))).toBe(true);
    expect(isCommitHash("abc123")).toBe(false);
    expect(isCommitHash("A".repeat(40))).toBe(false);
    expect(isCommitHash("--output=/tmp/x")).toBe(false);
    expect(isCommitHash("HEAD")).toBe(false);
    expect(isCommitHash(42)).toBe(false);
  });
});

describe("parseLog", () => {
  it("parses NUL-separated records, marks the branch's own commits", () => {
    const out = [rec(A, "aaaaaaa", "Ada", "1700000100", B, "Add thing"), rec(B, "bbbbbbb", "Bob", "1700000000", `${C} ${A}`, "Merge x"), rec(C, "ccccccc", "Cy", "1600000000", "", "Root")].join("\0") + "\0";
    const log = parseLog(out, new Set([A]));
    expect(log).toHaveLength(3);
    expect(log[0]).toEqual({ hash: A, short: "aaaaaaa", author: "Ada", time: 1700000100, parents: 1, subject: "Add thing", mine: true });
    expect(log[1]?.parents).toBe(2);
    expect(log[1]?.mine).toBe(false);
    expect(log[2]?.parents).toBe(0);
  });

  it("keeps separators inside a subject and skips junk", () => {
    const out = `${rec(A, "a", "x", "1", "", "one\x1ftwo")}\0garbage\0${rec("nothex", "n", "x", "1", "", "s")}\0`;
    const log = parseLog(out, new Set());
    expect(log).toHaveLength(1);
    expect(log[0]?.subject).toBe("one\x1ftwo");
  });

  it("tolerates the newline git puts between -z records", () => {
    const out = `${rec(A, "a", "x", "1", "", "s1")}\0\n${rec(B, "b", "x", "2", A, "s2")}\0`;
    expect(parseLog(out, new Set()).map((c) => c.hash)).toEqual([A, B]);
  });
});

describe("parseDetail", () => {
  it("parses the full message and parents", () => {
    const d = parseDetail(rec(A, "Ada", "1700000100", `${B} ${C}`, "Subject\n\nBody line\n\n"));
    expect(d).toEqual({ hash: A, author: "Ada", time: 1700000100, parents: [B, C], message: "Subject\n\nBody line" });
  });

  it("cuts a huge message", () => {
    const d = parseDetail(rec(A, "Ada", "1", "", "x".repeat(MAX_MESSAGE + 10)));
    expect(d?.message.length).toBeLessThan(MAX_MESSAGE + 30);
    expect(d?.message).toMatch(/message cut\)$/);
  });

  it("handles a root commit and rejects junk", () => {
    expect(parseDetail(rec(A, "Ada", "1", "", "Root"))?.parents).toEqual([]);
    expect(parseDetail("nope")).toBeNull();
  });
});
