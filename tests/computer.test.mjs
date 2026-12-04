import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = path.join(root, "scripts", "sivagent.mjs");

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sivagent-overlay-test-"));
  const invoke = action => spawnSync(process.execPath, [cli, "computer", action], {
    encoding: "utf8",
    timeout: 20000,
    env: { ...process.env, SIVAGENT_HOME: home }
  });
  t.after(() => {
    invoke("stop");
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { home, invoke };
}

test("computer status and stop clean stale process state", { skip: process.platform !== "win32" }, t => {
  const { home, invoke } = setup(t);
  fs.writeFileSync(path.join(home, "computer-overlay.state"), "active");
  fs.writeFileSync(path.join(home, "computer-overlay.pid"), "99999999");
  const status = invoke("status");
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).overlay, "inactive");
  assert.equal(JSON.parse(status.stdout).processRunning, false);

  const stopped = invoke("stop");
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.equal(fs.readFileSync(path.join(home, "computer-overlay.state"), "utf8"), "inactive");
  assert.equal(fs.existsSync(path.join(home, "computer-overlay.pid")), false);
});

test("computer overlay starts, remains active on repeated start, and stops", {
  skip: process.platform !== "win32" || process.env.SIVAGENT_TEST_OVERLAY !== "1"
}, t => {
  const { invoke } = setup(t);
  const started = invoke("start");
  assert.equal(started.status, 0, started.stderr);
  const firstPid = JSON.parse(invoke("status").stdout).pid;
  assert.ok(Number.isInteger(firstPid));
  assert.equal(JSON.parse(invoke("status").stdout).overlay, "active");

  const repeated = invoke("start");
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.equal(JSON.parse(invoke("status").stdout).pid, firstPid);

  const stopped = invoke("stop");
  assert.equal(stopped.status, 0, stopped.stderr);
  const finalStatus = JSON.parse(invoke("status").stdout);
  assert.equal(finalStatus.overlay, "inactive");
  assert.equal(finalStatus.processRunning, false);
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function ageStateFile(home, minutes) {
  const stateFile = path.join(home, "computer-overlay.state");
  const past = new Date(Date.now() - minutes * 60 * 1000);
  fs.utimesSync(stateFile, past, past);
}

test("heartbeat refreshes the lease so a long control session keeps its overlay", {
  skip: process.platform !== "win32" || process.env.SIVAGENT_TEST_OVERLAY !== "1"
}, async t => {
  const { home, invoke } = setup(t);
  const started = invoke("start");
  assert.equal(started.status, 0, started.stderr);
  const pid = JSON.parse(invoke("status").stdout).pid;
  assert.ok(Number.isInteger(pid));

  // Simulate 16 minutes without a refresh, then recover before the 5s grace ends.
  ageStateFile(home, 16);
  const heartbeat = invoke("heartbeat");
  assert.equal(heartbeat.status, 0, heartbeat.stderr);
  const stateAge = Date.now() - fs.statSync(path.join(home, "computer-overlay.state")).mtimeMs;
  assert.ok(stateAge < 2000, `heartbeat must refresh the lease timestamp (age ${stateAge}ms)`);

  // The overlay would exit after its 5s grace window; the refresh must prevent that.
  await wait(6500);
  const status = JSON.parse(invoke("status").stdout);
  assert.equal(status.overlay, "active");
  assert.equal(status.processRunning, true);
  assert.equal(status.pid, pid);
});

test("overlay removes itself and its PID file when the lease lapses", {
  skip: process.platform !== "win32" || process.env.SIVAGENT_TEST_OVERLAY !== "1"
}, async t => {
  const { home, invoke } = setup(t);
  const started = invoke("start");
  assert.equal(started.status, 0, started.stderr);
  const pidFile = path.join(home, "computer-overlay.pid");

  ageStateFile(home, 16);
  const deadline = Date.now() + 12000;
  let status = null;
  do {
    await wait(300);
    status = JSON.parse(invoke("status").stdout);
  } while (status.processRunning && Date.now() < deadline);

  assert.equal(status.processRunning, false, "a lapsed lease must not leave an overlay running");
  assert.equal(status.overlay, "inactive");
  assert.equal(fs.existsSync(pidFile), false);
  const heartbeat = invoke("heartbeat");
  assert.equal(heartbeat.status, 1);
  assert.match(heartbeat.stderr, /no running overlay/);
});
