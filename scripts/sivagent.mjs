#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import crossSpawn from "cross-spawn";

const VERSION = "0.1.0";
const HOME = process.env.SIVAGENT_HOME ||
  (process.platform === "win32"
    ? path.join(process.env.LOCALAPPDATA || os.homedir(), "SivAgent-Desktop")
    : process.platform === "darwin"
      ? path.join(os.homedir(), "Library", "Application Support", "SivAgent-Desktop")
      : path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "SivAgent-Desktop"));
const CACHE = path.join(HOME, "cache", "compact");
const STATS_FILE = path.join(HOME, "stats.json");
const DEFAULT_BUDGET = 6200;
const DEFAULT_TIMEOUT = 180000;
const MAX_BUFFER = 25 * 1024 * 1024;
const MAX_CACHE_BYTES = 50 * 1024 * 1024;
const MAX_CACHE_FILES = 100;
const TTL_MS = 12 * 60 * 60 * 1000;
const OVERLAY_LEASE_MINUTES = 15;
const OVERLAY_LEASE_MS = OVERLAY_LEASE_MINUTES * 60 * 1000;
const OVERLAY_SCRIPT = fileURLToPath(new URL("./computer-overlay.ps1", import.meta.url));
const INSTALL_ROOT = fileURLToPath(new URL("..", import.meta.url));
const UPDATE_STATE_FILE = path.join(HOME, "update-state.json");
const UPDATE_REPO_FILE = path.join(HOME, "release.json");
const UPDATE_VERSION_FILE = path.join(HOME, "version");
const UPDATE_INSTALL_ROOT_FILE = path.join(HOME, "install-root");
const VERSIONS_DIR = path.join(HOME, "versions");
const UPDATE_CACHE = path.join(HOME, "cache", "update");
const UPDATE_INTERVAL_MS = 23 * 60 * 60 * 1000;
const UPDATE_MAX_ASSET_BYTES = 50 * 1024 * 1024;
const UPDATE_AUTO_COMMANDS = ["run", "compact", "recover", "computer", "doctor"];
const STATS_DEFAULTS = { runs: 0, compressedRuns: 0, charsIn: 0, charsOut: 0, errors: 0 };

function ensureDirs() {
  fs.mkdirSync(CACHE, { recursive: true, mode: 0o700 });
}

function readStats() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATS_FILE, "utf8"));
    const stats = { ...STATS_DEFAULTS };
    for (const key of Object.keys(stats)) {
      if (Number.isFinite(parsed[key]) && parsed[key] >= 0) stats[key] = parsed[key];
    }
    return stats;
  } catch {
    return { ...STATS_DEFAULTS };
  }
}

function writeFileAtomic(file, contents, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(5).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(temporary, contents, { mode });
    fs.renameSync(temporary, file);
  } finally {
    try { fs.rmSync(temporary, { force: true }); } catch {}
  }
}

function writeStats(stats) {
  writeFileAtomic(STATS_FILE, JSON.stringify(stats, null, 2));
}

function estimateTokens(value) {
  return Math.ceil(String(value).length / 4);
}

function stripAnsi(value) {
  return value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "").replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, "");
}

