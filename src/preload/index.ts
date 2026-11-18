import { contextBridge } from "electron";
import { APP_VERSION_ARG, type AgentmobApi } from "@shared/types";

const appVersion =
  process.argv.find((a) => a.startsWith(APP_VERSION_ARG))?.slice(APP_VERSION_ARG.length) ?? "";

// Sandboxed preload: only `electron` (contextBridge/ipcRenderer) is available here.
// Each capability is a named, typed function — never a generic IPC passthrough.
const api: AgentmobApi = Object.freeze({
  platform: process.platform,
  versions: Object.freeze({
    app: appVersion,
    electron: process.versions.electron ?? "",
  }),
});

contextBridge.exposeInMainWorld("agentmob", api);
