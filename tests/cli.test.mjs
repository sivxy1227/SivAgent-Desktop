import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = path.join(root, "scripts", "sivagent.mjs");

function fixtureHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sivagent-test-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

function invoke(home, args, options = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    input: options.input,
    encoding: "utf8",
    timeout: 15000,
    env: {
      ...process.env,
      SIVAGENT_HOME: home,
      SIVAGENT_AGENT_HOME: home,
      SIVAGENT_AUTO_UPDATE: "0",
      ...options.env
    }
  });
}

function invokeAsync(home, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: {
        ...process.env,
        SIVAGENT_HOME: home,
        SIVAGENT_AGENT_HOME: home,
        SIVAGENT_AUTO_UPDATE: "0",
        ...options.env
      }
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", error => resolve({ status: 1, stdout, stderr: `${stderr}${error.message}` }));
    child.once("close", status => resolve({ status, stdout, stderr }));
  });
}

function startServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function recoveryHandle(stderr) {
  const match = stderr.match(/recover=(siv-[a-z0-9-]+)/i);
  assert.ok(match, `missing recovery handle in ${stderr}`);
  return match[1];
}

test("status is structured and unknown commands fail", t => {
  const home = fixtureHome(t);
  const status = invoke(home, ["status"]);
  assert.equal(status.status, 0, status.stderr);
  const report = JSON.parse(status.stdout);
  assert.equal(report.wrapperReady, true);
  assert.equal(report.version, "0.1.0");
  assert.equal(report.update.currentVersion, "0.1.0");
  assert.equal(report.update.autoUpdate, false);
  assert.equal(typeof report.update.checkIntervalHours, "number");

  const unknown = invoke(home, ["not-a-command"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command/);
});

test("doctor reports runtime, tool availability, and overlay prerequisites", t => {
  const home = fixtureHome(t);
  const result = invoke(home, ["doctor"]);
  assert.ok([0, 1].includes(result.status), result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.node.supported, true);
  assert.equal(report.home.writable, true);
  for (const tool of ["agent-desktop", "agent-browser", "playwright-cli"]) {
    assert.equal(typeof report.tools[tool].available, "boolean");
  }
  if (process.platform === "win32") {
    assert.equal(report.overlay.available, true);
    assert.equal(report.overlay.versionCommandExit, 0);
  }
});

test("compact enforces the content budget and keeps diagnostics on stderr", t => {
  const home = fixtureHome(t);
  const original = Array.from({ length: 2500 }, (_, index) =>
    index % 97 === 0 ? `ERROR timeout at line ${index}` : `noise line ${index}`
  ).join("\n");
  const result = invoke(home, ["compact", "--budget", "500"], { input: original });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.length <= 500, `stdout was ${result.stdout.length} characters`);
  assert.match(result.stdout, /SivCompact/);
  assert.doesNotMatch(result.stdout, /^\[SivAgent\]/);
  assert.match(result.stderr, /recover=siv-/);

  const handle = recoveryHandle(result.stderr);
  const cacheFile = path.join(home, "cache", "compact", `${handle}.txt`);
  assert.equal(fs.readFileSync(cacheFile, "utf8"), original);
});

test("compact redacts structured secrets, private keys, and credentialed URLs without caching", t => {
  const home = fixtureHome(t);
  const original = [
    "-----BEGIN PRIVATE KEY-----",
    "SYNTHETIC_SECRET_BODY",
    "-----END PRIVATE KEY-----",
    '{"password":"correct horse battery staple"}',
    "Authorization: Bearer synthetic-token-value",
    "postgres://user:synthetic-database-password@example.test/db"
  ].join("\n");
  const result = invoke(home, ["compact"], { input: original });
  assert.equal(result.status, 0, result.stderr);
  for (const secret of ["SYNTHETIC_SECRET_BODY", "correct horse battery staple", "synthetic-token-value", "synthetic-database-password"]) {
    assert.doesNotMatch(result.stdout, new RegExp(secret));
  }
  assert.match(result.stdout, /REDACTED_PRIVATE_KEY/);
  assert.match(result.stderr, /not cached/);
  assert.deepEqual(fs.readdirSync(path.join(home, "cache", "compact")), []);
});

