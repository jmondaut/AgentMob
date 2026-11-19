import { useEffect, useState } from "react";
import type { HookInstallStatus } from "@shared/types";

/** Offers to install the Claude Code status hook (SPEC §4); consent is asked by main. */
export function HookBanner({ needed }: { readonly needed: boolean }) {
  const [status, setStatus] = useState<HookInstallStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void window.agentmob.hooks.status().then((res) => {
      if (live && res.ok) setStatus(res.value);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!needed || !status || status.installed) return null;

  const install = async () => {
    setError("");
    const res = await window.agentmob.hooks.install();
    if (!res) return; // declined
    if (res.ok) setStatus(res.value);
    else setError(res.error);
  };

  return (
    <div className="hook-banner" data-testid="hook-banner">
      <p>Claude Code can report busy / waiting / idle to AgentMob through a hook.</p>
      <button type="button" className="sidebar-button" onClick={() => void install()} data-testid="install-hook">
        Install status hook…
      </button>
      {error && <p className="sidebar-notice">{error}</p>}
    </div>
  );
}
