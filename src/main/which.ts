// Resolve CLI tools to absolute paths once. Apps launched from Finder get a minimal
// PATH, and an absolute path means a stray binary earlier in PATH isn't picked up.
import { accessSync, constants } from "node:fs";
import { join } from "node:path";

export const SYSTEM_BIN_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];

/** Search order: the given PATH entries, then the usual macOS locations. */
export function searchDirs(pathEnv: string | undefined): string[] {
  return [...new Set([...(pathEnv ?? "").split(":").filter((d) => d.startsWith("/")), ...SYSTEM_BIN_DIRS])];
}

export function findExecutable(name: string, dirs: readonly string[]): string {
  for (const dir of dirs) {
    const p = join(dir, name);
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      // keep looking
    }
  }
  return name; // let spawn report a clear ENOENT
}
