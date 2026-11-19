import { useEffect, useState, type FormEvent } from "react";
import type { AccountAuth, AgentConfig, HookInstallStatus } from "@shared/types";
import { newAgentId } from "@shared/agents";

interface Props {
  readonly agents: readonly AgentConfig[];
  readonly onClose: () => void;
}

/** A row being edited: the folder is kept as typed ("~/.claude-work"), main resolves it. */
interface Draft {
  readonly id: string;
  readonly name: string;
  readonly command: string;
  readonly kind: "claude" | "other";
  readonly claudeConfigDir: string;
  readonly builtin: boolean;
}

const toDraft = (a: AgentConfig): Draft => ({ ...a, claudeConfigDir: a.claudeConfigDir ?? "" });

/** Agents settings (SPEC §2): what each agent types, and Claude Code accounts. */
export function AgentsDialog({ agents, onClose }: Props) {
  const [rows, setRows] = useState<Draft[]>(() => agents.map(toDraft));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const update = (id: string, patch: Partial<Draft>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const uniqueName = (base: string) => {
    const names = new Set(rows.map((r) => r.name.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let n = 2; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  };
  const add = (kind: "claude" | "other") => {
    const name = uniqueName(kind === "claude" ? "Claude (work)" : "New agent");
    const id = newAgentId(name, rows.map((r) => r.id));
    const folder = kind === "claude" ? `~/.${id}` : "";
    setRows((rs) => [...rs, { id, name, command: kind === "claude" ? "claude" : "", kind, claudeConfigDir: folder, builtin: false }]);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    // A new row takes its id from the name it's saved with ("Aider" → aider); saved ones keep theirs.
    const ids: string[] = rows.filter((r) => agents.some((a) => a.id === r.id)).map((r) => r.id);
    const list = rows.map((r) => {
      const id = agents.some((a) => a.id === r.id) ? r.id : newAgentId(r.name, ids);
      if (!ids.includes(id)) ids.push(id);
      return { ...r, id, claudeConfigDir: r.claudeConfigDir.trim() || null };
    });
    const res = await window.agentmob.agents.save(list);
    setBusy(false);
    if (res.ok) onClose();
    else setError(res.error);
  };

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <form className="dialog dialog-wide agents-dialog" data-testid="agents-dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => void save(e)}>
        <h2>Agents</h2>
        <p className="dialog-text">
          Starting an agent types its command into the session's agent pane. A <strong>Claude Code account</strong> has its own
          folder (<code>CLAUDE_CONFIG_DIR</code>) with its own login, settings, history and MCP servers — e.g. one for work and
          one for personal use. Sign in from here and the login is saved in that folder.
        </p>

        <div className="agents-list">
          {rows.map((r) => {
            const saved = agents.find((a) => a.id === r.id);
            // The hook can be set up once this account folder is saved (rows start with the saved, resolved folder).
            const savedAsIs = !!saved && saved.kind === "claude" && (saved.claudeConfigDir ?? "") === r.claudeConfigDir;
            return (
              <div className="agent-row" key={r.id} data-testid="agent-row" data-agent-id={r.id} data-kind={r.kind}>
                <input
                  className="agent-name"
                  value={r.name}
                  onChange={(e) => update(r.id, { name: e.target.value })}
                  placeholder="Name"
                  aria-label="Name"
                  maxLength={40}
                  data-testid="agent-name"
                />
                <input
                  className="agent-command mono"
                  value={r.command}
                  onChange={(e) => update(r.id, { command: e.target.value })}
                  placeholder="Command, e.g. aider --model sonnet"
                  aria-label="Command"
                  maxLength={500}
                  spellCheck={false}
                  data-testid="agent-command"
                />
                {r.builtin ? (
                  <span className="agent-builtin" title="Built in: rename it or change its command; it can't be removed">
                    built in
                  </span>
                ) : (
                  <button type="button" className="link-button agent-remove" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} data-testid="agent-remove">
                    Remove
                  </button>
                )}
                {r.kind === "claude" && (
                  <div className="agent-account">
                    <label className="agent-folder">
                      Account folder
                      <input
                        className="mono"
                        value={r.claudeConfigDir}
                        onChange={(e) => update(r.id, { claudeConfigDir: e.target.value })}
                        placeholder="default account (~/.claude)"
                        spellCheck={false}
                        data-testid="agent-folder"
                      />
                    </label>
                    {savedAsIs ? (
                      <>
                        <SignIn agentId={r.id} />
                        <HookStatus agentId={r.id} />
                      </>
                    ) : (
                      <span className="muted">Save, then sign in and set up its status hook here.</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="agents-add">
          <button type="button" className="link-button" onClick={() => add("claude")} data-testid="add-claude-account">
            + Add Claude Code account
          </button>
          <button type="button" className="link-button" onClick={() => add("other")} data-testid="add-agent">
            + Add agent
          </button>
        </div>

        {error && (
          <p className="dialog-error" data-testid="agents-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy} data-testid="agents-save">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

/** "Status hook: installed" or an Install button, for one Claude Code account. */
function HookStatus({ agentId }: { readonly agentId: string }) {
  const [status, setStatus] = useState<HookInstallStatus | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void window.agentmob.hooks.status(agentId).then((res) => {
      if (!live) return;
      if (res.ok) setStatus(res.value);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [agentId]);

  const install = async () => {
    setError("");
    const res = await window.agentmob.hooks.install(agentId);
    if (!res) return; // declined
    if (res.ok) setStatus(res.value);
    else setError(res.error);
  };

  if (error) return <span className="dialog-error">{error}</span>;
  if (!status) return <span className="muted">…</span>;
  return status.installed ? (
    <span className="agent-hook-ok" title={status.settingsPath} data-testid="agent-hook" data-installed="true">
      ✓ Status hook installed
    </span>
  ) : (
    <button type="button" className="link-button" onClick={() => void install()} title={status.settingsPath} data-testid="agent-hook" data-installed="false">
      Install status hook…
    </button>
  );
}

/** "Signed in as …" with Sign out, or a Sign in button, for one Claude Code account. */
function SignIn({ agentId }: { readonly agentId: string }) {
  const [auth, setAuth] = useState<AccountAuth | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    // A main process started before this feature has no `accounts` API: say so, don't hang.
    const api = window.agentmob.accounts as typeof window.agentmob.accounts | undefined;
    void (api ? api.status(agentId) : Promise.reject(new Error("Restart AgentMob to enable sign-in."))).then(
      (res) => {
        if (!live) return;
        if (res.ok) setAuth(res.value);
        else setError(res.error);
      },
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
      void api?.cancelLogin(agentId);
    };
  }, [agentId]);

  const login = async () => {
    setError("");
    setSigningIn(true);
    const res = await window.agentmob.accounts.login(agentId);
    setSigningIn(false);
    if (!res) return; // declined in the confirmation dialog
    if (res.ok) setAuth(res.value);
    else setError(res.error);
  };
  const logout = async () => {
    setError("");
    const res = await window.agentmob.accounts.logout(agentId);
    if (!res) return; // declined
    if (res.ok) setAuth(res.value);
    else setError(res.error);
  };

  if (signingIn)
    return (
      <span className="muted" data-testid="agent-signin" data-state="signing-in">
        Finish signing in in your browser…{" "}
        <button type="button" className="link-button" onClick={() => void window.agentmob.accounts.cancelLogin(agentId)} data-testid="agent-signin-cancel">
          Cancel
        </button>
      </span>
    );
  return (
    <span className="agent-signin" data-testid="agent-signin" data-state={auth ? (auth.loggedIn ? "signed-in" : "signed-out") : "loading"}>
      {!auth ? (
        error ? null : <span className="muted">…</span>
      ) : auth.loggedIn ? (
        <>
          <span className="agent-hook-ok">✓ Signed in{auth.email ? ` as ${auth.email}` : ""}</span>{" "}
          <button type="button" className="link-button" onClick={() => void logout()} data-testid="agent-signout">
            Sign out…
          </button>
        </>
      ) : (
        <button type="button" className="link-button" onClick={() => void login()} data-testid="agent-login">
          Sign in…
        </button>
      )}
      {error && <span className="dialog-error"> {error}</span>}
    </span>
  );
}