test("run preserves direct executable arguments and emits parseable stdout", t => {
  const home = fixtureHome(t);
  const args = ["alpha beta", "a&b", "%PATH%", "100%", "caret^", 'quote"arg'];
  const result = invoke(home, ["run", "--", process.execPath, "-e", "console.log(JSON.stringify(process.argv.slice(1)))", ...args]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), args);
  assert.match(result.stderr, /\[SivAgent\]/);
  assert.doesNotMatch(result.stderr, /DEP0190/);
});

test("run preserves Windows command-shim arguments without a shell", { skip: process.platform !== "win32" }, t => {
  const home = fixtureHome(t);
  const script = path.join(home, "argv-fixture.cjs");
  const shim = path.join(home, "argv-fixture.cmd");
  fs.writeFileSync(script, "console.log(JSON.stringify(process.argv.slice(2)));\n");
  fs.writeFileSync(shim, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  const args = ["alpha beta", "a&b", "%PATH%", "100%", "!TIME!", "caret^", 'quote"arg'];
  const result = invoke(home, ["run", "--", shim, ...args]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), args);
});

test("run propagates child exit codes", t => {
  const home = fixtureHome(t);
  const result = invoke(home, ["run", "--", process.execPath, "-e", "process.exit(7)"]);
  assert.equal(result.status, 7, result.stderr);
  assert.match(result.stderr, /exit=7/);
});

test("raw output remains exact and diagnostics stay separate", t => {
  const home = fixtureHome(t);
  const result = invoke(home, ["run", "--raw", "--", process.execPath, "-e", "process.stdout.write('first line\\nsecond line')"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "first line\nsecond line");
  assert.doesNotMatch(result.stdout, /\[SivAgent\]/);
});

test("recovery queries merge context and obey their budget", t => {
  const home = fixtureHome(t);
  const original = Array.from({ length: 1200 }, (_, index) =>
    index % 5 === 0 ? `timeout event ${index}` : `context ${index}`
  ).join("\n");
  const compacted = invoke(home, ["compact", "--budget", "500"], { input: original });
  const handle = recoveryHandle(compacted.stderr);
  const recovered = invoke(home, ["recover", handle, "--query", "timeout", "--budget", "500"]);
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.ok(recovered.stdout.length <= 500);
  assert.match(recovered.stdout, /timeout event/);
  assert.match(recovered.stderr, /matching line/);
});

test("recovery removes newly detected sensitive legacy entries", t => {
  const home = fixtureHome(t);
  const cache = path.join(home, "cache", "compact");
  fs.mkdirSync(cache, { recursive: true });
  const handle = "siv-legacy-fixture";
  const cacheFile = path.join(cache, `${handle}.txt`);
  fs.writeFileSync(cacheFile, "-----BEGIN PRIVATE KEY-----\nSYNTHETIC_LEGACY_SECRET\n-----END PRIVATE KEY-----");
  const result = invoke(home, ["recover", handle]);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /SYNTHETIC_LEGACY_SECRET/);
  assert.equal(fs.existsSync(cacheFile), false);
});

test("JSON array omission counts are accurate", t => {
  const home = fixtureHome(t);
  const original = JSON.stringify({
    items: Array.from({ length: 30 }, (_, index) => ({ id: index, payload: "x".repeat(45) }))
  });
  const result = invoke(home, ["compact", "--budget", "1000"], { input: original });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.items.length, 8);
  assert.equal(output.items[5]._sivagent_omitted_items, 23);
});

test("invalid budgets and timeouts fail before executing a child", t => {
  const home = fixtureHome(t);
  const budget = invoke(home, ["compact", "--budget", "100"], { input: "test" });
  assert.equal(budget.status, 1);
  assert.match(budget.stderr, /between 500 and 200000/);

  const timeout = invoke(home, ["run", "--", process.execPath, "-e", "process.exit(0)"], {
    env: { SIVAGENT_TIMEOUT_MS: "invalid" }
  });
  assert.equal(timeout.status, 1);
  assert.match(timeout.stderr, /SIVAGENT_TIMEOUT_MS/);
});

