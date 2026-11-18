// Dev-server port per session slot (SPEC §5): PORT = 3100 + 100 × slot.

export const BASE_PORT = 3100;
export const PORT_STEP = 100;
const MAX_PORT = 65535;

export function portForSlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0) {
    throw new RangeError(`slot must be a non-negative integer, got ${slot}`);
  }
  const port = BASE_PORT + PORT_STEP * slot;
  if (port > MAX_PORT) throw new RangeError(`slot ${slot} gives port ${port}, above ${MAX_PORT}`);
  return port;
}
