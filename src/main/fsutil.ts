// Safe file writes for files other tools (or other users of the machine) might
// touch: write a fresh temp file next to the target, then rename over it.
// `rename` replaces a symlink rather than writing through it, and the temp file is
// created exclusively (`wx`), so a pre-planted temp symlink can't redirect the write.
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";

export function writeFileAtomic(path: string, data: string, mode: number): void {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`);
  try {
    writeFileSync(tmp, data, { mode, flag: "wx" });
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * For a user's own config file (may be a symlink into a dotfiles repo): writes the
 * *real* file, keeps its permission bits, and refuses if it changed since `seenMtimeMs`.
 */
export function writeUserFile(path: string, data: string, seenMtimeMs: number | null): void {
  const exists = existsSync(path);
  const real = exists ? realpathSync(path) : path;
  const mode = exists ? statSync(real).mode & 0o777 : 0o600;
  if (exists !== (seenMtimeMs !== null)) throw new Error(`${path} appeared or disappeared while AgentMob was editing it`);
  if (exists && statSync(real).mtimeMs !== seenMtimeMs) throw new Error(`${path} changed while AgentMob was editing it — try again`);
  if (exists && lstatSync(real).isSymbolicLink()) throw new Error(`${path} resolves to a symlink loop`);
  writeFileAtomic(real, data, mode);
}
