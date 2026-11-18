import { describe, expect, it } from "vitest";
import { isAppUrl } from "./navigation";

describe("isAppUrl", () => {
  const dev = "http://localhost:5173/";
  const prod = "file:///Applications/AgentMob.app/Contents/Resources/out/renderer/index.html";

  it("allows the dev server origin, any path", () => {
    expect(isAppUrl("http://localhost:5173/", dev)).toBe(true);
    expect(isAppUrl("http://localhost:5173/index.html#x", dev)).toBe(true);
  });

  it("blocks other origins and protocols in dev", () => {
    expect(isAppUrl("http://localhost:5174/", dev)).toBe(false);
    expect(isAppUrl("https://localhost:5173/", dev)).toBe(false);
    expect(isAppUrl("https://example.com/", dev)).toBe(false);
  });

  it("allows only the exact renderer file in prod", () => {
    expect(isAppUrl(`${prod}#/route`, prod)).toBe(true);
    expect(isAppUrl("file:///etc/passwd", prod)).toBe(false);
    expect(isAppUrl("http://localhost:5173/", prod)).toBe(false);
  });

  it("blocks script, data and blank URLs", () => {
    for (const entry of [dev, prod]) {
      expect(isAppUrl("javascript:alert(1)", entry)).toBe(false);
      expect(isAppUrl("data:text/html,<h1>x</h1>", entry)).toBe(false);
      expect(isAppUrl("about:blank", entry)).toBe(false);
    }
  });

  it("allows the same renderer file with a query or hash, blocks another host", () => {
    expect(isAppUrl(`${prod}?x=1`, prod)).toBe(true);
    expect(isAppUrl(prod.replace("file:///", "file://evil/"), prod)).toBe(false);
  });

  it("rejects garbage", () => {
    expect(isAppUrl("not a url", dev)).toBe(false);
    expect(isAppUrl(dev, "nope")).toBe(false);
  });
});