test("update explains how to configure a release channel", t => {
  const home = fixtureHome(t);
  const missing = invoke(home, ["update"], { env: { SIVAGENT_UPDATE_REPO: "", SIVAGENT_UPDATE_URL: "" } });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /owner\/name/);

  const invalid = invoke(home, ["update", "--check", "--repo", "missing-slash"]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /owner\/name/);

  const help = invoke(home, ["update", "--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--check/);
});

test("update check reports newer releases from the configured channel", async t => {
  const home = fixtureHome(t);
  let metadata = { version: "0.2.0" };
  const server = await startServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(metadata));
  });
  t.after(() => server.close());
  const env = {
    SIVAGENT_UPDATE_URL: `http://127.0.0.1:${server.address().port}/latest.json`,
    SIVAGENT_UPDATE_REPO: "owner/sivagent-desktop"
  };

  const newer = await invokeAsync(home, ["update", "--check"], { env });
  assert.equal(newer.status, 0, newer.stderr);
  const newerReport = JSON.parse(newer.stdout);
  assert.equal(newerReport.currentVersion, "0.1.0");
  assert.equal(newerReport.latestVersion, "0.2.0");
  assert.equal(newerReport.updateAvailable, true);

  metadata = { version: "0.1.0" };
  const same = await invokeAsync(home, ["update", "--check"], { env });
  assert.equal(same.status, 0, same.stderr);
  assert.equal(JSON.parse(same.stdout).updateAvailable, false);
});

test("update installs a release, activates it, and refreshes installed skills", async t => {
  const home = fixtureHome(t);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "sivagent-release-"));
  t.after(() => fs.rmSync(staging, { recursive: true, force: true }));
  const folder = path.join(staging, "SivAgent-Desktop");
  fs.mkdirSync(path.join(folder, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(folder, "skills", "sivagent-desktop"), { recursive: true });
  fs.writeFileSync(path.join(folder, "package.json"), JSON.stringify({ name: "sivagent-desktop", version: "0.2.0", type: "module", dependencies: {} }));
  fs.writeFileSync(path.join(folder, "scripts", "sivagent.mjs"), "console.log('fixture release');\n");
  fs.writeFileSync(path.join(folder, "skills", "sivagent-desktop", "SKILL.md"), "---\nname: sivagent-desktop\ndescription: fixture\n---\n\nfixture release\n");
  const archive = path.join(staging, "SivAgent-Desktop-0.2.0.tar.gz");
  const tarTool = process.platform === "win32"
    ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe")
    : "tar";
  const tar = spawnSync(tarTool, ["-czf", archive, "SivAgent-Desktop"], { cwd: staging, encoding: "utf8" });
  assert.equal(tar.status, 0, tar.stderr);
  const asset = fs.readFileSync(archive);
  const sha256 = crypto.createHash("sha256").update(asset).digest("hex");

  const server = await startServer((request, response) => {
    if (request.url.startsWith("/asset")) {
      response.writeHead(200, { "content-type": "application/gzip" });
      response.end(asset);
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      version: "0.2.0",
      url: `http://127.0.0.1:${server.address().port}/asset.tar.gz`,
      sha256
    }));
  });
  t.after(() => server.close());

  const skillDir = path.join(home, ".claude", "skills", "sivagent-desktop");
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), "old copy\n");

  const result = await invokeAsync(home, ["update"], {
    env: {
      SIVAGENT_UPDATE_URL: `http://127.0.0.1:${server.address().port}/latest.json`,
      SIVAGENT_UPDATE_REPO: "owner/sivagent-desktop",
      SIVAGENT_UPDATE_SKIP_INSTALL: "1"
    }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(home, "version"), "utf8").trim(), "0.2.0");
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, "versions", "0.2.0", "package.json"), "utf8")).version, "0.2.0");
  assert.match(fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8"), /fixture release/);
});

test("statistics remain valid JSON and aggregate completed runs", t => {
  const home = fixtureHome(t);
  for (let index = 0; index < 3; index++) {
    const result = invoke(home, ["run", "--", process.execPath, "-e", "console.log('ok')"]);
    assert.equal(result.status, 0, result.stderr);
  }
  const result = invoke(home, ["stats"]);
  assert.equal(result.status, 0, result.stderr);
  const stats = JSON.parse(result.stdout);
  assert.equal(stats.runs, 3);
  assert.equal(stats.errors, 0);
  assert.ok(stats.charsIn > 0);
});
