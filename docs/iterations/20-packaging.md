# Iteration 20 — Packaging a Mac app

The user asked for a signed `.app` (they have an Apple Developer ID) and for README
instructions so anyone can build AgentMob for themselves. Run autonomously; decisions
listed for review.

## Plan
- Goal: `npm run package` makes `AgentMob.app` + `.dmg`, signed with the Developer ID
  certificate found in the Keychain and notarised when a notarytool Keychain profile is
  named; `npm run package -- --unsigned` makes an ad-hoc-signed build for anyone else.
  The packaged app finds tmux, git and the agent CLIs when opened from Finder.
- Files:
  - `electron-builder.yml`, `build/entitlements.mac.plist`;
  - `scripts/package.mjs` (build → third-party notices → electron-builder, with the
    signing mode chosen and printed), `scripts/check-package.mjs` (launches the built
    app in isolation and drives it);
  - main: `loginPath.ts` (PATH from the login shell, packaged only), single-instance
    lock, About panel with the licence notice;
  - README: "Build it yourself" and "Package a signed app".
- Pure modules + tests: `core/shellPath.ts` (marker command, parse, merge).
- Checks: `check-package` launches the packaged app with a temp HOME, user-data dir and
  tmux socket folder and a Finder-like PATH, opens a session, runs a command in its
  shell (tmux + node-pty + spawn-helper inside the bundle), and checks the bundle
  (fuses, notices, unpacked node-pty, signature).
- Risks: node-pty inside asar; Playwright can't attach to a packaged app whose
  inspector fuse is off (→ connect over CDP); tests must not reach the user's real
  AgentMob profile or tmux server (a packaged app ignores the dev overrides).

## Decisions (not in spec)
- electron-builder (the roadmap named it), Apple Silicon by default, `--x64` for Intel.
  Targets: `dmg` + `zip`. Output in `release/` (already git-ignored).
- Electron fuses: run-as-node, `NODE_OPTIONS` and `--inspect` off; asar integrity
  validation and only-load-from-asar on. Cookie encryption left off: on ad-hoc builds
  every rebuild would ask for Keychain access.
- Entitlements: only `allow-jit` (V8). node-pty's binaries are signed with the app.
- Notarisation credentials only through a notarytool Keychain profile
  (`APPLE_KEYCHAIN_PROFILE`) or an App Store Connect API key; never in a file in the repo.
- The packaged app reads PATH from the user's login shell once at start (3 s timeout,
  `AGENTMOB_RESOLVING_ENVIRONMENT=1` so rc files can skip work), like VS Code does.
- One AgentMob at a time (single-instance lock on the profile): a second launch focuses
  the first window. Dev and packaged builds share the profile and the tmux server.
- Renderer-only packages (xterm, Monaco, React) are bundled by Vite, so their
  `node_modules` copies are left out of the app; only node-pty ships as a module.
- Windows/Linux stay out of scope (SPEC §7); the README says why.
- Version 0.1.0 (first packaged build); `productName: "AgentMob"` in package.json, so
  the menu says "AgentMob" in dev too (the profile folder is the same on macOS's
  case-insensitive disk).
- Unsigned (ad-hoc) artifacts are named `…-unsigned`; `--dir` builds only the app.
- `npm run package` ignores `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` (they would sit in
  the environment); notarisation goes through a Keychain profile or an API key.
- PATH folders from the login shell that others can write to are skipped.
- DOMPurify advisories (low, `npm audit`): Monaco vendors DOMPurify 3.4.15 and uses
  none of the affected modes (IN_PLACE, SAFE_FOR_TEMPLATES, XHTML); the only "fix" is a
  Monaco downgrade. Re-check when Monaco updates.

## Friction
- The `.dmg` step took ~10 min: `ditto` copying the app into the disk image stalled on
  one small file (something on this Mac scanning it). The `.zip` took seconds.
  → `--dir` for checks; the dmg stays (it's what users expect).
- Playwright's Electron launcher can't attach to the packaged app (the inspector fuse
  is off), and the dev overrides are ignored when packaged → check-package isolates by
  OS means and connects over CDP (`--remote-debugging-port=0`, port read from
  `DevToolsActivePort` in the temp profile).
- zsh's "no matches found" on an unquoted `--include=*.js` (again) → CLAUDE.md line.
- The version bump broke the smoke test's hard-coded "0.0.0" → it reads package.json.

## Result
- Shipped: `npm run package` (signed with the Developer ID found in the Keychain,
  notarised with `APPLE_KEYCHAIN_PROFILE`; `--unsigned`, `--dir`, `--x64`),
  `npm run check:package` (16 checks, isolated launch), login-shell PATH for apps
  opened from Finder, single-instance lock, About panel with the AGPL notice,
  `LICENSE` + `THIRD_PARTY_NOTICES.txt` in the app, README "Build the app yourself"
  and "Package a signed app".
  - Unit: `core/shellPath` (8 tests). e2e: 94 passed; check:package 16/16.
  - Security review: 0 critical/high; 2 medium fixed (PATH precedence → untrusted
    folders skipped; fuses → decisions documented in electron-builder.yml); lows fixed:
    shell killed after PATH is read, `-unsigned` artifact names, only the target arch
    and no Windows files in node-pty, a real socket-path guard in check-package, Apple
    ID password ignored. Accepted: Chromium switches (`--remote-debugging-port`,
    `--user-data-dir`) are honoured — whoever can pass them already runs as the user.
- Not done here: the first signed + notarised build (needs the owner's certificate and
  Keychain profile); Intel build untested.
- Deferred (→ ROADMAP "Later"): cookie encryption for previews (with a first-run
  explanation); serving the renderer from `app://` to turn off the file-privileges fuse.
- Harness changes: v14.

## Follow-up: audit before publishing as open source
The user asked whether the repo is fine to publish. Leaks: none in files or history
(no secrets, personal paths, internal hosts; only test placeholders), but the commit
author email is personal (kept: the user's choice). A fresh whole-codebase security
review found no critical/high issues; fixed:
- git calls set `core.fsmonitor=false` and `protocol.ext.allow=never` (a repo from a
  zip with a hostile `.git/config` ran a program on the first `git status`); the diff
  adds `--no-textconv`. Unit test with a planted fsmonitor program.
- Deleting a worktree with ignored files asks natively from main (Cancel keeps
  everything); e2e in remove.spec.
- SECURITY.md (private reporting, trust model, known limits), README "Security" and a
  copyright line, CONTRIBUTING notes on security reports and the `.claude/` harness.
  The shared allow rules then moved to the git-ignored `.claude/settings.local.json`
  (user's choice); deny rules and hooks stay shared.
A second review of these fixes found more (no critical): filters in a repo's own config
still run on status/diff, `log.showSignature` reaches gpg.program, and the removal
prompt failed open on a check error and trusted the renderer's `ignoredSeen`. Fixed:
- adding a repository lists its own risky settings (`filter.*.clean/smudge/process`
  except git-lfs, a non-boolean `core.fsmonitor`, `remote.*.uploadpack/receivepack`,
  `core.gitProxy`) and asks first (`core/repoTrust.ts`, e2e: Cancel → the filter
  never ran). Hooks, sshCommand and credential helpers aren't flagged: they only run on
  user actions and are common in real repos (husky, work SSH keys).
- `log.showSignature=false` added to every git call;
- removal: fails closed when the check fails, removes with exactly the ignored count the
  native dialog showed, one removal per session at a time, destroyed-window check.
Not changed: preview cookie encryption (Later), OSC 8 link disguise and the hook
settings check-then-write gap (low); repos added before this change aren't re-checked.
