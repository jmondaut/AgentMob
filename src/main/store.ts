// AppState persistence: `<userData>/state.json`, written atomically.
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULT_LAYOUT } from "@shared/layout";
import type { AgentConfig, AppState, LayoutState, Repo, Session } from "@shared/types";
import { loadAgents } from "./core/presets";
import { capOpenSessions, normalizeLayout } from "./core/layoutState";
import { sanitizeStoredState } from "./core/validate";
import { writeFileAtomic } from "./fsutil";

interface StateFile {
  readonly version: 1;
  /** Since iteration 17; absent before (→ the built-in agents). */
  readonly agents: AgentConfig[];
  readonly repos: Repo[];
  readonly sessions: Session[];
  readonly layout: LayoutState;
}

interface Draft {
  agents: AgentConfig[];
  repos: Repo[];
  sessions: Session[];
  layout: LayoutState;
}

export class Store {
  private readonly file: string;
  private state: StateFile;

  /** `home`: where Claude account folders may live (validated on load). */
  constructor(
    userDataDir: string,
    private readonly home: string,
  ) {
    this.file = join(userDataDir, "state.json");
    this.state = this.load();
  }

  get(): AppState {
    return { agents: this.state.agents, repos: this.state.repos, sessions: this.state.sessions, layout: this.state.layout };
  }

  /** The layout is re-normalised on every update: its order lists exactly the open sessions. */
  update(fn: (s: Draft) => Draft): AppState {
    const next = fn({ agents: [...this.state.agents], repos: [...this.state.repos], sessions: [...this.state.sessions], layout: this.state.layout });
    this.state = { version: 1, agents: next.agents, repos: next.repos, sessions: next.sessions, layout: normalizeLayout(next.sessions, next.layout) };
    this.save();
    return this.get();
  }

  private load(): StateFile {
    const fresh = (): StateFile => ({ version: 1, agents: loadAgents(undefined, this.home), repos: [], sessions: [], layout: DEFAULT_LAYOUT });
    if (!existsSync(this.file)) return fresh();
    try {
      const raw: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      const s = sanitizeStoredState(raw);
      const agents = loadAgents(typeof raw === "object" && raw !== null ? (raw as { agents?: unknown }).agents : undefined, this.home);
      return { version: 1, agents, repos: s.repos, ...capOpenSessions(s.sessions, s.layout) };
    } catch {
      // A corrupt file must not stop the app; keep it aside for inspection.
      renameSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      return fresh();
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, JSON.stringify(this.state, null, 2), 0o600);
  }
}
