import { describe, expect, it } from "vitest";
import { decidePopup, popupWebPreferences } from "./popups";

describe("decidePopup", () => {
  it("allows web pop-ups and scripted about:blank ones from the page", () => {
    expect(decidePopup("https://accounts.example.com/oauth", false)).toEqual({ action: "allow" });
    expect(decidePopup("http://localhost:3000/popup", false)).toEqual({ action: "allow" });
    expect(decidePopup("", false)).toEqual({ action: "allow" });
    expect(decidePopup("about:blank", false)).toEqual({ action: "allow" });
  });
  it("denies other schemes and nested pop-ups", () => {
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "chrome://settings", "data:text/html,x"]) {
      expect(decidePopup(bad, false).action, bad).toBe("deny");
    }
    expect(decidePopup("https://example.com", true)).toEqual({ action: "deny", reason: "nested pop-up" });
  });
});

describe("popupWebPreferences", () => {
  it("keeps the opener's partition and spells out every security invariant", () => {
    const p = popupWebPreferences("persist:agentmob-0123456789");
    expect(p).toEqual({
      partition: "persist:agentmob-0123456789",
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      webviewTag: false,
      safeDialogs: true,
    });
    expect("preload" in p).toBe(false);
  });
});