function redact(value) {
  const sensitiveKey = "(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|aws[_-]?secret[_-]?access[_-]?key|secret[_-]?key|password|passwd|pwd|auth[_-]?token|session[_-]?token|cookie)";
  const keyValue = new RegExp(`(["']?\\b${sensitiveKey}\\b["']?\\s*[:=]\\s*)("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|[^\\s,;&]+)`, "gi");
  return value
    .replace(/-----BEGIN ((?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/gi,
      (_, type) => `-----BEGIN ${type}-----\n[REDACTED_PRIVATE_KEY]\n-----END ${type}-----`)
    .replace(/(["']?(?:authorization|proxy-authorization|set-cookie)["']?\s*[:=]\s*)[^\r\n]+/gi, "$1[REDACTED]")
    .replace(keyValue, "$1[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED_TOKEN]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, "[REDACTED_TOKEN]")
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[REDACTED_AWS_KEY]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, "$1[REDACTED]@");
}

function looksSensitive(value) {
  return redact(value) !== value;
}

function clipText(text, budget, marker = "\n… [output clipped]") {
  if (text.length <= budget) return text;
  if (budget <= marker.length) return text.slice(0, budget);
  const available = budget - marker.length;
  const headLength = Math.ceil(available * 0.6);
  const tailLength = available - headLength;
  return text.slice(0, headLength) + marker + (tailLength > 0 ? text.slice(-tailLength) : "");
}

function truncateLine(line, max = 420) {
  return line.length > max ? line.slice(0, max) + ` … [${line.length - max} chars omitted]` : line;
}

function compactText(text, budget) {
  const cleaned = stripAnsi(text).replace(/\r\n/g, "\n");
  const rawLines = cleaned.split("\n");
  const lines = [];
  let previous = null;
  let repeats = 0;
  for (const line of rawLines) {
    if (line === previous) {
      repeats++;
      continue;
    }
    if (repeats > 0) lines.push(`… repeated previous line ${repeats} more time(s) …`);
    repeats = 0;
    lines.push(line);
    previous = line;
  }
  if (repeats > 0) lines.push(`… repeated previous line ${repeats} more time(s) …`);

  const joined = lines.join("\n");
  if (joined.length <= budget) return joined;

  const isSignal = (line) => /error|exception|failed|failure|warning|warn:|fatal|timeout|timed out|not found|denied|refused|success|completed|passed|url:|page title|snapshot|dialog|alert|button|textbox|checkbox|radio|link|tab|menu|@e\d+|\be\d+\b|https?:\/\//i.test(line);
  const first = lines.slice(0, 12);
  const last = lines.slice(-12);
  const signal = lines.filter(isSignal);
  const seen = new Set();
  const selected = [];
  for (const line of [...first, ...signal, ...last]) {
    const clipped = truncateLine(line);
    if (!seen.has(clipped)) {
      seen.add(clipped);
      selected.push(clipped);
    }
  }

  const omitted = Math.max(0, lines.length - selected.length);
  const footer = `\n\n[SivCompact: ${lines.length} lines; selected high-signal lines; ${omitted} other lines omitted from model context]`;
  const body = clipText(selected.join("\n"), budget - footer.length, "\n… [output compacted]");
  return body + footer;
}

function compactJson(text, budget) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const important = /^(error|errors|warning|warnings|status|message|url|title|name|id|ref|role|count|total|exitCode|success|failed|result|results|items|data|summary|duration|path|file)$/i;
  function reduce(value, depth = 0) {
    if (typeof value === "string") {
      return value.length > 700 ? value.slice(0, 700) + `…[${value.length - 700} chars omitted]` : value;
    }
    if (!value || typeof value !== "object") return value;
    if (depth > 8) return "[nested value omitted]";
    if (Array.isArray(value)) {
      if (value.length <= 10) return value.map(item => reduce(item, depth + 1));
      return [
        ...value.slice(0, 5).map(item => reduce(item, depth + 1)),
        { _sivagent_omitted_items: value.length - 7 },
        ...value.slice(-2).map(item => reduce(item, depth + 1))
      ];
    }
    const entries = Object.entries(value);
    const picked = entries.filter(([key]) => important.test(key) || entries.length <= 18);
    const omitted = entries.length - picked.length;
    const output = {};
    for (const [key, item] of picked) output[key] = reduce(item, depth + 1);
    if (omitted > 0) output._sivagent_omitted_keys = omitted;
    return output;
  }
  const compacted = JSON.stringify(reduce(data));
  if (compacted.length <= budget) return compacted;
  return compactText(compacted, budget);
}

function compactOutput(text, budget) {
  const clean = stripAnsi(text);
  if (clean.length <= budget) return clean;
  const trimmed = clean.trimStart();
  const json = trimmed.startsWith("{") || trimmed.startsWith("[") ? compactJson(clean, budget) : null;
  return json && json.length < clean.length ? json : compactText(clean, budget);
}

function storeOriginal(original) {
  ensureDirs();
  const id = `siv-${Date.now().toString(36)}-${crypto.randomBytes(5).toString("hex")}`;
  const file = path.join(CACHE, `${id}.txt`);
  fs.writeFileSync(file, original, { mode: 0o600, flag: "wx" });
  return id;
}

function cleanupCache() {
  ensureDirs();
  const now = Date.now();
  const entries = [];
  for (const name of fs.readdirSync(CACHE)) {
    if (!/^siv-[a-z0-9-]+\.txt$/i.test(name)) continue;
    const file = path.join(CACHE, name);
    try {
      const stat = fs.statSync(file);
      if (now - stat.mtimeMs > TTL_MS) {
        fs.unlinkSync(file);
      } else {
        entries.push({ file, mtimeMs: stat.mtimeMs, size: stat.size });
      }
    } catch {}
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let totalBytes = 0;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    totalBytes += entry.size;
    if (index >= MAX_CACHE_FILES || totalBytes > MAX_CACHE_BYTES) {
      try { fs.unlinkSync(entry.file); } catch {}
    }
  }
}

function fail(message, code = 1) {
  console.error(`sivagent: ${message}`);
  process.exit(code);
}

function parseBudget(value) {
  const budget = Number(value);
  if (!Number.isInteger(budget) || budget < 500 || budget > 200000) {
    fail("budget must be an integer between 500 and 200000 characters");
  }
  return budget;
}

function defaultBudget() {
  return process.env.SIVAGENT_OUTPUT_BUDGET === undefined
    ? DEFAULT_BUDGET
    : parseBudget(process.env.SIVAGENT_OUTPUT_BUDGET);
}

function commandTimeout() {
  if (process.env.SIVAGENT_TIMEOUT_MS === undefined) return DEFAULT_TIMEOUT;
  const timeout = Number(process.env.SIVAGENT_TIMEOUT_MS);
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 3600000) {
    fail("SIVAGENT_TIMEOUT_MS must be an integer between 1000 and 3600000");
  }
  return timeout;
}

function usage() {
  console.log(`SivAgent-Desktop ${VERSION}

Usage:
  sivagent run [--raw] [--budget CHARS] -- <command> [args...]
  sivagent compact [--budget CHARS] < file
  sivagent recover <handle> [--query TEXT] [--budget CHARS]
  sivagent computer <start|heartbeat|stop|status>
  sivagent update [--check] [--force] [--quiet] [--repo owner/name]
  sivagent doctor
  sivagent stats
  sivagent status

Examples:
  sivagent update --check
  sivagent run -- agent-browser snapshot -i
  sivagent run -- playwright-cli -s=work snapshot
  sivagent run --raw -- git diff
  sivagent compact --budget 4000 < build.log
  sivagent recover <handle> --query "timeout" --budget 3000
  sivagent computer start
  sivagent computer heartbeat
  sivagent computer stop

Output budgets apply to command content; diagnostics are written to stderr.
Secrets are redacted best-effort and are never intentionally cached.
`);
}

function statsCommand() {
  const stats = readStats();
  const saved = Math.max(0, stats.charsIn - stats.charsOut);
  console.log(JSON.stringify({
    version: VERSION,
    ...stats,
    approximateCharsSaved: saved,
    estimatedTokensSaved: Math.floor(saved / 4),
    storage: HOME,
    note: "Token values are rough character-based estimates, not provider billing figures."
  }, null, 2));
}

function recoverCommand(args) {
  const handle = args[0];
  if (!handle || !/^siv-[a-z0-9-]+$/i.test(handle)) fail("provide a valid local recovery handle");
  let query = null;
  let budget = null;
  for (let index = 1; index < args.length; index++) {
    if (args[index] === "--query") {
      if (index + 1 >= args.length) fail("--query requires text");
      query = args[++index].trim();
      if (!query) fail("query text is empty");
    } else if (args[index] === "--budget") {
      if (index + 1 >= args.length) fail("--budget requires a value");
      budget = parseBudget(args[++index]);
    } else {
      fail(`unknown recover argument: ${args[index]}`);
    }
  }

  const file = path.join(CACHE, `${handle}.txt`);
  if (!fs.existsSync(file)) fail("recovery handle expired or not found");
  const original = fs.readFileSync(file, "utf8");
  if (looksSensitive(original)) {
    try { fs.rmSync(file, { force: true }); } catch {}
    fail("sensitive content detected in the recovery entry; the entry was removed without being displayed");
  }

  if (query !== null) {
    const normalizedQuery = query.toLowerCase();
    const lines = original.split(/\r?\n/);
    const ranges = [];
    let matches = 0;
    for (let index = 0; index < lines.length; index++) {
      if (lines[index].toLowerCase().includes(normalizedQuery)) {
        matches++;
        const start = Math.max(0, index - 2);
        const end = Math.min(lines.length, index + 3);
        const previous = ranges.at(-1);
        if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
        else ranges.push([start, end]);
      }
    }
    const result = ranges.length
      ? ranges.map(([start, end]) => lines.slice(start, end).join("\n")).join("\n---\n")
      : `No matching lines for: ${query}`;
    const limit = budget ?? defaultBudget();
    console.error(`[SivAgent] ${matches} matching line(s); ${result.length} recovered characters before budgeting`);
    process.stdout.write(clipText(result, limit));
    return;
  }

  process.stdout.write(budget === null ? original : clipText(original, budget));
}

function runCommand(args) {
  let budget = defaultBudget();
  let raw = false;
  let index = 0;
  while (index < args.length && args[index] !== "--") {
    if (args[index] === "--raw") {
      raw = true;
      index++;
    } else if (args[index] === "--budget") {
      if (index + 1 >= args.length) fail("--budget requires a value");
      budget = parseBudget(args[index + 1]);
      index += 2;
    } else {
      fail("use -- before the command; see sivagent --help", 2);
    }
  }
  if (args[index] !== "--") fail("missing -- before command", 2);
  const [command, ...commandArgs] = args.slice(index + 1);
  if (!command) fail("missing command to execute", 2);

  const start = Date.now();
  const result = crossSpawn.sync(command, commandArgs, {
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    timeout: commandTimeout(),
    windowsHide: true,
    shell: false
  });
  const stdout = result.stdout || "";
  const stderr = result.stderr || "";
  let combined = stdout;
  if (stderr) combined += (combined && !combined.endsWith("\n") ? "\n" : "") + "[stderr]\n" + stderr;
  if (result.error) combined += `\n[sivagent process error] ${result.error.message}`;

  const sensitive = looksSensitive(combined);
  let returned = sensitive ? redact(combined) : raw ? combined : compactOutput(combined, budget);
  let handle = null;
  let cacheWarning = "";
  if (!sensitive && !raw && returned.length < combined.length) {
    try { handle = storeOriginal(combined); }
    catch (error) { cacheWarning = ` · recovery cache unavailable: ${error.message}`; }
  }

  let statsWarning = "";
  try {
    const stats = readStats();
    stats.runs++;
    stats.charsIn += combined.length;
    stats.charsOut += returned.length;
    if (returned.length < combined.length) stats.compressedRuns++;
    if (result.status !== 0 || result.error) stats.errors++;
    writeStats(stats);
  } catch (error) {
    statsWarning = ` · stats unavailable: ${error.message}`;
  }

  const elapsed = Date.now() - start;
  const status = result.status === null ? "unknown" : result.status;
  const signal = result.signal ? ` · signal=${result.signal}` : "";
  console.error(`[SivAgent] ${command} · exit=${status}${signal} · ${elapsed}ms · ${combined.length}→${returned.length} chars · ~${estimateTokens(combined)}→${estimateTokens(returned)} tokens${handle ? ` · recover=${handle}` : ""}${sensitive ? " · secret-like output redacted; original not cached" : ""}${cacheWarning}${statsWarning}`);
  if (returned) process.stdout.write(returned);
  process.exitCode = Number.isInteger(result.status) ? result.status : 1;
}

function compactStdin(args) {
  let budget = defaultBudget();
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--budget") {
      if (index + 1 >= args.length) fail("--budget requires a value");
      budget = parseBudget(args[++index]);
    } else {
      fail(`unknown compact argument: ${args[index]}`, 2);
    }
  }

  const raw = fs.readFileSync(0, "utf8");
  if (looksSensitive(raw)) {
    process.stdout.write(redact(raw));
    console.error("[SivAgent] secret-like input redacted; not cached");
    return;
  }

  const compacted = compactOutput(raw, budget);
  let handle = null;
  let cacheWarning = "";
  if (compacted.length < raw.length) {
    try { handle = storeOriginal(raw); }
    catch (error) { cacheWarning = ` · recovery cache unavailable: ${error.message}`; }
  }
  console.error(`[SivAgent] ${raw.length}→${compacted.length} chars · ~${estimateTokens(raw)}→${estimateTokens(compacted)} tokens${handle ? ` · recover=${handle}` : ""}${cacheWarning}`);
  process.stdout.write(compacted);
}

function toolVersion(tool, args = ["--version"]) {
  const result = crossSpawn.sync(tool, args, {
    encoding: "utf8",
    timeout: 10000,
    windowsHide: true,
    shell: false
  });
  if (result.error?.code === "ENOENT") return { available: false, version: null };
  const output = `${result.stdout || ""}\n${result.stderr || ""}`.trim();
  return {
    available: !result.error || result.error.code !== "ENOENT",
    version: output.split(/\r?\n/)[0].slice(0, 160) || null,
    versionCommandExit: Number.isInteger(result.status) ? result.status : null,
    error: result.error ? result.error.message : null
  };
}

function updateTimeout() {
  const raw = process.env.SIVAGENT_UPDATE_TIMEOUT_MS;
  if (raw === undefined) return 15000;
  const timeout = Number(raw);
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 60000) {
    fail("SIVAGENT_UPDATE_TIMEOUT_MS must be an integer between 1000 and 60000");
  }
  return timeout;
}

