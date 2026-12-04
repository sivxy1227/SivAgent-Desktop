# Agent compatibility

The portable skill uses standard `SKILL.md` and local CLI commands. Installing the skill does not automatically grant terminal access, MCP permissions or OS accessibility permission.

| Agent | Global skill directory |
|---|---|
| OpenCode | `~/.config/opencode/skills/sivagent-desktop/` |
| OpenClaw | `~/.openclaw/skills/sivagent-desktop/` |
| Claude Code | `~/.claude/skills/sivagent-desktop/` |
| Codex | `~/.codex/skills/sivagent-desktop/` |
| Cursor | `~/.cursor/skills/sivagent-desktop/` |
| Hermes | `~/.hermes/skills/sivagent-desktop/` |
| Shared Agent Skills | `~/.agents/skills/sivagent-desktop/` |

The installer can copy the skill into all six native directories. Agent versions and custom homes may differ; verify discovery in each installed agent. Keep `AGENTS.md` or native rule files small and point them to SivAgent rather than copying the entire skill body.

## Automatic activation

The skill description is broad so agents can discover it for desktop/browser tasks. For stronger always-on behavior, use the short activation snippet from `integrations/always-on-rule.md` in the agent's global instructions/rules. This avoids asking the user to explicitly name the skill.

## CLI wrapper

The installer creates a `sivagent` shim in the SivAgent data directory's `bin` folder and adds it to the user PATH; a global npm install is not required. All listed agents need authorized local terminal access to invoke `sivagent`. Installed skill copies refresh themselves from GitHub Releases through `sivagent update` (and the automatic daily check). Do not register redundant MCP tools for routine browser use; CLI reduces schema overhead. MCP may be used for special workflows where structured long-lived state is genuinely useful.
