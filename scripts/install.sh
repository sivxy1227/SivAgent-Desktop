#!/usr/bin/env bash
set -euo pipefail
AGENTS="all"
INSTALL_TOOLS=0
PATH_UPDATE=1
REPO=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --agents) AGENTS="${2:-all}"; shift 2 ;;
    --install-tools) INSTALL_TOOLS=1; shift ;;
    --no-path-update) PATH_UPDATE=0; shift ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    -h|--help) echo "Usage: ./install.sh [--agents all|opencode,openclaw,claude-code,codex,cursor,hermes,shared] [--install-tools] [--repo owner/name] [--no-path-update]"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done
if [[ -n "$REPO" && ! "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
  echo "--repo must use the owner/name form" >&2
  exit 2
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/skills/sivagent-desktop"
[[ -f "$SRC/SKILL.md" ]] || { echo "Missing SivAgent skill source" >&2; exit 1; }
if [[ "$AGENTS" == "all" ]]; then
  SELECTED=(opencode openclaw claude-code codex cursor hermes)
else
  IFS=',' read -r -a SELECTED <<< "$AGENTS"
fi
AGENT_HOME="${SIVAGENT_AGENT_HOME:-$HOME}"
CODEX_ROOT="${CODEX_HOME:-$AGENT_HOME/.codex}"
for agent in "${SELECTED[@]}"; do
  case "$agent" in
    opencode) target="$AGENT_HOME/.config/opencode/skills" ;;
    openclaw) target="$AGENT_HOME/.openclaw/skills" ;;
    claude-code) target="$AGENT_HOME/.claude/skills" ;;
    codex) target="$CODEX_ROOT/skills" ;;
    cursor) target="$AGENT_HOME/.cursor/skills" ;;
    hermes) target="$AGENT_HOME/.hermes/skills" ;;
    shared) target="$AGENT_HOME/.agents/skills" ;;
    *) echo "Unknown agent target: $agent" >&2; exit 2 ;;
  esac
  mkdir -p "$target"
  rm -rf "$target/sivagent-desktop"
  cp -R "$SRC" "$target/sivagent-desktop"
  echo "Installed $agent -> $target/sivagent-desktop"
done
if [[ "$OSTYPE" == "darwin"* ]]; then
  DEFAULT_HOME="$HOME/Library/Application Support/SivAgent-Desktop"
else
  DEFAULT_HOME="${XDG_DATA_HOME:-$HOME/.local/share}/SivAgent-Desktop"
fi
SIVAGENT_HOME="${SIVAGENT_HOME:-$DEFAULT_HOME}"
mkdir -p "$SIVAGENT_HOME"/{apps,browsers,research,cache/compact,cache/update,bin,versions}
BIN_DIR="$SIVAGENT_HOME/bin"
cat > "$BIN_DIR/sivagent" <<'SIVAGENT_SHIM'
#!/usr/bin/env bash
set -euo pipefail
if [[ -n "${SIVAGENT_HOME:-}" ]]; then
  base="$SIVAGENT_HOME"
elif [[ "$(uname -s)" == "Darwin" ]]; then
  base="$HOME/Library/Application Support/SivAgent-Desktop"
else
  base="${XDG_DATA_HOME:-$HOME/.local/share}/SivAgent-Desktop"
fi
version="$(cat "$base/version" 2>/dev/null || true)"
cli=""
[[ -n "$version" ]] && cli="$base/versions/$version/scripts/sivagent.mjs"
if [[ ! -f "$cli" && -f "$base/install-root" ]]; then
  cli="$(cat "$base/install-root")/scripts/sivagent.mjs"
fi
if [[ ! -f "$cli" ]]; then
  echo "sivagent: SivAgent-Desktop installation not found; run the installer again" >&2
  exit 1
fi
exec node "$cli" "$@"
SIVAGENT_SHIM
chmod +x "$BIN_DIR/sivagent"
printf '%s\n' "$ROOT" > "$SIVAGENT_HOME/install-root"
if [[ "$PATH_UPDATE" -eq 1 ]]; then
  LOCAL_BIN="$HOME/.local/bin"
  mkdir -p "$LOCAL_BIN"
  cp "$BIN_DIR/sivagent" "$LOCAL_BIN/sivagent"
  chmod +x "$LOCAL_BIN/sivagent"
  if ! ls "$HOME/.zshrc" "$HOME/.bashrc" "$HOME/.profile" >/dev/null 2>&1; then
    touch "$HOME/.profile"
  fi
  for profile in "$HOME/.zshrc" "$HOME/.bashrc" "$HOME/.profile"; do
    [[ -f "$profile" ]] || continue
    if grep -q "SivAgent-Desktop PATH" "$profile" 2>/dev/null; then
      continue
    fi
    {
      printf '\n# SivAgent-Desktop PATH\n'
      printf 'case ":$PATH:" in *":%s:"*) ;; *) export PATH="%s:$PATH" ;; esac\n' "$LOCAL_BIN" "$LOCAL_BIN"
    } >> "$profile"
    echo "Added $LOCAL_BIN to PATH in $profile"
  done
  echo "Open a new terminal to use 'sivagent'."
else
  echo "Skipped the PATH update; run '$BIN_DIR/sivagent <command>' instead."
fi
if [[ -n "$REPO" ]]; then
  printf '{\n  "repo": "%s"\n}\n' "$REPO" > "$SIVAGENT_HOME/release.json"
  echo "Update channel: $REPO"
elif [[ -f "$ROOT/release.json" ]]; then
  cp "$ROOT/release.json" "$SIVAGENT_HOME/release.json"
  echo "Update channel: $(grep -o '"repo"[[:space:]]*:[[:space:]]*"[^"]*"' "$SIVAGENT_HOME/release.json" | head -1)"
else
  echo "No release repository configured yet; rerun with --repo owner/name once the GitHub release exists."
fi
if [[ "$INSTALL_TOOLS" -eq 1 ]]; then
  command -v npm >/dev/null 2>&1 || { echo "Install Node.js 22+ and npm first." >&2; exit 1; }
  npm install -g agent-desktop agent-browser @playwright/cli
  agent-browser install
  playwright-cli install-browser
  agent-desktop status
fi
"$BIN_DIR/sivagent" update --quiet >/dev/null 2>&1 || true
echo "SivAgent-Desktop installation complete."
echo "The CLI and installed skill copies refresh themselves from GitHub releases."
echo "For automatic discovery, add integrations/always-on-rule.md to the agent's global instructions."
