import type { AgentmobApi } from "@shared/types";

declare global {
  interface Window {
    readonly agentmob: AgentmobApi;
  }
}
