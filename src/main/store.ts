// AppState persistence: `<userData>/state.json`, written atomically.
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULT_LAYOUT } from "@shared/layout";
import type { AppState, LayoutState, Repo, Session } from "@shared/types";
import { capOpenSessions, normalizeLayout } from "./core/layoutState";
import { sanitizeStoredState } from "./core/validate";
import { writeFileAtomic } from "./fsutil";

interface StateFile {
  readonly version: 1;
  readonly repos: Repo[];
  readonly sessions: Session[];
  readonly layout: LayoutState;
}

interface Draft {
  repos: Repo[];
  sessions: Session[];
  layout: LayoutState;
}

export class Store {
  private readonly file: string;
  private state: StateFile;

  constructor(userDataDir: string) {
    this.file = join(userDataDir, "state.json");
    this.state = this.load();
  }

  get(): AppState {
    return { repos: this.state.repos, sessions: this.state.sessions, layout: this.state.layout };
  }

  /** The layout is re-normalised on every update: its order lists exactly the open sessions. */
  update(fn: (s: Draft) => Draft): AppState {
    const next = fn({ repos: [...this.state.repos], sessions: [...this.state.sessions], layout: this.state.layout });
    this.state = { version: 1, repos: next.repos, sessions: next.sessions, layout: normalizeLayout(next.sessions, next.layout) };
    this.save();
    return this.get();
  }

  private load(): StateFile {
    if (!existsSync(this.file)) return { version: 1, repos: [], sessions: [], layout: DEFAULT_LAYOUT };
    try {
      const s = sanitizeStoredState(JSON.parse(readFileSync(this.file, "utf8")));
      return { version: 1, repos: s.repos, ...capOpenSessions(s.sessions, s.layout) };
    } catch {
      // A corrupt file must not stop the app; keep it aside for inspection.
      renameSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      return { version: 1, repos: [], sessions: [], layout: DEFAULT_LAYOUT };
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileAtomic(this.file, JSON.stringify(this.state, null, 2), 0o600);
  }
}
