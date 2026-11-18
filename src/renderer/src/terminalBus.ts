// One IPC subscription for all terminals, dispatched by terminal id. Main may send
// data for a terminal before `open()` has resolved in the renderer (the scrollback
// replay goes out first), so data for not-yet-claimed ids is buffered.

type DataHandler = (data: string) => void;
type ExitHandler = (code: number) => void;

const handlers = new Map<string, { data: DataHandler; exit: ExitHandler }>();
const pending = new Map<string, string[]>();
const MAX_PENDING_IDS = 64;
let subscribed = false;

function ensureSubscribed(): void {
  if (subscribed) return;
  subscribed = true;
  window.agentmob.terminals.onData((termId, data) => {
    const h = handlers.get(termId);
    if (h) {
      h.data(data);
      return;
    }
    const queue = pending.get(termId) ?? [];
    queue.push(data);
    pending.set(termId, queue);
    if (pending.size > MAX_PENDING_IDS) {
      const oldest = pending.keys().next().value;
      if (oldest !== undefined) pending.delete(oldest);
    }
  });
  window.agentmob.terminals.onExit((termId, code) => handlers.get(termId)?.exit(code));
}

/** Must be called before `open()` so early data is captured. */
export function initTerminalBus(): void {
  ensureSubscribed();
}

export function claimTerminal(termId: string, data: DataHandler, exit: ExitHandler): () => void {
  ensureSubscribed();
  handlers.set(termId, { data, exit });
  const queued = pending.get(termId);
  if (queued) {
    pending.delete(termId);
    for (const chunk of queued) data(chunk);
  }
  return () => {
    handlers.delete(termId);
    pending.delete(termId);
  };
}
