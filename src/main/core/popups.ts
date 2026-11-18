// Pop-ups from a preview (SPEC §6): allowed, max one per session, shown inside the
// preview, same partition (so sign-in flows share cookies), `window.opener` kept.
import { isWebUrl } from "./url";

export type PopupDecision = { readonly action: "allow" } | { readonly action: "deny"; readonly reason: string };

/**
 * Whether a preview page may open `url` as a pop-up.
 * `fromPopup`: the request comes from the pop-up itself — nested pop-ups are
 * denied (the one-pop-up panel can't show a chain, and replacing the opener would
 * close the new pop-up with it).
 */
export function decidePopup(url: string, fromPopup: boolean): PopupDecision {
  if (fromPopup) return { action: "deny", reason: "nested pop-up" };
  // `window.open()` with no URL starts at about:blank and is scripted by the opener.
  if (url === "" || url === "about:blank") return { action: "allow" };
  if (!isWebUrl(url)) return { action: "deny", reason: "not a web URL" };
  return { action: "allow" };
}

/**
 * webPreferences for a pop-up's contents: the opener's partition (shared sign-in),
 * and every security invariant spelled out — never inherited by accident.
 */
export function popupWebPreferences(partition: string) {
  return {
    partition,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    webviewTag: false,
    safeDialogs: true,
  } as const;
}
