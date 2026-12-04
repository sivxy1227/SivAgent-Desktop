param(
  [string[]]$Agents = @("all"),
  [switch]$InstallTools,
  [string]$Repo,
  [switch]$NoPathUpdate
)
$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$SkillSource = Join-Path $Root "skills\sivagent-desktop"
if (-not (Test-Path (Join-Path $SkillSource "SKILL.md"))) { throw "Skill source not found." }
if ($Repo -and $Repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { throw "-Repo must use the owner/name form." }

$HomeDir = if ($env:SIVAGENT_AGENT_HOME) { $env:SIVAGENT_AGENT_HOME } else { [Environment]::GetFolderPath("UserProfile") }
$Targets = @{
  "opencode"    = Join-Path $HomeDir ".config\opencode\skills"
  "openclaw"    = Join-Path $HomeDir ".openclaw\skills"
  "claude-code" = Join-Path $HomeDir ".claude\skills"
  "codex"       = if ($env:CODEX_HOME) { Join-Path $env:CODEX_HOME "skills" } else { Join-Path $HomeDir ".codex\skills" }
  "cursor"      = Join-Path $HomeDir ".cursor\skills"
  "hermes"      = Join-Path $HomeDir ".hermes\skills"
  "shared"      = Join-Path $HomeDir ".agents\skills"
}
if ($Agents -contains "all") { $Selected = @("opencode","openclaw","claude-code","codex","cursor","hermes") }
else { $Selected = $Agents | ForEach-Object { $_.ToLowerInvariant() } }
foreach ($Agent in $Selected) {
  if (-not $Targets.ContainsKey($Agent)) { throw "Unknown agent: $Agent" }
  $DestRoot = $Targets[$Agent]
  New-Item -ItemType Directory -Force -Path $DestRoot | Out-Null
  $Dest = Join-Path $DestRoot "sivagent-desktop"
  if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
  Copy-Item -Recurse -Force $SkillSource $Dest
  Write-Host "Installed $Agent -> $Dest"
}

$SivHome = if ($env:SIVAGENT_HOME) { $env:SIVAGENT_HOME } else { Join-Path $env:LOCALAPPDATA "SivAgent-Desktop" }
@("apps","browsers","research","cache\compact","cache\update","bin","versions") | ForEach-Object {
  New-Item -ItemType Directory -Force -Path (Join-Path $SivHome $_) | Out-Null
}
$BinDir = Join-Path $SivHome "bin"

$CmdShim = @'
@echo off
setlocal
set "SIVAGENT_HOME_DIR=%SIVAGENT_HOME%"
if not defined SIVAGENT_HOME_DIR set "SIVAGENT_HOME_DIR=%LOCALAPPDATA%\SivAgent-Desktop"
set "SIVAGENT_VERSION="
if exist "%SIVAGENT_HOME_DIR%\version" set /p SIVAGENT_VERSION=<"%SIVAGENT_HOME_DIR%\version"
set "SIVAGENT_CLI=%SIVAGENT_HOME_DIR%\versions\%SIVAGENT_VERSION%\scripts\sivagent.mjs"
if not exist "%SIVAGENT_CLI%" if exist "%SIVAGENT_HOME_DIR%\install-root" set /p SIVAGENT_ROOT=<"%SIVAGENT_HOME_DIR%\install-root"
if not exist "%SIVAGENT_CLI%" if defined SIVAGENT_ROOT set "SIVAGENT_CLI=%SIVAGENT_ROOT%\scripts\sivagent.mjs"
if not exist "%SIVAGENT_CLI%" (
  echo sivagent: SivAgent-Desktop installation not found; run the installer again. 1>&2
  exit /b 1
)
node "%SIVAGENT_CLI%" %*
exit /b %ERRORLEVEL%
'@
Set-Content -Path (Join-Path $BinDir "sivagent.cmd") -Value $CmdShim -Encoding ascii

$PowerShellShim = @'
$Base = if ($env:SIVAGENT_HOME) { $env:SIVAGENT_HOME } else { Join-Path $env:LOCALAPPDATA "SivAgent-Desktop" }
$Version = if (Test-Path (Join-Path $Base "version")) { (Get-Content (Join-Path $Base "version") -Raw).Trim() } else { "" }
$Cli = if ($Version) { Join-Path $Base "versions\$Version\scripts\sivagent.mjs" } else { "" }
if (-not $Cli -or -not (Test-Path $Cli)) {
  $InstallRoot = if (Test-Path (Join-Path $Base "install-root")) { (Get-Content (Join-Path $Base "install-root") -Raw).Trim() } else { "" }
  $Cli = if ($InstallRoot) { Join-Path $InstallRoot "scripts\sivagent.mjs" } else { "" }
}
if (-not $Cli -or -not (Test-Path $Cli)) {
  Write-Error "sivagent: SivAgent-Desktop installation not found; run the installer again."
  exit 1
}
& node $Cli @args
exit $LASTEXITCODE
'@
Set-Content -Path (Join-Path $BinDir "sivagent.ps1") -Value $PowerShellShim -Encoding ascii
Set-Content -Path (Join-Path $SivHome "install-root") -Value $Root -Encoding ascii

if (-not $NoPathUpdate) {
  $normalizedBin = $BinDir.TrimEnd('\')
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $entries = @($userPath -split ';' | Where-Object { $_ -and $_.Trim() } | Where-Object { $_.TrimEnd('\') -ine $normalizedBin })
  [Environment]::SetEnvironmentVariable("Path", ((@($BinDir) + $entries) -join ';'), "User")
  $processEntries = @($env:Path -split ';' | Where-Object { $_ -and $_.Trim() } | Where-Object { $_.TrimEnd('\') -ine $normalizedBin })
  $env:Path = (@($BinDir) + $processEntries) -join ';'
  Write-Host "Added $BinDir to the user PATH; new terminals can run 'sivagent'."
}
else {
  Write-Host "Skipped the PATH update; run '$BinDir\sivagent.cmd <command>' instead."
}

$ReleaseSource = Join-Path $Root "release.json"
$ReleaseTarget = Join-Path $SivHome "release.json"
if ($Repo) {
  Set-Content -Path $ReleaseTarget -Value ([ordered]@{ repo = $Repo } | ConvertTo-Json) -Encoding utf8
  Write-Host "Update channel: $Repo"
}
elseif (Test-Path $ReleaseSource) {
  Copy-Item -Force $ReleaseSource $ReleaseTarget
  Write-Host "Update channel: $((Get-Content $ReleaseSource -Raw | ConvertFrom-Json).repo)"
}
else {
  Write-Warning "No release repository configured yet; rerun with -Repo owner/name once the GitHub release exists."
}

if ($Selected -contains "opencode") {
  $OpenCodePluginDir = Join-Path $HomeDir ".config\opencode\plugins\sivagent-computer-indicator"
  New-Item -ItemType Directory -Force -Path $OpenCodePluginDir | Out-Null
  Copy-Item -Force (Join-Path $Root "integrations\opencode-plugin\index.js") (Join-Path $OpenCodePluginDir "index.js")
  Write-Host "Installed OpenCode auto-indicator plugin -> $OpenCodePluginDir"
}

if ($InstallTools) {
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw "Install Node.js 22+ and npm, then rerun." }
  npm install -g agent-desktop agent-browser @playwright/cli
  if ($LASTEXITCODE -ne 0) { throw "Browser/desktop CLI installation failed." }
  agent-browser install
  if ($LASTEXITCODE -ne 0) { throw "agent-browser runtime install failed." }
  playwright-cli install-browser
  if ($LASTEXITCODE -ne 0) { throw "Playwright browser install failed." }
  agent-desktop status
}

$Shim = Join-Path $BinDir "sivagent.cmd"
if (Test-Path $Shim) {
  try { & $Shim update --quiet *> $null } catch {}
}
Write-Host "SivAgent-Desktop installation complete."
Write-Host "The CLI and installed skill copies refresh themselves from GitHub releases."
Write-Host "For automatic discovery, add integrations/always-on-rule.md to the agent's global instructions."
