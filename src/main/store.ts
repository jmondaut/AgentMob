// AppState persistence: `<userData>/state.json`, written atomically.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AppState, Repo, Session } from "@shared/types";
import { sanitizeStoredState } from "./core/validate";

interface StateFile {
  readonly version: 1;
  readonly repos: Repo[];
  readonly sessions: Session[];
}

export class Store {
  private readonly file: string;
  private state: StateFile;

  constructor(userDataDir: string) {
    this.file = join(userDataDir, "state.json");
    this.state = this.load();
  }

  get(): AppState {
    return { repos: this.state.repos, sessions: this.state.sessions };
  }

  update(fn: (s: { repos: Repo[]; sessions: Session[] }) => { repos: Repo[]; sessions: Session[] }): AppState {
    const next = fn({ repos: [...this.state.repos], sessions: [...this.state.sessions] });
    this.state = { version: 1, repos: next.repos, sessions: next.sessions };
    this.save();
    return this.get();
  }

  private load(): StateFile {
    if (!existsSync(this.file)) return { version: 1, repos: [], sessions: [] };
    try {
      return { version: 1, ...sanitizeStoredState(JSON.parse(readFileSync(this.file, "utf8"))) };
    } catch {
      // A corrupt file must not stop the app; keep it aside for inspection.
      renameSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      return { version: 1, repos: [], sessions: [] };
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    renameSync(tmp, this.file);
  }
}
