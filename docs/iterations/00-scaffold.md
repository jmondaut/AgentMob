# Iteration 00 — Scaffold

## Plan
- Goal (from ROADMAP): an electron-vite + React + strict TS app in this folder with
  the six standard scripts green, a Playwright `_electron` smoke test that screenshots
  an empty window titled AgentMob, node-pty rebuilt for Electron, xterm deps installed,
  security defaults on the main window and a small typed `window.agentmob` API.

- Files to create / change:
  - `git init` (branch `main`); keep `CLAUDE.md`, `docs/`, `.claude/`, `scripts/`.
  - Hand-written scaffold (not `npm create @quick-start/electron`, which refuses a
    non-empty folder and brings `@electron-toolkit/preload`'s generic `electronAPI`):
    - `package.json` — scripts `dev`, `typecheck`, `lint`, `test`, `test:e2e`, `build`
      (+ `postinstall: electron-rebuild -f -w node-pty`). Main and preload build to
      CJS (a sandboxed preload must be CJS).
    - `electron.vite.config.ts` — main / preload / renderer; node-pty external.
    - `tsconfig.json` (references) + `tsconfig.node.json` (main, preload, shared,
      tests) + `tsconfig.web.json` (renderer, shared). `strict: true` everywhere.
    - `eslint.config.mjs` — flat config, typescript-eslint + react-hooks.
    - `vitest.config.ts` (node env, `src/**/*.test.ts`).
    - `playwright.config.ts` + `e2e/smoke.spec.ts`.
    - `src/main/index.ts` — single `BrowserWindow`, `title: "AgentMob"`,
      `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, preload,
      `setWindowOpenHandler` → deny (pop-ups come in iteration 6),
      `will-navigate` blocked except the app's own URL; honours
      `AGENTMOB_USER_DATA` (→ `app.setPath('userData')`) so tests use a temp dir.
    - `src/main/core/ports.ts` — `portForSlot(slot)` = `3100 + 100 × slot` (SPEC §5),
      the first real pure module, with `ports.test.ts`.
    - `src/preload/index.ts` — `contextBridge.exposeInMainWorld('agentmob', api)` with
      `api = { platform, versions: { app, electron } }` (read-only, no IPC yet).
    - `src/shared/types.ts` — `AgentmobApi` type (and the `Session` shape stub that
      iteration 1 fills in); `src/renderer/src/env.d.ts` declares `window.agentmob`.
    - `src/renderer/index.html` (`<title>AgentMob</title>`, strict CSP) +
      `src/renderer/src/main.tsx` + `App.tsx` rendering `<div data-testid="app-root">`
      (empty dark shell; shows the app version from `window.agentmob` as a
      tiny footer so the e2e proves the preload bridge works).
    - `scripts/check-native.mjs` — runs Electron as Node and spawns `/bin/echo ok`
      through node-pty: proves the rebuild matches Electron's ABI. Run by `test:e2e`.
  - `.gitignore` — already fine.

- Pure modules + unit tests:
  - `src/main/core/ports.ts` → `ports.test.ts` (slot 0 → 3100, slot 1 → 3200,
    rejects negative / non-integer slots).

- E2E checks proving each "Done when":
  - *All six scripts pass* → run each in `/verify`; `dev` is checked by starting it,
    waiting for the "electron app started"/window log, then killing it.
  - *Screenshot shows an empty window titled AgentMob* → `e2e/smoke.spec.ts`: launch
    `out/main/index.js` with a temp `AGENTMOB_USER_DATA`, wait for
    `[data-testid=app-root]`, assert `await page.title() === "AgentMob"` and the
    BrowserWindow title, assert `window.agentmob.versions.electron` is a string and
    `window.require`/`window.process` are undefined (sandbox), save
    `.artifacts/screens/smoke.png`. Read it.
  - *Security* → `node scripts/check-security.mjs` passes; e2e also reads
    `webPreferences` from main (`electronApp.evaluate`) and asserts the three flags.
  - *node-pty for Electron* → `scripts/check-native.mjs` prints `ok`.
  - *Hooks run without errors* → pipe a sample JSON payload into each hook
    (`session-start`, `guard` with a safe and an unsafe edit, `typecheck-on-edit`,
    `friction-log`, `stop-gate`) and check exit codes (0, or 2 where a block is
    expected).

- Risks / unknowns:
  - node-pty native build against the current Electron (needs Xcode CLT — present).
    Fallback: pin an Electron version node-pty's prebuilds cover.
  - Playwright `_electron` with a sandboxed preload: fine, but preload must be CJS.
  - Hook `typecheck-on-edit` runs the whole typecheck after every edit — may be slow
    once deps are big; watch timing.

- Questions for the user:
  1. Prettier as well as ESLint? (Default if you don't care: **no**, ESLint only.)
  2. `npm run build` = `electron-vite build` only (no `.app` packaging with
     electron-builder yet — packaging goes to "Later"). OK?

## Friction
- `tmux -V` (version check) was blocked by the guard hook: the tmux socket rule
  matches every tmux invocation, even ones that never touch a server. Worked around
  with `tmux -L agentmob -V`. Candidate retro fix: let `-V` through.
- The same guard blocked a Bash heredoc writing `e2e/helpers.ts`, because comments in
  the file *content* said "tmux socket". The tmux check reads every token of the
  command, including heredoc bodies and quoted strings. Worked around with the Write
  tool. Fix candidate: strip heredoc bodies / quoted strings before matching.
- npm 11 `allowScripts`: node-pty's install scripts were skipped silently (a warning
  only). Approved with `npm install-scripts approve node-pty` (now in package.json).
- node-pty 1.1.0's prebuilt `spawn-helper` has no exec bit → `posix_spawnp failed`.
  Not a rebuild problem at all: the prebuilds are N-API, so no `@electron/rebuild`.
  Fixed by `scripts/postinstall.mjs` (chmod) and proven by `scripts/check-native.mjs`.
- typescript-eslint 8.73 doesn't support TypeScript 7 (`latest`); pinned `~6.0.3`.
- Electron 45 dropped `webContents.getLastWebPreferences()`; the e2e asserts the
  security flags by their effects instead (`app.getAppMetrics().sandboxed`, no
  `require`/`process` in the page, contextBridge working).
- Launching `electron out/main/index.js` makes `app.getVersion()` return Electron's
  version (no package.json found); e2e launches the project dir instead.
- Checking hooks "run without errors" needed a hand-written payload script
  (scratchpad `hooks-check.mjs`); checking `npm run dev` needed another one. Both
  will be needed again whenever hooks change.
- `npm audit`: 14 high, all one picomatch ReDoS reached only through dev tooling
  (vite, vitest, typescript-eslint); no fixed version exists. Not in the shipped app.

- During the retro itself the guard blocked a docs update: the HARNESS.md text in a
  heredoc mentioned `bash <<` / `sh -c`, which the first version of the new rule
  checked over the whole command. Fixed the same turn (decide per heredoc).

## Result
- Shipped:
  - electron-vite 6 + React 19 + strict TS 6.0 app; Electron 45.3.4. Scripts `dev`,
    `typecheck` (node, web and e2e projects), `lint` (also lints `.claude/` hooks), `test`,
    `test:e2e`, `build` — all green.
  - Main window: `contextIsolation`, `sandbox`, `nodeIntegration: false`, explicit
    `webSecurity: true`, `webviewTag: false`. Every webContents: pop-ups denied,
    `<webview>` blocked, `will-navigate`/`will-redirect` kept on the app's own URL.
    Dev env overrides ignored when packaged. Strict CSP; the dev server alone widens
    `connect-src` for HMR.
  - Frozen, read-only `window.agentmob` (`platform`, `versions`), no IPC yet.
  - Pure modules: `core/ports.ts` (SPEC §5 port per slot), `core/navigation.ts`
    (`isAppUrl`) — 9 unit tests.
  - e2e (5): window + title + screenshot, OS sandbox via `getAppMetrics`, API shape /
    no Node globals, CSP has no `ws:`, pop-up + navigation blocked.
  - node-pty via N-API prebuilds + `scripts/postinstall.mjs` exec-bit fix, proven by
    `scripts/check-native.mjs`. xterm packages installed (used in iteration 1).
  - Reviews: electron-security-reviewer — 0 critical/high, 3 medium fixed, lows fixed
    except `.npmrc ignore-scripts` (node-pty's scripts are explicitly allowed instead).
    e2e-verifier — DONE, all criteria met.
- Deferred (→ ROADMAP "Later"): `.app` packaging; picomatch audit item. Preview-view
  navigation policy noted on iteration 5.
- Harness changes (→ docs/HARNESS.md v1): guard tmux rule (data vs code), new
  `check-hooks.mjs` + `check-dev.mjs` wired into `/verify`, CLAUDE.md Stack context,
  `/harness-retro` invocable from `/iterate`.
