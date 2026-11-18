// IPC handlers. Every handler checks that the call comes from the main window's
// own renderer (right webContents, top frame, app URL) and validates its payload.
import { dialog, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { IPC } from "@shared/ipc";
import type { Result } from "@shared/types";
import { isAppUrl } from "./core/navigation";
import { isAbsolutePath, isSessionId, isTermId, isTermSize, parseCreateSession, parseTerminalOpen } from "./core/validate";
import { isLaunchableAgent } from "./core/presets";
import type { Sessions } from "./sessions";
import type { Terminals } from "./terminals";

interface Deps {
  readonly getWindow: () => BrowserWindow | null;
  readonly rendererEntryUrl: string;
  readonly sessions: Sessions;
  readonly terminals: Terminals;
}

const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export function registerIpc(deps: Deps): void {
  const { sessions, terminals } = deps;

  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const win = deps.getWindow();
    const frame = e.senderFrame;
    return !!win && !win.isDestroyed() && e.sender === win.webContents && !!frame && frame === e.sender.mainFrame && isAppUrl(frame.url, deps.rendererEntryUrl);
  };

  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, (e, ...args) => {
      if (!trusted(e)) throw new Error(`untrusted sender for ${channel}`);
      return fn(e, ...args);
    });
  };
  const on = (channel: string, fn: (e: IpcMainEvent, ...args: unknown[]) => void) => {
    ipcMain.on(channel, (e, ...args) => {
      if (trusted(e)) fn(e, ...args);
    });
  };

  handle(IPC.stateGet, () => sessions.state());

  handle(IPC.reposAdd, async () => {
    const win = deps.getWindow();
    if (!win) return null;
    const picked = await dialog.showOpenDialog(win, {
      title: "Add a git repository",
      properties: ["openDirectory", "createDirectory"],
    });
    const dir = picked.filePaths[0];
    if (picked.canceled || !dir) return null;
    return sessions.addRepo(dir);
  });

  handle(IPC.reposWorktrees, (_e, repoPath) =>
    isAbsolutePath(repoPath) ? sessions.worktrees(repoPath) : fail("bad repo path"),
  );

  handle(IPC.sessionsCreate, (_e, raw) => {
    const req = parseCreateSession(raw);
    return req.ok ? sessions.create(req.value) : req;
  });

  handle(IPC.sessionsSetVisible, (_e, id, visible) =>
    isSessionId(id) && typeof visible === "boolean" ? sessions.setVisible(id, visible) : fail("bad request"),
  );

  handle(IPC.sessionsLaunch, (_e, id, agent) =>
    isSessionId(id) && isLaunchableAgent(agent) ? sessions.launch(id, agent) : fail("bad request"),
  );

  handle(IPC.termOpen, async (e, raw) => {
    const req = parseTerminalOpen(raw);
    if (!req.ok) return req;
    const session = sessions.get(req.value.sessionId);
    if (!session) return fail("unknown session");
    try {
      const termId = await terminals.open(e.sender, session, req.value.pane, req.value.cols, req.value.rows);
      return { ok: true, value: termId };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  on(IPC.termWrite, (e, termId, data) => {
    if (isTermId(termId) && typeof data === "string") terminals.write(e.sender, termId, data);
  });
  on(IPC.termResize, (e, termId, cols, rows) => {
    if (isTermId(termId) && isTermSize(cols, rows)) terminals.resize(e.sender, termId, cols as number, rows as number);
  });
  on(IPC.termClose, (e, termId) => {
    if (isTermId(termId)) terminals.close(e.sender, termId);
  });

  sessions.onChanged((state) => {
    const win = deps.getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(IPC.stateChanged, state);
  });
}
