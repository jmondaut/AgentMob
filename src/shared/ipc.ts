// IPC channel names — the only channels preload may use. Main validates every
// payload; the renderer never sees ipcRenderer itself.
export const IPC = {
  stateGet: "state:get",
  stateChanged: "state:changed",
  reposAdd: "repos:add",
  reposWorktrees: "repos:worktrees",
  sessionsCreate: "sessions:create",
  sessionsSetVisible: "sessions:set-visible",
  sessionsLaunch: "sessions:launch",
  termOpen: "term:open",
  termWrite: "term:write",
  termResize: "term:resize",
  termClose: "term:close",
  termData: "term:data",
  termExit: "term:exit",
} as const;
