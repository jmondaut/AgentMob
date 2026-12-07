import { describe, expect, it } from "vitest";
import { editorCommand, isEditorCommand, isInside, isOfferablePath, parseLsFilesZ, vimEditCommand } from "./files";

describe("parseLsFilesZ", () => {
  it("lists each file once, drops nested repos and unsafe names", () => {
    const out = ["README.md", "src/a.ts", "src/a.ts", "nested/", "bad\nname", "../x", "with space.txt", ""].join("\0");
    expect(parseLsFilesZ(out)).toEqual({ files: ["README.md", "src/a.ts", "with space.txt"], truncated: false });
  });

  it("cuts at the cap and says so", () => {
    expect(parseLsFilesZ("a\0b\0c\0", 2)).toEqual({ files: ["a", "b"], truncated: true });
    expect(parseLsFilesZ("a\0b\0", 2)).toEqual({ files: ["a", "b"], truncated: false });
  });
});

describe("isOfferablePath", () => {
  it("accepts relative printable paths only", () => {
    expect(isOfferablePath("src/it's here.ts")).toBe(true);
    expect(isOfferablePath("/etc/passwd")).toBe(false);
    expect(isOfferablePath("a/../b")).toBe(false);
    expect(isOfferablePath("a\tb")).toBe(false);
    expect(isOfferablePath(42)).toBe(false);
  });
});

describe("isInside", () => {
  it("only paths under the root, never the root's look-alike sibling", () => {
    expect(isInside("/w/demo", "/w/demo/src/a.ts")).toBe(true);
    expect(isInside("/w/demo/", "/w/demo/a")).toBe(true);
    expect(isInside("/w/demo", "/w/demo-other/a")).toBe(false);
    expect(isInside("/w/demo", "/w/demo")).toBe(false);
    expect(isInside("/w/demo", "/home/me/.ssh/id_rsa")).toBe(false);
  });
});

describe("editor", () => {
  it("starts vim with -- so a file name is never an option, swap files out of the worktree", () => {
    expect(editorCommand("-c")).toEqual(["vim", "--cmd", "set directory^=$AGENTMOB_VIM_SWAP//", "--", "-c"]);
  });

  it("recognises vim in the foreground", () => {
    expect(isEditorCommand("vim")).toBe(true);
    expect(isEditorCommand("nvim")).toBe(true);
    expect(isEditorCommand("/usr/bin/vim\n")).toBe(true);
    expect(isEditorCommand("bash")).toBe(false);
    expect(isEditorCommand("vimdiff-helper")).toBe(false);
  });

  it("switches file with a quoted, escaped :edit that asks about unsaved changes", () => {
    expect(vimEditCommand("src/a b.ts")).toBe(":execute 'confirm edit ' . fnameescape('src/a b.ts')");
    expect(vimEditCommand("it's|x")).toBe(":execute 'confirm edit ' . fnameescape('it''s|x')");
  });
});
