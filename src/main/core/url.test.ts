import { describe, expect, it } from "vitest";
import { isPreviewNavigationAllowed, isPreviewSubframeAllowed, isWebUrl, normalizeUrl } from "./url";

describe("normalizeUrl", () => {
  it("turns local hosts into plain-HTTP URLs (SPEC §6)", () => {
    expect(normalizeUrl("localhost:3200")).toBe("http://localhost:3200/");
    expect(normalizeUrl("localhost:3200/app?x=1#h")).toBe("http://localhost:3200/app?x=1#h");
    expect(normalizeUrl("127.0.0.1:5173")).toBe("http://127.0.0.1:5173/");
    expect(normalizeUrl("[::1]:8080")).toBe("http://[::1]:8080/");
    expect(normalizeUrl("app.localhost:3000")).toBe("http://app.localhost:3000/");
    expect(normalizeUrl("localhost")).toBe("http://localhost/");
  });
  it("accepts a bare port", () => {
    expect(normalizeUrl("3200")).toBe("http://localhost:3200/");
    expect(normalizeUrl(":3200/x")).toBe("http://localhost:3200/x");
    expect(normalizeUrl("99999")).toBeNull();
  });
  it("uses https for other hosts", () => {
    expect(normalizeUrl("example.com")).toBe("https://example.com/");
    expect(normalizeUrl("docs.example.com/a b")).toBeNull(); // spaces: not a URL
    expect(normalizeUrl("sub.example.co.uk/path")).toBe("https://sub.example.co.uk/path");
  });
  it("passes full http(s) URLs through and trims", () => {
    expect(normalizeUrl("  https://example.com/x  ")).toBe("https://example.com/x");
    expect(normalizeUrl("HTTP://LOCALHOST:3000")).toBe("http://localhost:3000/");
  });
  it("refuses every other scheme and junk", () => {
    for (const bad of ["", "   ", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "about:blank", "chrome://gpu", "ftp://x.com", "view-source:https://x.com", "hello", "not a url"]) {
      expect(normalizeUrl(bad), bad).toBeNull();
    }
  });
});

describe("isWebUrl / isPreviewNavigationAllowed", () => {
  it("allow only http(s) with a host", () => {
    expect(isWebUrl("http://localhost:3000/")).toBe(true);
    expect(isWebUrl("https://example.com")).toBe(true);
    for (const bad of ["file:///x", "javascript:1", "http://", "mailto:a@b.c", 42, null]) expect(isWebUrl(bad), String(bad)).toBe(false);
  });
  it("lets previews show about:blank too", () => {
    expect(isPreviewNavigationAllowed("about:blank")).toBe(true);
    expect(isPreviewNavigationAllowed("file:///etc/passwd")).toBe(false);
  });
});

describe("isPreviewSubframeAllowed", () => {
  it("allows web and in-page frames, never local files or browser pages", () => {
    for (const ok of ["https://x.com", "about:blank", "about:srcdoc", "blob:http://localhost:3000/uuid", "data:text/html,hi"]) expect(isPreviewSubframeAllowed(ok), ok).toBe(true);
    for (const bad of ["file:///etc/passwd", "chrome://settings", "devtools://x", "javascript:1", "blob:file:///x"]) expect(isPreviewSubframeAllowed(bad), bad).toBe(false);
  });
});
