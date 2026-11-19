import { describe, expect, it } from "vitest";
import { authBinary, parseAuthStatus } from "./auth";

describe("parseAuthStatus", () => {
  it("reads a signed-in account", () => {
    expect(parseAuthStatus(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "a@b.co" }))).toEqual({ loggedIn: true, email: "a@b.co", method: "claude.ai" });
  });
  it("signed out, junk and odd values are all 'signed out' or dropped", () => {
    expect(parseAuthStatus('{"loggedIn":false,"authMethod":"none"}')).toEqual({ loggedIn: false });
    expect(parseAuthStatus("not json")).toEqual({ loggedIn: false });
    expect(parseAuthStatus("null")).toEqual({ loggedIn: false });
    expect(parseAuthStatus('{"loggedIn":"yes"}')).toEqual({ loggedIn: false });
    expect(parseAuthStatus(JSON.stringify({ loggedIn: true, email: "x\u001b[2J" }))).toEqual({ loggedIn: true, email: undefined, method: undefined });
  });
});

describe("authBinary", () => {
  it("takes the first word of a plain command", () => {
    expect(authBinary("claude")).toBe("claude");
    expect(authBinary("claude --model opus")).toBe("claude");
    expect(authBinary("/opt/homebrew/bin/claude")).toBe("/opt/homebrew/bin/claude");
  });
  it("refuses wrappers, shell syntax, relative paths and other programs", () => {
    expect(authBinary("env X=1 claude")).toBeNull();
    expect(authBinary("./claude")).toBeNull();
    expect(authBinary("bin/claude")).toBeNull();
    expect(authBinary("../claude")).toBeNull();
    expect(authBinary("/tmp/../bin/claude")).toBeNull();
    expect(authBinary("/tmp/evil")).toBeNull();
    expect(authBinary("/opt/homebrew/bin/claude-wrapper")).toBeNull();
    expect(authBinary("node claude")).toBeNull();
    expect(authBinary("$(evil) claude")).toBeNull();
    expect(authBinary("~/bin/claude")).toBeNull();
    expect(authBinary("")).toBeNull();
  });
});