function readUpdateState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(UPDATE_STATE_FILE, "utf8"));
    return {
      lastChecked: Number.isFinite(parsed.lastChecked) ? parsed.lastChecked : 0,
      lastAttempt: Number.isFinite(parsed.lastAttempt) ? parsed.lastAttempt : 0,
      latestVersion: typeof parsed.latestVersion === "string" ? parsed.latestVersion : null,
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : null
    };
  } catch {
    return { lastChecked: 0, lastAttempt: 0, latestVersion: null, lastError: null };
  }
}

function writeUpdateState(state) {
  try { writeFileAtomic(UPDATE_STATE_FILE, JSON.stringify(state, null, 2)); } catch {}
}

function parseReleaseVersion(value) {
  const match = String(value || "").trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/);
  return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) } : null;
}

function formatReleaseVersion(value) {
  const parsed = parseReleaseVersion(value);
  return parsed ? `${parsed.major}.${parsed.minor}.${parsed.patch}` : null;
}

function compareReleaseVersions(left, right) {
  const a = parseReleaseVersion(left);
  const b = parseReleaseVersion(right);
  if (!a || !b) return 0;
  return (a.major - b.major) || (a.minor - b.minor) || (a.patch - b.patch);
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

function packageRepositoryRepo() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(INSTALL_ROOT, "package.json"), "utf8"));
    const repository = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    return normalizeRepo(repository);
  } catch {
    return null;
  }
}

