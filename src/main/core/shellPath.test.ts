import { describe, expect, it } from "vitest";
import { isTrustedDir, loginShell, mergePath, parseShellPath, SHELL_PATH_COMMAND } from "./shellPath";

describe("parseShellPath", () => {
  it("reads PATH between the markers, ignoring what rc files print around it", () => {
    const out = "Welcome!\nnvm: using v24\n__AGENTMOB_PATH__/Users/me/.nvm/bin:/opt/homebrew/bin:/usr/bin__AGENTMOB_PATH__\nbye";
    expect(parseShellPath(out)).toEqual(["/Users/me/.nvm/bin", "/opt/homebrew/bin", "/usr/bin"]);
  });

  it("drops relative and empty entries", () => {
    expect(parseShellPath("__AGENTMOB_PATH__.:bin::/usr/bin:~/x__AGENTMOB_PATH__")).toEqual(["/usr/bin"]);
  });

  it("returns null without both markers or without an absolute entry", () => {
    expect(parseShellPath("")).toBeNull();
    expect(parseShellPath("__AGENTMOB_PATH__/usr/bin")).toBeNull();
    expect(parseShellPath("__AGENTMOB_PATH__.:bin__AGENTMOB_PATH__")).toBeNull();
  });

  it("the command prints markers around $PATH", () => {
    expect(SHELL_PATH_COMMAND).toContain('"$PATH"');
    expect(SHELL_PATH_COMMAND.match(/__AGENTMOB_PATH__/g)).toHaveLength(2);
  });
});

describe("mergePath", () => {
  it("puts the login shell's entries first and keeps the rest once", () => {
    expect(mergePath(["/opt/homebrew/bin", "/usr/bin"], "/usr/bin:/bin:relative")).toBe("/opt/homebrew/bin:/usr/bin:/bin");
    expect(mergePath(["/a"], undefined)).toBe("/a");
  });
});

describe("loginShell", () => {
  it("uses $SHELL only when it's a plain absolute path", () => {
    expect(loginShell("/opt/homebrew/bin/fish")).toBe("/opt/homebrew/bin/fish");
    expect(loginShell(undefined)).toBe("/bin/zsh");
    expect(loginShell("zsh")).toBe("/bin/zsh");
    expect(loginShell("/bin/zsh; rm -rf /")).toBe("/bin/zsh");
    expect(loginShell("/tmp/../bin/sh")).toBe("/bin/zsh");
  });
});

describe("isTrustedDir", () => {
  const dir = (uid: number, mode: number) => ({ uid, mode: 0o040000 | mode, isDirectory: true });
  it("accepts folders owned by the user or root that others can't write", () => {
    expect(isTrustedDir(dir(501, 0o755), 501)).toBe(true);
    expect(isTrustedDir(dir(0, 0o755), 501)).toBe(true);
  });
  it("rejects group/world-writable folders, other owners and files", () => {
    expect(isTrustedDir(dir(501, 0o775), 501)).toBe(false);
    expect(isTrustedDir(dir(0, 0o1777), 501)).toBe(false);
    expect(isTrustedDir(dir(502, 0o755), 501)).toBe(false);
    expect(isTrustedDir({ uid: 501, mode: 0o100755, isDirectory: false }, 501)).toBe(false);
  });
});
