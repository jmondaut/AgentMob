// IPC handlers. Every handler checks that the call comes from the main window's
// own renderer (right webContents, top frame, app URL) and validates its payload.
import { dialog, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { IPC } from "@shared/ipc";
import type { Result } from "@shared/types";
import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative } from "node:path";
import { showMessageBox } from "./appIcon";
import { isAppUrl } from "./core/navigation";
import { initPrompt, isUnsafeInitRoot } from "./core/repoInit";
import { repoRemovalPrompt } from "./core/repoRemoval";
import { ignoredDeletePrompt } from "./core/removal";
import { repoRiskySettings, repoState } from "./git";
import { riskyRepoPrompt } from "./core/repoTrust";
import { parseBounds, isAbsolutePath, isSessionId, isTermId, isTermSize, isExtraNumber, parseCreateSession, parseTerminalOpen, isPerPage, isOrderIndex, parseRemoveRequest } from "./core/validate";
import { accountFolderKind, isAgentId } from "./core/presets";
import type { DiffService } from "./diffService";
import type { HistoryService } from "./historyService";
import { isCommitHash } from "./core/history";
import type { PreviewManager } from "./previewManager";
import type { Accounts } from "./accounts";
import type { HookInstaller } from "./hookInstaller";
import { isSafeRelativePath } from "./core/diff";
import type { Extras } from "./extras";
import type { FileBrowser } from "./files";
import { isOfferablePath } from "./core/files";
import type { Removal } from "./removal";
import type { Sessions } from "./sessions";
import type { StatusTracker } from "./statusTracker";
import type { Terminals } from "./terminals";

interface Deps {
  readonly getWindow: () => BrowserWindow | null;
  readonly rendererEntryUrl: string;
  readonly sessions: Sessions;
  readonly terminals: Terminals;
  readonly extras: Extras;
  readonly files: FileBrowser;
  readonly status: StatusTracker;
  /** The status-hook installer for a Claude agent's account (no id: the default account). */
  readonly accounts: Accounts;
  readonly hooksFor: (agentId?: string) => Result<HookInstaller>;
  /** The home folder: Claude account folders must resolve inside it. */
  readonly home: string;
  readonly diff: DiffService;
  readonly history: HistoryService;
  readonly preview: PreviewManager;
  readonly removal: Removal;
}

const fail = <T>(error: string): Result<T> => ({ ok: false, error });
/** True for anything at `p`, even a dangling symlink (existsSync follows links). */
const lstatExists = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