function resolveUpdateRepo(explicit = null) {
  if (explicit !== null) return normalizeRepo(explicit);
  const candidates = [process.env.SIVAGENT_UPDATE_REPO];
  for (const file of [UPDATE_REPO_FILE, path.join(INSTALL_ROOT, "release.json")]) {
    try { candidates.push(JSON.parse(fs.readFileSync(file, "utf8")).repo); } catch {}
  }
  candidates.push(packageRepositoryRepo());
  for (const candidate of candidates) {
    const repo = normalizeRepo(candidate);
    if (repo) return repo;
  }
  return null;
}

function resolveUpdateEndpoint(repo, explicitUrl = null) {
  if (explicitUrl) return explicitUrl;
  if (process.env.SIVAGENT_UPDATE_URL) return process.env.SIVAGENT_UPDATE_URL;
  return repo ? `https://api.github.com/repos/${repo}/releases/latest` : null;
}

function releaseInfoFromMetadata(data) {
  const version = formatReleaseVersion(data.version || data.tag_name || data.tag);
  if (!version) throw new Error("update metadata has no valid major.minor.patch version");
  const preferred = [`SivAgent-Desktop-${version}.tar.gz`, `SivAgent-Desktop-${version}.zip`];
  const assets = Array.isArray(data.assets)
    ? data.assets.filter(item => item && typeof item.name === "string" && typeof item.browser_download_url === "string")
    : [];
  let asset = typeof data.asset === "string"
    ? data.asset
    : (assets.find(item => preferred.includes(item.name)) || assets.find(item => /\.(tar\.gz|zip)$/i.test(item.name)) || {}).name || null;
  let assetUrl = typeof data.url === "string"
    ? data.url
    : (assets.find(item => item.name === asset) || {}).browser_download_url || null;
  if (!asset && assetUrl) {
    try {
      const name = decodeURIComponent(new URL(assetUrl).pathname.split("/").pop() || "");
      if (/\.(tar\.gz|zip)$/i.test(name)) asset = name;
    } catch {}
  }
  let sha256 = typeof data.sha256 === "string" && /^[a-f0-9]{64}$/i.test(data.sha256) ? data.sha256.toLowerCase() : null;
  if (!sha256) {
    const match = String(data.body || "").match(/sha256[:=]\s*([a-f0-9]{64})/i);
    if (match) sha256 = match[1].toLowerCase();
  }
  return { version, asset, assetUrl, sha256 };
}

