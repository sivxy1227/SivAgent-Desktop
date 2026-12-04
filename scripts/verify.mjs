import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const required = [
  "README.md",
  "THIRD_PARTY_NOTICES.md",
  "package.json",
  "package-lock.json",
  "skills/sivagent-desktop/SKILL.md",
  "skills/sivagent-desktop/references/browser-router.md",
  "skills/sivagent-desktop/references/agent-browser.md",
  "skills/sivagent-desktop/references/playwright-cli.md",
  "skills/sivagent-desktop/references/google-ai-mode.md",
  "skills/sivagent-desktop/references/sivcompact.md",
  "skills/sivagent-desktop/references/browser-inventory.md",
  "skills/sivagent-desktop/references/desktop-physical-input.md",
  "skills/sivagent-desktop/references/security.md",
  "skills/sivagent-desktop/schemas/browser-inventory.json",
  "schemas/browser-inventory.json",
  "scripts/sivagent.mjs",
  "scripts/computer-overlay.ps1",
  "integrations/opencode-plugin/index.js",
  "scripts/install.ps1",
  "scripts/install.sh",
  "scripts/release.mjs",
  "tests/cli.test.mjs"
];

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    if (["node_modules", ".git"].includes(entry.name)) return [];
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(file) : [file];
  });
}

const missing = required.filter(file => !fs.existsSync(path.join(root, file)));
assert.deepEqual(missing, [], `Missing files: ${missing.join(", ")}`);

const skillPath = path.join(root, "skills/sivagent-desktop/SKILL.md");
const skill = fs.readFileSync(skillPath, "utf8");
const frontmatter = skill.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
assert.ok(frontmatter, "Invalid skill frontmatter boundaries");
const name = frontmatter[1].match(/^name:\s*([^\s]+)\s*$/m)?.[1];
const description = frontmatter[1].match(/^description:\s*([^\r\n]+)$/m)?.[1];
assert.equal(name, "sivagent-desktop");
assert.match(name, /^[a-z0-9-]+$/);
assert.ok(description && description.length <= 1024, "Skill description must be present, single-line, and at most 1024 characters");
assert.ok(skill.split(/\r?\n/).length < 500, "SKILL.md must remain under 500 lines");

const pendingMarkers = sourceFiles(root).filter(file => {
  if (!/\.(?:md|mjs|js|ps1|sh|json)$/i.test(file)) return false;
  return fs.readFileSync(file, "utf8").includes("TO" + "DO:");
});
assert.deepEqual(pendingMarkers, [], "Unresolved task markers remain");

const registry = JSON.parse(fs.readFileSync(path.join(root, "schemas/browser-inventory.json"), "utf8"));
const skillRegistry = JSON.parse(fs.readFileSync(path.join(root, "skills/sivagent-desktop/schemas/browser-inventory.json"), "utf8"));
assert.deepEqual(skillRegistry, registry, "Root and skill browser inventories differ");
const names = registry.browsers.map(browser => browser.name);
assert.equal(registry.browser_count, names.length);
assert.equal(new Set(names).size, names.length);

for (const file of ["schemas/app-profile.schema.json", "schemas/profile-template.json"]) {
  const original = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  const bundled = JSON.parse(fs.readFileSync(path.join(root, "skills/sivagent-desktop", file), "utf8"));
  assert.deepEqual(bundled, original, `Root and skill copies differ: ${file}`);
}

const cliPath = path.join(root, "scripts/sivagent.mjs");
const status = spawnSync(process.execPath, [cliPath, "status"], { encoding: "utf8" });
assert.equal(status.status, 0, status.stderr);
const statusReport = JSON.parse(status.stdout);
assert.equal(statusReport.wrapperReady, true);
assert.equal(statusReport.update.currentVersion, "0.1.0");
assert.equal(typeof statusReport.update.autoUpdate, "boolean");
assert.equal(typeof statusReport.update.checkIntervalHours, "number");
const help = spawnSync(process.execPath, [cliPath, "--help"], { encoding: "utf8" });
assert.equal(help.status, 0, help.stderr);
assert.match(help.stdout, /computer <start\|heartbeat\|stop\|status>/);
assert.match(help.stdout, /update \[--check\]/);
assert.match(help.stdout, /doctor/);
const updateHelp = spawnSync(process.execPath, [cliPath, "update", "--help"], { encoding: "utf8" });
assert.equal(updateHelp.status, 0, updateHelp.stderr);
assert.match(updateHelp.stdout, /--check/);

for (const file of ["scripts/sivagent.mjs", "scripts/release.mjs", "integrations/opencode-plugin/index.js", "tests/cli.test.mjs"]) {
  const syntax = spawnSync(process.execPath, ["--check", path.join(root, file)], { encoding: "utf8" });
  assert.equal(syntax.status, 0, `${file}: ${syntax.stderr}`);
}

if (process.platform === "win32") {
  const script = `
    $paths = @($env:SIVAGENT_OVERLAY, $env:SIVAGENT_INSTALLER)
    foreach ($path in $paths) {
      $tokens = $null
      $errors = $null
      [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors) > $null
      if ($errors.Count) { $errors | ForEach-Object { Write-Error $_ }; exit 1 }
    }
  `;
  const syntax = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], {
    encoding: "utf8",
    env: {
      ...process.env,
      SIVAGENT_OVERLAY: path.join(root, "scripts/computer-overlay.ps1"),
      SIVAGENT_INSTALLER: path.join(root, "scripts/install.ps1")
    }
  });
  assert.equal(syntax.status, 0, syntax.stderr);
}

console.log(`OK: ${required.length} required files and synchronized schemas validated.`);
console.log(`OK: skill metadata, ${registry.browser_count} unique browsers, JavaScript, and available PowerShell syntax validated.`);
console.log("OK: CLI status/help smoke tests passed. Runtime regressions are covered by npm test.");
console.log("Note: OS permissions, third-party adapters, and physical input require a real interactive desktop.");
