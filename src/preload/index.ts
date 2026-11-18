import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { APP_VERSION_ARG, type AgentmobApi, type AppState, type StatusMap, type Unsubscribe } from "@shared/types";
import { IPC } from "@shared/ipc";

// Sandboxed preload: only `electron` is available here. Each capability is a named,
// typed function bound to one channel — never a generic IPC passthrough. Main
// validates the sender and every argument.

const appVersion =
  process.argv.find((a) => a.startsWith(APP_VERSION_ARG))?.slice(APP_VERSION_ARG.length) ?? "";

function subscribe<A extends unknown[]>(channel: string, cb: (...args: A) => void): Unsubscribe {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: AgentmobApi = {
  platform: process.platform,
  versions: Object.freeze({
    app: appVersion,
    electron: process.versions.electron ?? "",
  }),
  state: Object.freeze({
    get: () => ipcRenderer.invoke(IPC.stateGet),
    onChanged: (cb: (s: AppState) => void) => subscribe(IPC.stateChanged, cb),
  }),
  repos: Object.freeze({
    add: () => ipcRenderer.invoke(IPC.reposAdd),
    worktrees: (repoPath: string) => ipcRenderer.invoke(IPC.reposWorktrees, repoPath),
  }),
  sessions: Object.freeze({
    create: (req) => ipcRenderer.invoke(IPC.sessionsCreate, req),
    setVisible: (sessionId, visible) => ipcRenderer.invoke(IPC.sessionsSetVisible, sessionId, visible),
    launch: (sessionId, agent) => ipcRenderer.invoke(IPC.sessionsLaunch, sessionId, agent),
  }),
  status: Object.freeze({
    get: () => ipcRenderer.invoke(IPC.statusGet),
    onChanged: (cb: (m: StatusMap) => void) => subscribe(IPC.statusChanged, cb),
  }),
  hooks: Object.freeze({
    status: () => ipcRenderer.invoke(IPC.hooksStatus),
    install: () => ipcRenderer.invoke(IPC.hooksInstall),
  }),
  diff: Object.freeze({
    watch: (sessionId) => ipcRenderer.invoke(IPC.diffWatch, sessionId),
    unwatch: (sessionId) => ipcRenderer.send(IPC.diffUnwatch, sessionId),
    file: (sessionId, path) => ipcRenderer.invoke(IPC.diffFile, sessionId, path),
    onChanged: (cb) => subscribe(IPC.diffChanged, cb),
  }),
  terminals: Object.freeze({
    open: (req) => ipcRenderer.invoke(IPC.termOpen, req),
    write: (termId, data) => ipcRenderer.send(IPC.termWrite, termId, data),
    resize: (termId, cols, rows) => ipcRenderer.send(IPC.termResize, termId, cols, rows),
    close: (termId) => ipcRenderer.send(IPC.termClose, termId),
    onData: (cb) => subscribe(IPC.termData, cb),
    onExit: (cb) => subscribe(IPC.termExit, cb),
  }),
};

contextBridge.exposeInMainWorld("agentmob", Object.freeze(api));
