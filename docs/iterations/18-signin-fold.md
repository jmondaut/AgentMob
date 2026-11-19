# Iteration 18 — Account sign-in and folding repos

> Written after the fact (the work landed in the working tree without a plan file and was
> committed with iteration 19, 9b1ec22). Reconstructed from the code and tests; the
> original request's wording isn't recorded here.

## What shipped
1. **Sign-in per Claude Code account** (follows iteration 17's accounts).
   - The Agents dialog shows each Claude account's state (signed in as <email> / signed
     out) with Sign in, Cancel and Sign out.
   - Main runs `claude auth status --json | login | logout` with `CLAUDE_CONFIG_DIR` set
     to the account's folder (`src/main/accounts.ts`, pure parsing in `core/auth.ts`,
     IPC `accounts:status|login|cancel-login|logout`). The renderer passes only an
     agent id; main resolves the folder.
   - Sign-out asks first (native dialog).
2. **Repos fold in the sidebar.** Clicking a repo's name folds it to one line (status
   dot of its first session + session count); "+ Session" stays. Remembered in
   localStorage (`agentmob.collapsedRepos`). The repo's ⋯ menu is kept.
   `Sidebar.tsx` was also reformatted in the same change (larger diff than behaviour).
3. Small CSS: the account row in the dialog wraps on narrow dialogs.

## Decisions (not in spec at the time; now in SPEC §2 and §3)
- AgentMob never handles a credential: the CLI talks to the browser and writes its own
  files. The account folder must resolve inside the home folder, is created 0700, and is
  never taken from the renderer.
- Only a plain `claude` command (name or absolute path) is signed in; a wrapper such as
  `env X=1 claude` is refused rather than guessed at.
- Login times out after 5 minutes; status/logout after 20 s. A second login for the same
  account is refused while one runs.
- Under test the real CLI is never run: a marker file `.credentials.json` in the folder
  stands in for a login (reports `test@example.com`).

## Friction / gaps
- No plan or retro was written at the time, and the roadmap/SPEC lagged the code.
- **Security review done afterwards** (electron-security-reviewer; no high issues). Fixed in
  the follow-up commit: the `.claude*` folder-name rule is re-checked on the resolved path
  (a link `~/.claude-x -> ~/.ssh` was accepted); the program must be `claude` or an absolute
  path ending in `/claude` (relative paths like `./claude` and wrappers like
  `env X=1 claude` were accepted: the doc said refused, the code and a test said otherwise);
  a missing `claude` gives a clear message instead of a PATH search by execFile; stdin of the
  child is closed; a pending login is cancelled on quit.
  **Then done on the user's request:** sign-in now asks first with a native dialog from main
  (like sign-out and the hook install), naming the account and folder; declining changes
  nothing (`accounts:login` returns `null`); e2e covers decline and confirm.
  **Not changed (open, for the user to decide):** (b) the child inherits all of `process.env`
  (API keys, `CLAUDE_CODE_OAUTH_TOKEN`; a token there also makes status report "signed in");
  (c) an existing account folder keeps its permissions (only new ones are created 0700);
  (d) sign-out reads the agent again after its dialog, so the dialog text could in theory
  differ from the action if settings change meanwhile; (e) the `claude` that sign-in runs
  is found on PATH/system dirs/`~/.local/bin`, the agent in its shell may resolve another.
- Real `claude auth` was not exercised by tests (only the fake). Worth trying by hand
  with a real account.

## Result
- Shipped: `accounts.ts`, `core/auth.ts` (+ `auth.test.ts`), IPC/preload `accounts`,
  `SignIn` in `AgentsDialog.tsx`, fold in `Sidebar.tsx`, e2e in `round9.spec.ts`.
- Deferred: the open points (b)–(e) above and a manual try with a real account.
- Harness changes: none.
