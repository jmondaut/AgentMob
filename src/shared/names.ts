// Session names (SPEC §3): a session is named after its branch (or its folder when
// detached) unless the user renamed it.
import type { Session } from "./types";

export const MAX_NAME_LENGTH = 60;

/** Last path segment of a folder path. */
export function folderName(path: string): string {
  const parts = path.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || path;
}

/** Detached HEADs are labelled `detached@abc1234` (core/worktrees): use the folder. */
export function defaultName(s: Pick<Session, "branch" | "worktreePath">): string {
  return s.branch.startsWith("detached@") || s.branch === "(bare)" ? folderName(s.worktreePath) : s.branch;
}

export function displayName(s: Pick<Session, "name" | "branch" | "worktreePath">): string {
  return s.name ?? defaultName(s);
}

/** A rename from the user: trimmed; "" means "back to the default" (null). Invalid → undefined. */
export function normalizeName(raw: unknown): string | null | undefined {
  if (typeof raw !== "string") return undefined;
  const name = raw.trim();
  if (name === "") return null;
  // eslint-disable-next-line no-control-regex -- names are shown in the UI, not control text
  if (name.length > MAX_NAME_LENGTH || /[\x00-\x1f\x7f]/.test(name)) return undefined;
  return name;
}

/** Where a session's files live, for people new to worktrees. */
export function whereLabel(s: Pick<Session, "worktreePath" | "repoPath">): string {
  return s.worktreePath.replace(/\/+$/, "") === s.repoPath.replace(/\/+$/, "") ? "repo folder" : `folder ${folderName(s.worktreePath)}`;
}
