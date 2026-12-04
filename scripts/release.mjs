#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

function normalizeRepo(value) {
  if (!value) return null;
  let text = String(value).trim().replace(/\.git$/i, "").replace(/\/+$/, "").replace(/^github:/i, "");
  const https = text.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)$/i);
  if (https) text = `${https[1]}/${https[2]}`;
  const ssh = text.match(/^git@github\.com:([^/]+)\/([^/]+)$/i);
  if (ssh) text = `${ssh[1]}/${ssh[2]}`;
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text) ? text : null;
}

let repoFlag = null;
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index++) {
  if (args[index] === "--repo") {
    if (index + 1 >= args.length) fail("--repo requires owner/name");
    repoFlag = args[++index];
  } else if (args[index] === "-h" || args[index] === "--help") {
    console.log(`Usage: node ./scripts/release.mjs [--repo owner/name]

Builds SivAgent-Desktop-<version>.tar.gz in the parent directory, writes its
SHA-256 checksum, stamps release.json (the update channel), and prints the
GitHub release steps. The channel is resolved from --repo, release.json, the
git origin remote, or the package.json repository field.`);
    process.exit(0);
  } else {
    fail(`unknown argument: ${args[index]}`);
  }
}

function readPackage() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  } catch {
    fail("could not read package.json");
  }
}

const pkg = readPackage();
const version = String(pkg.version || "");
if (!/^\d+\.\d+\.\d+$/.test(version)) fail("package.json version must be a plain semver value such as 0.1.0");

function existingRepoJson() {
  try { return normalizeRepo(JSON.parse(fs.readFileSync(path.join(root, "release.json"), "utf8")).repo); }
  catch { return null; }
}

let repo = normalizeRepo(repoFlag);
if (repoFlag && !repo) fail("--repo must use the owner/name form");
if (!repo) repo = existingRepoJson();
if (!repo) {
  const remote = spawnSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8" });
  if (remote.status === 0) repo = normalizeRepo(remote.stdout.trim());
}
if (!repo) {
  const repository = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  repo = normalizeRepo(repository);
}
if (!repo) {
  fail("unknown repository: pass --repo owner/name, add a git origin remote, or set the package.json repository field");
}

const currentRepository = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
if (normalizeRepo(currentRepository) !== repo) {
  pkg.repository = { type: "git", url: `https://github.com/${repo}.git` };
  fs.writeFileSync(path.join(root, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`Stamped package.json repository: https://github.com/${repo}`);
}

const parent = path.dirname(root);
const assetName = `SivAgent-Desktop-${version}.tar.gz`;
const assetPath = path.join(parent, assetName);

fs.writeFileSync(
  path.join(root, "release.json"),
  `${JSON.stringify({ repo, version, asset: assetName }, null, 2)}\n`
);

fs.rmSync(assetPath, { force: true });
const folder = path.basename(root);
const tar = process.platform === "win32"
  ? spawnSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"),
    ["-czf", assetPath, "--exclude=node_modules", "--exclude=.git", folder],
    { cwd: parent, encoding: "utf8" })
  : spawnSync("tar",
    ["-czf", assetPath, "--exclude=node_modules", "--exclude=.git", "-C", parent, folder],
    { encoding: "utf8" });
if (tar.error || tar.status !== 0) {
  fail(`could not build ${assetName}: ${tar.error?.message || tar.stderr?.trim() || `tar exited with ${tar.status}`}`);
}

const bytes = fs.readFileSync(assetPath);
const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
fs.writeFileSync(`${assetPath}.sha256`, `${sha256}  ${assetName}\n`);
fs.writeFileSync(
  path.join(root, "release.json"),
  `${JSON.stringify({ repo, version, asset: assetName, sha256 }, null, 2)}\n`
);

console.log(`Built ${assetPath} (${bytes.length} bytes)`);
console.log(`SHA-256: ${sha256}`);
console.log(`Update channel stamped: ${repo}`);
console.log(`
Publish this release so installed copies can update themselves:
  1. git tag v${version} && git push origin v${version}
  2. Create a GitHub release for v${version}.
  3. Upload both release assets:
       ${assetPath}
       ${assetPath}.sha256
  4. Optionally add "sha256: ${sha256}" to the release notes.
Installed clients pick it up with "sivagent update" or the automatic daily check.
`);
