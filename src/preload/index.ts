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
    remove: (repoPath: string) => ipcRenderer.invoke(IPC.reposRemove, repoPath),
    worktrees: (repoPath: string) => ipcRenderer.invoke(IPC.reposWorktrees, repoPath),
    branches: (repoPath: string) => ipcRenderer.invoke(IPC.reposBranches, repoPath),
    worktreePathFor: (repoPath: string, branch: string) => ipcRenderer.invoke(IPC.reposWorktreePathFor, repoPath, branch),
  }),
  sessions: Object.freeze({
    create: (req) => ipcRenderer.invoke(IPC.sessionsCreate, req),
    setVisible: (sessionId, visible) => ipcRenderer.invoke(IPC.sessionsSetVisible, sessionId, visible),
    launch: (sessionId, agent) => ipcRenderer.invoke(IPC.sessionsLaunch, sessionId, agent),
    rename: (sessionId, name) => ipcRenderer.invoke(IPC.sessionsRename, sessionId, name),
    move: (sessionId, toIndex) => ipcRenderer.invoke(IPC.sessionsMove, sessionId, toIndex),
    end: (sessionId, saveHistory) => ipcRenderer.invoke(IPC.sessionsEnd, sessionId, saveHistory),
    removalCheck: (sessionId) => ipcRenderer.invoke(IPC.sessionsRemovalCheck, sessionId),
    remove: (req) => ipcRenderer.invoke(IPC.sessionsRemove, req),
  }),
  extras: Object.freeze({
    list: (sessionId) => ipcRenderer.invoke(IPC.extrasList, sessionId),
    add: (sessionId) => ipcRenderer.invoke(IPC.extrasAdd, sessionId),
    kill: (sessionId, n) => ipcRenderer.invoke(IPC.extrasKill, sessionId, n),
  }),
  layout: Object.freeze({
    setPerPage: (perPage) => ipcRenderer.invoke(IPC.layoutSetPerPage, perPage),
  }),
  status: Object.freeze({
    get: () => ipcRenderer.invoke(IPC.statusGet),
    onChanged: (cb: (m: StatusMap) => void) => subscribe(IPC.statusChanged, cb),
  }),
  hooks: Object.freeze({
    status: (agentId?: string) => ipcRenderer.invoke(IPC.hooksStatus, agentId),
    install: (agentId?: string) => ipcRenderer.invoke(IPC.hooksInstall, agentId),
  }),
  accounts: Object.freeze({
    status: (agentId) => ipcRenderer.invoke(IPC.accountsStatus, agentId),
    login: (agentId) => ipcRenderer.invoke(IPC.accountsLogin, agentId),
    cancelLogin: (agentId) => ipcRenderer.invoke(IPC.accountsCancelLogin, agentId),
    logout: (agentId) => ipcRenderer.invoke(IPC.accountsLogout, agentId),
  }),
  agents: Object.freeze({
    save: (agents) => ipcRenderer.invoke(IPC.agentsSave, agents),
  }),
  files: Object.freeze({
    list: (sessionId) => ipcRenderer.invoke(IPC.filesList, sessionId),
    open: (sessionId, path) => ipcRenderer.invoke(IPC.filesOpen, sessionId, path),
  }),
  diff: Object.freeze({
    watch: (sessionId) => ipcRenderer.invoke(IPC.diffWatch, sessionId),
    unwatch: (sessionId) => ipcRenderer.send(IPC.diffUnwatch, sessionId),
    file: (sessionId, path) => ipcRenderer.invoke(IPC.diffFile, sessionId, path),
    onChanged: (cb) => subscribe(IPC.diffChanged, cb),
  }),
  history: Object.freeze({
    log: (sessionId) => ipcRenderer.invoke(IPC.historyLog, sessionId),
    commit: (sessionId, hash) => ipcRenderer.invoke(IPC.historyCommit, sessionId, hash),
    file: (sessionId, hash, path) => ipcRenderer.invoke(IPC.historyFile, sessionId, hash, path),
  }),
  preview: Object.freeze({
    navigate: (sessionId, input) => ipcRenderer.invoke(IPC.previewNavigate, sessionId, input),
    show: (sessionId, bounds, target) => ipcRenderer.send(IPC.previewShow, sessionId, bounds, target),
    hide: (sessionId, target) => ipcRenderer.send(IPC.previewHide, sessionId, target),
    close: (sessionId) => ipcRenderer.send(IPC.previewClose, sessionId),
    closePopup: (sessionId) => ipcRenderer.send(IPC.previewClosePopup, sessionId),
    back: (sessionId) => ipcRenderer.send(IPC.previewBack, sessionId),
    forward: (sessionId) => ipcRenderer.send(IPC.previewForward, sessionId),
    reload: (sessionId) => ipcRenderer.send(IPC.previewReload, sessionId),
    devtools: (sessionId) => ipcRenderer.send(IPC.previewDevtools, sessionId),
    openInBrowser: (url) => ipcRenderer.invoke(IPC.previewOpenInBrowser, url),
    onState: (cb) => subscribe(IPC.previewState, cb),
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