export function registerIpc(deps: Deps): void {
  const { sessions, terminals, extras, files, status, accounts, hooksFor, diff, history, preview, removal } = deps;

  const trusted = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const win = deps.getWindow();
    const frame = e.senderFrame;
    return !!win && !win.isDestroyed() && e.sender === win.webContents && !!frame && frame === e.sender.mainFrame && isAppUrl(frame.url, deps.rendererEntryUrl);
  };

  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, (e, ...args) => {
      if (!trusted(e)) throw new Error(`untrusted sender for ${channel}`);
      return fn(e, ...args);
    });
  };
  const on = (channel: string, fn: (e: IpcMainEvent, ...args: unknown[]) => void) => {
    ipcMain.on(channel, (e, ...args) => {
      if (trusted(e)) fn(e, ...args);
    });
  };

  const removingRepos = new Set<string>();

  handle(IPC.stateGet, () => sessions.state());

  handle(IPC.reposAdd, async () => {
    const win = deps.getWindow();
    if (!win) return null;
    const picked = await dialog.showOpenDialog(win, {
      title: "Add a project folder (a git repository, or a folder to turn into one)",
      properties: ["openDirectory", "createDirectory"],
    });
    const pickedDir = picked.filePaths[0];
    if (picked.canceled || !pickedDir) return null;
    try {
      const dir = realpathSync(pickedDir);
      const state = await repoState(dir);
      if (state === "repo") {
        // Its own git settings may name programs that git (polled every few seconds)
        // would run: the user sees them first.
        const risky = await repoRiskySettings(dir);
        if (risky.length > 0) {
          const p = riskyRepoPrompt(basename(dir), risky);
          const { response } = await showMessageBox(win, { type: "warning", buttons: p.buttons, defaultId: 1, cancelId: 1, message: p.message, detail: p.detail });
          if (response !== 0) return null;
        }
        return sessions.addRepo(dir);
      }
      if (state === "none" && isUnsafeInitRoot(dir, homedir())) {
        return fail(`${dir} isn't a git repository, and AgentMob won't turn it into one: pick a project folder.`);
      }
      // No repository (or no commit) yet: offer git init + a first commit. The user decides here, in main.
      const entries = readdirSync(dir).filter((e) => e !== ".git");
      const prompt = initPrompt(basename(dir), entries, entries.includes(".gitignore"), state === "no-commits");
      const { response } = await showMessageBox(win, {
        type: "question",
        buttons: prompt.buttons,
        defaultId: 0,
        cancelId: prompt.buttons.length - 1,
        message: prompt.message,
        detail: prompt.detail,
      });
      const choice = prompt.choices[response] ?? "cancel";
      return choice === "cancel" ? null : sessions.initRepo(dir, choice);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e));
    }
  });

  // Consent comes from a native dialog shown by main: the renderer can only ask.
  handle(IPC.reposRemove, async (_e, repoPath) => {
    const win = deps.getWindow();
    const repo = isAbsolutePath(repoPath) ? sessions.state().repos.find((r) => r.path === repoPath) : undefined;
    if (!repo) return fail("unknown repo");
    if (!win) return null;
    if (removingRepos.has(repo.path)) return fail("already in progress");
    removingRepos.add(repo.path);
    try {
      const before = await removal.repoSummary(repo.path);
      const prompt = repoRemovalPrompt(repo.name, before.sessions, before.running, repo.path);
      const { response, checkboxChecked } = await showMessageBox(win, {
        type: "question",
        buttons: prompt.buttons,
        defaultId: 0,
        cancelId: 1,
        message: prompt.message,
        detail: prompt.detail,
        ...(prompt.checkboxLabel ? { checkboxLabel: prompt.checkboxLabel, checkboxChecked: true } : {}),
      });
      if (response !== 0) return null;
      // Never stop something the dialog didn't count.
      const after = await removal.repoSummary(repo.path);
      if (after.sessions !== before.sessions || after.running > before.running) {
        return fail(`${repo.name} changed while the dialog was open (a session was added or started). Nothing was removed: try again.`);
      }
      return removal.removeRepo(repo.path, prompt.checkboxLabel !== undefined && checkboxChecked);
    } finally {
      removingRepos.delete(repo.path);
    }
  });

  handle(IPC.reposWorktrees, (_e, repoPath) =>
    isAbsolutePath(repoPath) ? sessions.worktrees(repoPath) : fail("bad repo path"),
  );

  handle(IPC.reposBranches, (_e, repoPath) => (isAbsolutePath(repoPath) ? sessions.branches(repoPath) : fail("bad repo path")));

  handle(IPC.reposWorktreePathFor, (_e, repoPath, branch) =>
    isAbsolutePath(repoPath) && typeof branch === "string" && branch.length <= 200 ? sessions.worktreePathFor(repoPath, branch) : "",
  );

  handle(IPC.sessionsRename, (_e, id, name) =>
    isSessionId(id) && typeof name === "string" && name.length <= 200 ? sessions.rename(id, name) : fail("bad request"),
  );

  handle(IPC.sessionsCreate, (_e, raw) => {
    const req = parseCreateSession(raw);
    return req.ok ? sessions.create(req.value) : req;
  });

  handle(IPC.sessionsSetVisible, (_e, id, visible) =>
    isSessionId(id) && typeof visible === "boolean" ? sessions.setVisible(id, visible) : fail("bad request"),
  );

  handle(IPC.sessionsMove, (_e, id, toIndex) =>
    isSessionId(id) && isOrderIndex(toIndex) ? sessions.move(id, toIndex) : fail("bad request"),
  );

  handle(IPC.sessionsEnd, (_e, id, saveHistory) =>
    isSessionId(id) && typeof saveHistory === "boolean" ? removal.end(id, saveHistory) : fail("bad request"),
  );

  handle(IPC.sessionsRemovalCheck, (_e, id) => (isSessionId(id) ? removal.check(id) : fail("bad request")));

  const removingSessions = new Set<string>();
  handle(IPC.sessionsRemove, async (_e, req) => {
    const parsed = parseRemoveRequest(req);
    if (!parsed.ok) return parsed;
    const id = parsed.value.sessionId;
    if (removingSessions.has(id)) return fail("already in progress");
    removingSessions.add(id);
    try {
      if (!parsed.value.removeWorktree) return await removal.remove(parsed.value);
      // Deleting ignored files is asked again natively, from main: the renderer's tick
      // box alone mustn't be able to delete files git can't bring back.
      const check = await removal.check(id);
      if (!check.ok) return check;
      if (check.value.ignoredCount === 0) return await removal.remove({ ...parsed.value, ignoredSeen: 0 });
      const win = deps.getWindow();
      if (!win || win.isDestroyed()) return fail("no window");
      const p = ignoredDeletePrompt(basename(check.value.worktreePath), check.value.ignored, check.value.ignoredCount);
      const { response } = await showMessageBox(win, { type: "warning", buttons: p.buttons, defaultId: 1, cancelId: 1, message: p.message, detail: p.detail });
      if (response !== 0) return fail("Cancelled: nothing was deleted or stopped.");
      // Exactly what this dialog showed was confirmed: more ignored files by now → refused.
      return await removal.remove({ ...parsed.value, ignoredAcknowledged: true, ignoredSeen: check.value.ignoredCount });
    } finally {
      removingSessions.delete(id);
    }
  });

  handle(IPC.layoutSetPerPage, (_e, perPage) => (isPerPage(perPage) ? sessions.setPerPage(perPage) : fail("bad request")));

  handle(IPC.sessionsLaunch, (_e, id, agent) =>
    isSessionId(id) && isAgentId(agent) ? sessions.launch(id, agent) : fail("bad request"),
  );

  // Extra terminals: more shells in the session's worktree (SPEC §3).
  handle(IPC.extrasList, async (_e, id) => (isSessionId(id) && sessions.get(id) ? { ok: true, value: await extras.list(id) } : fail("unknown session")));
  handle(IPC.extrasAdd, (_e, id) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    return session ? extras.add(session) : fail("unknown session");
  });
  handle(IPC.extrasKill, async (_e, id, n) => {
    if (!isSessionId(id) || !isExtraNumber(n)) return fail("bad request");
    if (!sessions.get(id)) return fail("unknown session");
    await extras.kill(id, n);
    return { ok: true, value: null };
  });

  // Claude Code sign-in per account: main resolves the folder from the agent id.
  handle(IPC.accountsStatus, (_e, id) => (isAgentId(id) ? accounts.status(id) : fail("bad request")));
  // Sign-in asks first (like sign-out and the hook install): it opens the browser and writes
  // a login into the account's folder. The dialog is shown by main, so a page can't skip it.
  handle(IPC.accountsLogin, async (_e, id) => {
    const win = deps.getWindow();
    if (!isAgentId(id)) return fail("bad request");
    const agent = sessions.agent(id);
    if (!win || !agent) return null;
    const { response } = await showMessageBox(win, {
      type: "question",
      buttons: ["Sign in", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: `Sign in to “${agent.name}”?`,
      detail: `Runs “claude auth login” for ${agent.claudeConfigDir ?? "the default account"} and opens your browser to finish. The login is saved in that folder by Claude Code itself; AgentMob never sees it.`,
    });
    return response === 0 ? accounts.login(id) : null;
  });
  handle(IPC.accountsCancelLogin, (_e, id) => (isAgentId(id) ? accounts.cancelLogin(id) : fail("bad request")));
  handle(IPC.accountsLogout, async (_e, id) => {
    const win = deps.getWindow();
    if (!isAgentId(id)) return fail("bad request");
    const agent = sessions.agent(id);
    if (!win || !agent) return null;
    const { response } = await showMessageBox(win, {
      type: "question",
      buttons: ["Sign out", "Cancel"],
      defaultId: 1,
      cancelId: 1,
      message: `Sign out of “${agent.name}”?`,
      detail: `Runs “claude auth logout” for ${agent.claudeConfigDir ?? "the default account"}. Sessions already running with it keep working until they next need the login.`,
    });
    return response === 0 ? accounts.logout(id) : null;
  });

  handle(IPC.agentsSave, (_e, list) => sessions.saveAgents(list));

  handle(IPC.statusGet, () => status.get());

  // Per Claude Code account: main resolves the folder from the agent id (never a path
  // from the renderer). No id = the default account.
  const installerFor = (agentId: unknown) => (agentId === undefined || isAgentId(agentId) ? hooksFor(agentId) : fail<HookInstaller>("bad request"));

  handle(IPC.hooksStatus, (_e, agentId) => {
    const hooks = installerFor(agentId);
    return hooks.ok ? { ok: true, value: hooks.value.status() } : hooks;
  });

  // Consent comes from a native dialog shown by main: the renderer can only ask.
  handle(IPC.hooksInstall, async (_e, agentId) => {
    const win = deps.getWindow();
    const hooks = installerFor(agentId);
    if (!hooks.ok) return hooks;
    if (!win) return null;
    const folder = dirname(hooks.value.settingsPath);
    // What's there now: symlinks resolved, never a file or a place outside the home folder.
    let entries: string[] | null = null;
    if (existsSync(folder) || lstatExists(folder)) {
      let real: string;
      try {
        real = realpathSync(folder);
      } catch {
        return fail(`${folder} is a broken link: fix or remove it first.`);
      }
      if (!statSync(real).isDirectory()) return fail(`${folder} isn't a folder.`);
      if (agentId !== undefined) {
        const rel = relative(deps.home, real);
        if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return fail(`${folder} leads to ${real}, outside your home folder: AgentMob won't write there.`);
      }
      entries = readdirSync(real);
    }
    const kind = accountFolderKind(entries);
    const newFolder = kind === "new" && entries === null;
    const { response } = await showMessageBox(win, {
      type: "question",
      buttons: ["Install", "Cancel"],
      defaultId: 0,
      cancelId: 1,
      message: "Install the AgentMob status hook for Claude Code?",
      detail:
        (newFolder ? `${folder} doesn't exist yet: AgentMob creates it (private to you) — a new Claude Code account; its first session asks you to sign in.\n\n` : "") +
        (kind === "other"
          ? `⚠ ${folder} already exists and doesn't look like a Claude Code folder (no settings.json, projects…). Only continue if it's meant to be one.\n\n`
          : "") +
        `AgentMob will add hooks for UserPromptSubmit, PreToolUse, Notification and Stop to ${hooks.value.settingsPath} ` +
        "(a backup is kept next to it). The hook only reports busy / waiting / idle to AgentMob, and does nothing " +
        "outside AgentMob's panes. Your other settings and hooks are left as they are.",
    });
    if (response !== 0) return null;
    try {
      return hooks.value.install();
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  handle(IPC.historyLog, (_e, id) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    return session ? history.log(session) : fail("unknown session");
  });
  handle(IPC.historyCommit, (_e, id, hash) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    return session && isCommitHash(hash) ? history.commit(session, hash) : fail("bad request");
  });
  handle(IPC.historyFile, (_e, id, hash, path) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    return session && isCommitHash(hash) && isSafeRelativePath(path) ? history.file(session, hash, path) : fail("bad request");
  });

  // Files tab: list the worktree's files, open one in vim (SPEC §6).
  handle(IPC.filesList, (_e, id) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    return session ? files.list(session) : fail("unknown session");
  });
  handle(IPC.filesOpen, (_e, id, path) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    if (!session || !isOfferablePath(path)) return fail("bad request");
    return files.open(session, path);
  });

  handle(IPC.diffWatch, (e, id) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    return session ? diff.watch(e.sender.id, session) : fail("unknown session");
  });
  on(IPC.diffUnwatch, (e, id) => {
    if (isSessionId(id)) diff.unwatch(e.sender.id, id);
  });
  handle(IPC.diffFile, (_e, id, path) => {
    const session = isSessionId(id) ? sessions.get(id) : undefined;
    if (!session || !isSafeRelativePath(path)) return fail("bad request");
    return diff.file(session, path);
  });

  // Preview: every call names a session that exists; bounds and URLs are validated.
  const known = (id: unknown): id is string => isSessionId(id) && !!sessions.get(id);
  handle(IPC.previewNavigate, (_e, id, input) =>
    known(id) && typeof input === "string" && input.length <= 8192 ? preview.navigate(id, input) : fail("bad request"),
  );
  const isTarget = (t: unknown): t is "page" | "popup" => t === "page" || t === "popup";
  on(IPC.previewShow, (_e, id, raw, target) => {
    const b = parseBounds(raw);
    if (known(id) && b && isTarget(target)) preview.show(id, b, target);
  });
  on(IPC.previewHide, (_e, id, target) => {
    if (isSessionId(id) && isTarget(target)) preview.hide(id, target);
  });
  on(IPC.previewClosePopup, (_e, id) => {
    if (known(id)) preview.closePopup(id);
  });
  on(IPC.previewClose, (_e, id) => {
    if (isSessionId(id)) preview.close(id);
  });
  on(IPC.previewBack, (_e, id) => {
    if (isSessionId(id)) preview.back(id);
  });
  on(IPC.previewForward, (_e, id) => {
    if (isSessionId(id)) preview.forward(id);
  });
  on(IPC.previewReload, (_e, id) => {
    if (isSessionId(id)) preview.reload(id);
  });
  on(IPC.previewDevtools, (_e, id) => {
    if (isSessionId(id)) preview.devtools(id);
  });
  handle(IPC.previewOpenInBrowser, (_e, url) => (typeof url === "string" ? preview.openInBrowser(url) : fail("bad url")));

  handle(IPC.termOpen, async (e, raw) => {
    const req = parseTerminalOpen(raw);
    if (!req.ok) return req;
    const session = sessions.get(req.value.sessionId);
    if (!session) return fail("unknown session");
    try {
      const termId = await terminals.open(e.sender, session, req.value.pane, req.value.cols, req.value.rows);
      return { ok: true, value: termId };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });

  on(IPC.termWrite, (e, termId, data) => {
    if (isTermId(termId) && typeof data === "string") terminals.write(e.sender, termId, data);
  });
  on(IPC.termResize, (e, termId, cols, rows) => {
    if (isTermId(termId) && isTermSize(cols, rows)) terminals.resize(e.sender, termId, cols as number, rows as number);
  });
  on(IPC.termClose, (e, termId) => {
    if (isTermId(termId)) terminals.close(e.sender, termId);
  });

  const push = (channel: string, payload: unknown) => {
    const win = deps.getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };
  sessions.onChanged((state) => push(IPC.stateChanged, state));
  status.onChanged((map) => push(IPC.statusChanged, map));
}
