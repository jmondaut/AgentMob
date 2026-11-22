#!/usr/bin/env node
// Builds AgentMob.app (+ .dmg and .zip) in release/.
//
//   npm run package                  signed with your "Developer ID Application"
//                                    certificate; notarised if APPLE_KEYCHAIN_PROFILE
//                                    (or an App Store Connect API key) is set
//   npm run package -- --unsigned    ad-hoc signed: runs on the Mac that built it,
//                                    no Apple account needed
//   npm run package -- --x64         for Intel Macs (default: Apple Silicon)
//   npm run package -- --dir         only the .app (no .dmg/.zip): quicker, for checks
//
// Credentials never go through this script's arguments or the repo: electron-builder
// finds the certificate in your Keychain and notarytool reads its own Keychain profile.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const unsigned = args.includes("--unsigned");
const arch = args.includes("--x64") ? "x64" : "arm64";
const dirOnly = args.includes("--dir");
const unknown = args.filter((a) => !["--unsigned", "--x64", "--dir"].includes(a));
if (unknown.length) fail(`unknown option ${unknown.join(" ")} (use --unsigned, --x64, --dir)`);
if (process.platform !== "darwin") {
  fail("AgentMob only runs on macOS for now, and a Mac app can only be built on a Mac (see README › Build it yourself).");
}

function fail(msg) {
  console.error(`package: ${msg}`);
  process.exit(1);
}

function run(cmd, cmdArgs, env = process.env) {
  console.log(`\n$ ${cmd} ${cmdArgs.join(" ")}`);
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: "inherit", env });
  if (r.status !== 0) fail(`${cmd} ${cmdArgs[0] ?? ""} failed`);
}

function capture(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout : "";
}

// ── Signing mode ─────────────────────────────────────────────────────────────
const identities = capture("security", ["find-identity", "-v", "-p", "codesigning"]);
const hasDeveloperId = /"Developer ID Application: /.test(identities);
const notarisation = process.env.APPLE_KEYCHAIN_PROFILE
  ? `notarytool Keychain profile "${process.env.APPLE_KEYCHAIN_PROFILE}"`
  : process.env.APPLE_API_KEY || process.env.APPLE_API_KEY_ID || process.env.APPLE_API_ISSUER
    ? "App Store Connect API key (APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER all needed)"
    : null;
if (!unsigned && !hasDeveloperId) {
  fail(
    'no "Developer ID Application" certificate in your Keychain.\n' +
      "  Create one (Xcode › Settings › Accounts › Manage Certificates › +), or build for\n" +
      "  this Mac only with: npm run package -- --unsigned",
  );
}
if (unsigned) console.log("Signing: ad-hoc (this Mac only; macOS will warn on other Macs).");
else {
  console.log("Signing: Developer ID certificate from your Keychain.");
  console.log(notarisation ? `Notarising with the ${notarisation}.` : "Not notarising: set APPLE_KEYCHAIN_PROFILE to notarise (README › Package a signed app).");
}

// ── Build, then the licence texts of everything bundled ──────────────────────
run("npm", ["run", "-s", "build"]);
writeFileSync(join(root, "out", "THIRD_PARTY_NOTICES.txt"), thirdPartyNotices());

// ── electron-builder ─────────────────────────────────────────────────────────
const builder = join(root, "node_modules", ".bin", "electron-builder");
const builderArgs = ["--mac", ...(dirOnly ? ["dir"] : []), `--${arch}`, "--publish", "never"];
if (unsigned) {
  // "-" = ad-hoc identity. Hardened runtime off: with an ad-hoc signature it would
  // reject node-pty's library (library validation needs a team ID).
  builderArgs.push("-c.mac.identity=-", "-c.mac.hardenedRuntime=false", "-c.mac.notarize=false");
  // Named so an ad-hoc build is never mistaken for one to hand out.
  builderArgs.push("-c.artifactName=${productName}-${version}-${arch}-unsigned.${ext}");
} else if (!notarisation) {
  builderArgs.push("-c.mac.notarize=false");
}
// Never pick a certificate up from an env var meant for CI (CSC_LINK) by accident, and
// keep an Apple ID password out of the environment: Keychain profile or API key only.
const DROP = ["CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD"];
for (const name of DROP.filter((n) => n.startsWith("APPLE") && process.env[n])) {
  console.log(`Ignoring ${name}: use APPLE_KEYCHAIN_PROFILE (README › Package a signed app).`);
}
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !DROP.includes(k)));
run(builder, builderArgs, env);

const outputs = dirOnly ? [] : readdirSync(join(root, "release")).filter((f) => /\.(dmg|zip)$/.test(f) && f.includes(arch));
console.log(`\nDone: release/${arch === "arm64" ? "mac-arm64" : "mac"}/AgentMob.app`);
for (const f of outputs) console.log(`      release/${f}`);
console.log("Check it: npm run check:package");

/** Licence texts of every production package (bundled by Vite or shipped as-is). */
function thirdPartyNotices() {
  const list = capture("npm", ["ls", "--omit=dev", "--all", "--parseable"])
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && l !== root.replace(/\/$/, ""));
  const seen = new Set();
  const parts = [
    "AgentMob — third-party software notices",
    "",
    "AgentMob is licensed under the GNU AGPL v3.0 only (see LICENSE). It includes the",
    "packages below, each under its own licence. Electron's and Chromium's licences are",
    "next to this file (LICENSE.electron.txt, LICENSES.chromium.html).",
    "",
  ];
  for (const dir of list) {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const id = `${pkg.name}@${pkg.version}`;
    if (seen.has(id) || pkg.name.startsWith("@types/")) continue;
    seen.add(id);
    const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|thirdpartynotices)/i.test(f)).sort();
    if (files.length === 0) fail(`${id} has no licence file to include`);
    parts.push("=".repeat(78), `${id} — ${pkg.license ?? "see below"}`, "=".repeat(78));
    for (const f of files) parts.push(`--- ${f} ---`, readFileSync(join(dir, f), "utf8").trim(), "");
  }
  if (!existsSync(join(root, "LICENSE"))) fail("LICENSE is missing");
  return `${parts.join("\n")}\n`;
}