async function fetchUpdateMetadata(url) {
  let response;
  try {
    response = await fetch(url, {
      headers: { accept: "application/vnd.github+json", "user-agent": `SivAgent-Desktop/${VERSION}` },
      signal: AbortSignal.timeout(updateTimeout())
    });
  } catch (error) {
    throw new Error(`update check failed: ${error.message}`);
  }
  if (!response.ok) throw new Error(`update check failed: HTTP ${response.status} from ${url}`);
  let data;
  try { data = await response.json(); } catch { throw new Error("update metadata is not valid JSON"); }
  return releaseInfoFromMetadata(data);
}

function agentSkillDirs() {
  const home = process.env.SIVAGENT_AGENT_HOME || os.homedir();
  const codexHome = process.env.CODEX_HOME || path.join(home, ".codex");
  return {
    opencode: path.join(home, ".config", "opencode", "skills"),
    openclaw: path.join(home, ".openclaw", "skills"),
    "claude-code": path.join(home, ".claude", "skills"),
    codex: path.join(codexHome, "skills"),
    cursor: path.join(home, ".cursor", "skills"),
    hermes: path.join(home, ".hermes", "skills"),
    shared: path.join(home, ".agents", "skills")
  };
}

function syncInstalledSkills(releaseRoot) {
  const source = path.join(releaseRoot, "skills", "sivagent-desktop");
  if (!fs.existsSync(path.join(source, "SKILL.md"))) return [];
  const synced = [];
  for (const [agent, skillsDirectory] of Object.entries(agentSkillDirs())) {
    const destination = path.join(skillsDirectory, "sivagent-desktop");
    if (!fs.existsSync(destination)) continue;
    try {
      fs.rmSync(destination, { recursive: true, force: true });
      fs.cpSync(source, destination, { recursive: true, force: true });
      synced.push(agent);
    } catch (error) {
      console.error(`sivagent: could not refresh the ${agent} skill copy: ${error.message}`);
    }
  }
  return synced;
}

function flattenReleaseDirectory(target) {
  const entries = fs.readdirSync(target, { withFileTypes: true });
  if (entries.length !== 1 || !entries[0].isDirectory()) return;
  if (fs.existsSync(path.join(target, "package.json"))) return;
  const inner = path.join(target, entries[0].name);
  for (const entry of fs.readdirSync(inner)) {
    fs.renameSync(path.join(inner, entry), path.join(target, entry));
  }
  fs.rmdirSync(inner);
}

function maybeAutoUpdate(subcommand) {
  if (process.env.SIVAGENT_AUTO_UPDATE === "0") return;
  if (!UPDATE_AUTO_COMMANDS.includes(subcommand)) return;
  if (!resolveUpdateRepo()) return;
  const state = readUpdateState();
  const now = Date.now();
  if (state.lastAttempt && now - state.lastAttempt < UPDATE_INTERVAL_MS) return;
  state.lastAttempt = now;
  writeUpdateState(state);
  try {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "update", "--quiet"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, SIVAGENT_AUTO_UPDATE: "0" }
    });
    child.unref();
  } catch {}
}

function updateUsageText() {
  return `Usage: sivagent update [--check] [--force] [--quiet] [--repo owner/name] [--url METADATA_URL]

  --check   report the newest release without changing installed files
  --force   reinstall even when the installed version is current
  --quiet   only print failures
  --repo    GitHub repository that publishes SivAgent-Desktop releases
  --url     custom JSON update metadata URL (also SIVAGENT_UPDATE_URL)

The channel comes from --repo, SIVAGENT_UPDATE_REPO, release.json next to the
installed CLI or in the SivAgent data directory, or package.json. A newer
release refreshes the sivagent shim and every installed skill copy.`;
}

async function updateCommand(args) {
  let check = false;
  let force = false;
  let quiet = false;
  let repoFlag = null;
  let urlFlag = null;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--check") check = true;
    else if (arg === "--force") force = true;
    else if (arg === "--quiet" || arg === "-q") quiet = true;
    else if (arg === "--repo") {
      if (index + 1 >= args.length) fail("--repo requires owner/name", 2);
      repoFlag = args[++index];
    } else if (arg === "--url") {
      if (index + 1 >= args.length) fail("--url requires a metadata URL", 2);
      urlFlag = args[++index];
    } else if (arg === "-h" || arg === "--help") {
      console.log(updateUsageText());
      return;
    } else {
      fail(`unknown update argument: ${arg}`, 2);
    }
  }

  const repo = resolveUpdateRepo(repoFlag);
  const endpoint = resolveUpdateEndpoint(repo, urlFlag);
  if (!endpoint) {
    fail("no update repository configured; pass --repo owner/name, set SIVAGENT_UPDATE_REPO, or publish release.json with the GitHub repository");
  }

  let info;
  try {
    info = await fetchUpdateMetadata(endpoint);
  } catch (error) {
    const state = readUpdateState();
    state.lastChecked = Date.now();
    state.lastError = error.message;
    writeUpdateState(state);
    if (check) {
      console.log(JSON.stringify({ currentVersion: VERSION, latestVersion: null, updateAvailable: false, repo, error: error.message }, null, 2));
      process.exitCode = 1;
      return;
    }
    fail(error.message);
  }

  const state = readUpdateState();
  state.lastChecked = Date.now();
  state.lastError = null;
  state.latestVersion = info.version;
  writeUpdateState(state);
  const updateAvailable = compareReleaseVersions(info.version, VERSION) > 0;

  if (check) {
    console.log(JSON.stringify({
      currentVersion: VERSION,
      latestVersion: info.version,
      updateAvailable,
      repo,
      asset: info.asset,
      sha256: info.sha256
    }, null, 2));
    return;
  }

  if (!updateAvailable && !force) {
    if (!quiet) console.log(`SivAgent-Desktop ${VERSION} is up to date.`);
    return;
  }
  if (!info.asset || !info.assetUrl) fail("update metadata does not include a downloadable release asset (.tar.gz or .zip)");

  let response;
  try {
    response = await fetch(info.assetUrl, {
      headers: { "user-agent": `SivAgent-Desktop/${VERSION}` },
      signal: AbortSignal.timeout(60000)
    });
  } catch (error) {
    fail(`download failed: ${error.message}`);
  }
  if (!response.ok) fail(`download failed: HTTP ${response.status} from ${info.assetUrl}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > UPDATE_MAX_ASSET_BYTES) fail("release asset is unexpectedly large (over 50 MiB)");
  if (info.sha256) {
    const digest = crypto.createHash("sha256").update(buffer).digest("hex");
    if (digest !== info.sha256) fail(`release checksum mismatch: expected ${info.sha256}, got ${digest}`);
  }

  fs.mkdirSync(UPDATE_CACHE, { recursive: true, mode: 0o700 });
  const archive = path.join(UPDATE_CACHE, path.basename(info.asset).replace(/[^A-Za-z0-9._-]/g, "_"));
  fs.writeFileSync(archive, buffer, { mode: 0o600 });

  const target = path.join(VERSIONS_DIR, info.version);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  const tarFlags = /\.gz$/i.test(info.asset) ? "-xzf" : "-xf";
  const tarOptions = { encoding: "utf8", timeout: 120000, windowsHide: true, shell: false };
  // Git for Windows puts GNU tar first on PATH, and it misreads a drive-letter
  // archive path as a remote host. Windows' own bsdtar handles it correctly.
  const tarCommands = process.platform === "win32"
    ? [path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), "tar"]
    : ["tar"];
  let extraction = null;
  for (const tarCommand of tarCommands) {
    extraction = crossSpawn.sync(tarCommand, [tarFlags, archive, "-C", target], tarOptions);
    if (!extraction.error) break;
  }
  if (extraction.error || extraction.status !== 0) {
    fs.rmSync(target, { recursive: true, force: true });
    fail(`could not extract ${info.asset}: ${extraction.error?.message || extraction.stderr?.trim() || `tar exited with ${extraction.status}`}`);
  }
  flattenReleaseDirectory(target);

  let packagedVersion = null;
  try {
    packagedVersion = JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8")).version;
  } catch {}
  if (formatReleaseVersion(packagedVersion) !== info.version) {
    fs.rmSync(target, { recursive: true, force: true });
    fail("release archive does not contain a matching SivAgent-Desktop package.json");
  }

  if (process.env.SIVAGENT_UPDATE_SKIP_INSTALL !== "1" && !fs.existsSync(path.join(target, "node_modules", "cross-spawn"))) {
    const npm = crossSpawn.sync("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--silent"], {
      cwd: target,
      encoding: "utf8",
      timeout: 240000,
      windowsHide: true,
      shell: false
    });
    if (npm.error || npm.status !== 0) {
      const fallback = path.join(INSTALL_ROOT, "node_modules");
      if (fs.existsSync(fallback)) {
        fs.cpSync(fallback, path.join(target, "node_modules"), { recursive: true, force: true });
      } else {
        fs.rmSync(target, { recursive: true, force: true });
        fail(`could not install release dependencies: ${npm.error?.message || npm.stderr?.trim() || `npm exited with ${npm.status}`}`);
      }
    }
  }

  writeFileAtomic(UPDATE_VERSION_FILE, `${info.version}\n`);
  try { writeFileAtomic(UPDATE_INSTALL_ROOT_FILE, `${INSTALL_ROOT}\n`); } catch {}
  const synced = syncInstalledSkills(target);
  try { fs.rmSync(archive, { force: true }); } catch {}
  if (!quiet) {
    console.log(`Updated SivAgent-Desktop ${VERSION} → ${info.version}. The sivagent shim switches versions automatically; refreshed skill copies: ${synced.length ? synced.join(", ") : "none installed"}.`);
  }
}

function doctorCommand() {
  let homeWritable = true;
  let homeError = null;
  try {
    fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
    fs.accessSync(HOME, fs.constants.W_OK);
  } catch (error) {
    homeWritable = false;
    homeError = error.message;
  }
  const tools = Object.fromEntries(["agent-desktop", "agent-browser", "playwright-cli"].map(tool => [tool, toolVersion(tool)]));
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const desktopPlatform = process.platform === "win32" || process.platform === "darwin";
  const report = {
    ok: nodeMajor >= 22 && desktopPlatform && homeWritable && Object.values(tools).every(tool => tool.available),
    version: VERSION,
    node: { version: process.version, supported: nodeMajor >= 22, required: ">=22" },
    platform: { name: process.platform, desktopSupported: desktopPlatform },
    home: { path: HOME, writable: homeWritable, error: homeError },
    tools,
    overlay: process.platform === "win32"
      ? toolVersion("powershell.exe", ["-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"])
      : { available: false, reason: "Windows only" }
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

async function computerCommand(args) {
  const usageText = "use: sivagent computer <start|heartbeat|stop|status>";
  if (process.platform !== "win32") fail("the SivAgent Computer visual overlay is currently supported on Windows only");
  if (args.length !== 1) fail(usageText, 2);
  const action = args[0].toLowerCase();
  if (!["start", "heartbeat", "stop", "status"].includes(action)) fail(usageText, 2);

  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const stateFile = path.join(HOME, "computer-overlay.state");
  const pidFile = path.join(HOME, "computer-overlay.pid");
  const errorFile = path.join(HOME, "computer-overlay.log");

  function readProcessState() {
    try {
      const stat = fs.statSync(pidFile);
      if (stat.mtimeMs < Date.now() - os.uptime() * 1000) return null;
      const values = Object.fromEntries(fs.readFileSync(pidFile, "utf8").trim()
        .split(/\r?\n/).map(line => line.split("=", 2)).filter(parts => parts.length === 2));
      const pid = Number(values.pid);
      const ownerPid = Number(values.ownerPid || 0);
      if (!Number.isInteger(pid) || pid <= 0 || !values.token) return null;
      return { pid, token: values.token, ownerPid: Number.isInteger(ownerPid) ? ownerPid : 0 };
    } catch {
      return null;
    }
  }

  function isRunning(pid) {
    if (!pid) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return error?.code === "EPERM";
    }
  }

  function activeState() {
    try {
      const stat = fs.statSync(stateFile);
      return {
        active: fs.readFileSync(stateFile, "utf8").trim() === "active",
        fresh: Date.now() - stat.mtimeMs <= OVERLAY_LEASE_MS
      };
    } catch {
      return { active: false, fresh: false };
    }
  }

  function overlayError() {
    try { return fs.readFileSync(errorFile, "utf8").trim().slice(-800); }
    catch { return ""; }
  }

  let processState = readProcessState();
  let running = isRunning(processState?.pid);
  if (action === "status") {
    const state = activeState();
    console.log(JSON.stringify({
      platform: process.platform,
      overlay: state.active && state.fresh && running ? "active" : "inactive",
      processRunning: running,
      pid: running ? processState.pid : null,
      ownerPid: processState?.ownerPid || null,
      leaseStale: state.active && !state.fresh,
      leaseMinutes: OVERLAY_LEASE_MINUTES,
      monitorGlow: "blue",
      label: "HARNESS / AGENT IS CONTROLLING YOUR COMPUTER",
      product: "SivAgent Computer"
    }, null, 2));
    return;
  }

  if (action === "stop") {
    writeFileAtomic(stateFile, "inactive");
    const deadline = Date.now() + 5000;
    while (running && Date.now() < deadline) {
      await delay(100);
      running = isRunning(processState.pid);
    }
    if (!running) {
      const current = readProcessState();
      if (!current || current.pid === processState?.pid) {
        try { fs.rmSync(pidFile, { force: true }); } catch {}
      }
      console.log("SivAgent Computer overlay stopped.");
      return;
    }
    fail(`overlay process ${processState.pid} did not stop within 5 seconds; inactive state was requested`);
  }

  if (action === "heartbeat") {
    if (!running) fail("cannot heartbeat: no running overlay process");
    writeFileAtomic(stateFile, "active");
    await delay(150);
    if (!isRunning(processState.pid)) fail("overlay exited while refreshing its lease");
    console.log(`SivAgent Computer overlay heartbeat accepted (pid ${processState.pid}).`);
    return;
  }

  if (!fs.existsSync(OVERLAY_SCRIPT)) fail("computer overlay script is missing from this installation");
  if (running) {
    writeFileAtomic(stateFile, "active");
    await delay(180);
    processState = readProcessState();
    running = isRunning(processState?.pid);
    if (running) {
      console.log(`SivAgent Computer overlay active (pid ${processState.pid}).`);
      return;
    }
  }

  let ownerPid = 0;
  if (process.env.SIVAGENT_OWNER_PID !== undefined) {
    ownerPid = Number(process.env.SIVAGENT_OWNER_PID);
    if (!Number.isInteger(ownerPid) || ownerPid <= 0) fail("SIVAGENT_OWNER_PID must be a positive integer");
  }
  const sessionToken = crypto.randomBytes(16).toString("hex");
  try { fs.rmSync(pidFile, { force: true }); } catch {}
  try { fs.rmSync(errorFile, { force: true }); } catch {}
  writeFileAtomic(stateFile, "active");
  // A child process launched directly shares this CLI's console, so the overlay
  // is torn down the moment the CLI exits. Start-Process gives the overlay its
  // own hidden process that outlives the command that started it.
  const overlayArgs = [
    "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden",
    "-File", OVERLAY_SCRIPT,
    "-StatePath", stateFile,
    "-PidPath", pidFile,
    "-ErrorPath", errorFile,
    "-SessionToken", sessionToken,
    "-OwnerPid", String(ownerPid),
    "-LeaseMinutes", String(OVERLAY_LEASE_MINUTES)
  ];
  const argumentList = overlayArgs.map(arg => `"${String(arg).replace(/"/g, '\\"')}"`).join(" ");
  const launcherCommand = `Start-Process -FilePath "powershell.exe" -WindowStyle Hidden -ArgumentList '${argumentList.replace(/'/g, "''")}'`;
  const launcher = spawn("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", launcherCommand
  ], { stdio: "ignore", windowsHide: true });
  let spawnError = null;
  let launcherExit = null;
  launcher.once("error", error => { spawnError = error; });
  launcher.once("exit", code => { launcherExit = code; });
  launcher.unref();

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (spawnError) break;
    if (launcherExit !== null && launcherExit !== 0) break;
    const candidate = readProcessState();
    if (candidate?.token === sessionToken && isRunning(candidate.pid)) {
      console.log(`SivAgent Computer overlay active (pid ${candidate.pid}).`);
      return;
    }
    await delay(150);
  }

  writeFileAtomic(stateFile, "inactive");
  const launcherDetail = spawnError?.message ||
    (launcherExit !== null && launcherExit !== 0 ? `the hidden launcher exited with code ${launcherExit}` : "");
  const detail = launcherDetail || overlayError() || "the overlay did not report a ready process";
  fail(`computer overlay failed to start: ${detail}`);
}

const [subcommand, ...args] = process.argv.slice(2);
if (["run", "compact", "recover"].includes(subcommand)) {
  try { cleanupCache(); } catch {}
}
maybeAutoUpdate(subcommand);

switch (subcommand) {
  case "run": runCommand(args); break;
  case "compact": compactStdin(args); break;
  case "recover": recoverCommand(args); break;
  case "computer": await computerCommand(args); break;
  case "update": await updateCommand(args); break;
  case "doctor": doctorCommand(); break;
  case "stats": statsCommand(); break;
  case "status": {
    const updateState = readUpdateState();
    let activeVersion = null;
    try { activeVersion = fs.readFileSync(UPDATE_VERSION_FILE, "utf8").trim() || null; } catch {}
    console.log(JSON.stringify({
      version: VERSION,
      home: HOME,
      wrapperReady: true,
      node: process.version,
      nodeSupported: Number(process.versions.node.split(".")[0]) >= 22,
      desktopPlatform: process.platform === "win32" || process.platform === "darwin",
      update: {
        currentVersion: VERSION,
        activeVersion,
        repo: resolveUpdateRepo(),
        latestVersion: updateState.latestVersion,
        updateAvailable: updateState.latestVersion ? compareReleaseVersions(updateState.latestVersion, VERSION) > 0 : null,
        lastChecked: updateState.lastChecked ? new Date(updateState.lastChecked).toISOString() : null,
        lastError: updateState.lastError,
        autoUpdate: process.env.SIVAGENT_AUTO_UPDATE !== "0",
        checkIntervalHours: Math.round(UPDATE_INTERVAL_MS / 3600000)
      }
    }, null, 2));
    break;
  }
  case "-h":
  case "--help":
  case "help":
  case undefined:
    usage();
    break;
  default:
    console.error(`sivagent: unknown command: ${subcommand}`);
    usage();
    process.exitCode = 2;
}
