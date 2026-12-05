[中文](README.md)

# Antigravity Codex Orchestrator

Automatically dispatch work to the local Codex CLI from Antigravity's Orchestrator Mode. The Planner breaks down the work, and the Executor selects a route based on the current settings and checks the result. Use the embedded settings panel to switch executors, collaboration modes, models, and reasoning effort.

## Features

- **Four configuration-driven routes**. Choose the Antigravity default executor, automatic Codex delegation, review-only, or rescue.
- **Native MCP App**. Open the settings panel inside the Antigravity App, save changes immediately, and inspect Codex 5-hour/weekly quotas, reset times, and available reset credits.
- **Quiet config sync**. `PreInvocation` injects settings on the first invocation of a conversation and when settings change. It stays silent while the configuration is unchanged.
- **Single-line allowlist**. `PreToolUse` auto-approves supported subcommands that point to this plugin's runner. Each command must fit on one line and omit `;`, `&`, `|`, `<`, `>`, backticks, and `$(`.
- **Native Windows support**. Supports PowerShell home paths, paths with spaces, and the npm-installed Codex command entry point. Use `--prompt-file` to read a long prompt from disk.

```mermaid
flowchart LR
    UI["MCP App settings panel"] --> CFG["orchestrator-config.json"]
    CLI["Runner config command"] --> CFG
    CFG --> SYNC["PreInvocation config sync"]
    SYNC --> PLAN["Planner"]
    PLAN --> EX["Executor"]
    EX -->|default| NATIVE["Antigravity default executor"]
    EX -->|delegate / review-only / rescue| HOOK["PreToolUse allowlist"]
    HOOK --> RUN["codex-runner.mjs"]
    RUN --> CODEX["Local Codex CLI"]
    CODEX --> EX
```

## Requirements

- Node.js 18.18+ and npm. Node.js 20+ is recommended for building the settings panel because some UI dependencies declare that minimum.
- Antigravity 2.0 App, IDE, or CLI. Open the graphical panel in the App, or use configuration commands in the IDE or CLI. See the [Antigravity plugins docs](https://antigravity.google/docs/plugins) and [MCP Apps docs](https://antigravity.google/docs/mcp-apps).
- Install `@openai/codex` and sign in to run Codex tasks. Run the following commands before or after installing the plugin.

```sh
npm install -g @openai/codex
codex login
```

## Install, upgrade, and uninstall

Download or clone this repository and run the script for your platform from the repository root.

**Windows PowerShell**

```powershell
.\install.ps1
```

If the PowerShell execution policy blocks local scripts, start a process with `RemoteSigned` for this installation.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\install.ps1
```

**macOS / Linux Bash**

```bash
bash ./install.sh
```

The script installs the plugin to `~/.gemini/config/plugins/codex`, installs MCP dependencies when missing or changed, and builds the settings panel. If the Codex CLI is missing, the script prints installation instructions and continues. Restart Antigravity, open **Codex Orchestrator**, and check the current executor and mode. You can also verify the config with `config get --json` or check the Codex CLI and sign-in status with `setup` as shown below.

To upgrade, run the same script from the new version of the repository. The script preserves an existing `orchestrator-config.json` in the installation directory.

To uninstall, close Antigravity first. To keep your settings, copy the installed `orchestrator-config.json` to another location before removing the plugin directory.

```powershell
Remove-Item -LiteralPath "$HOME\.gemini\config\plugins\codex" -Recurse
```

```bash
rm -r -- "$HOME/.gemini/config/plugins/codex"
```

## Settings panel

There are three ways to open the panel in the Antigravity 2.0 App.

1. Select **Codex Orchestrator** from the `+` menu in the right auxiliary pane.
2. Open Plugins in the left sidebar and select the global **Codex Orchestrator** entry.
3. Ask Antigravity to call `open_codex_settings` in the conversation to open the panel beside it.

The default **Auto** setting follows Antigravity’s locale and displays Chinese for Chinese locales and English otherwise. Switch anytime using **Auto / 中 / EN** at the top right. The panel’s **Reset** button keeps your language preference.

| Executor | Mode | Behavior |
| --- | --- | --- |
| Antigravity default executor | — | Antigravity implements, debugs, and checks the work. You can still ask for Codex explicitly on a turn. |
| Codex | `delegate` (default) | Codex handles features, multi-file changes, and complex debugging. Antigravity plans and verifies the work and handles questions and very small edits. |
| Codex | `review-only` | Antigravity implements and tests the changes. Codex gives substantive changes a read-only review. |
| Codex | `rescue` | Antigravity tries first. Codex diagnoses or fixes the problem after two consecutive test or build failures, or when the root cause is difficult to isolate. |

Set the model and reasoning effort independently, or let each inherit from the Codex CLI's `~/.codex/config.toml` or built-in defaults. The panel reads the local model cache without a model request. Saved changes reach the conversation at the next invocation. Resetting selects `codex` + `delegate` and restores inheritance for model and effort.

The panel also displays a **Codex Quotas & Reset Credits** section at the top: it queries the local `codex app-server` read-only for 5-hour and weekly remaining percentages with reset countdowns, automatically lists available reset credits sorted by earliest expiration, and supports redeeming a credit behind an inline confirmation bar with an idempotency key.

## CLI configuration and debugging

Run the command for your platform from the workspace you want to work in. Replace `config get --json` with a command tail from the table to run another operation.

```powershell
node "$HOME\.gemini\config\plugins\codex\scripts\codex-runner.mjs" config get --json
```

```bash
node "$HOME/.gemini/config/plugins/codex/scripts/codex-runner.mjs" config get --json
```

| Command tail | Purpose |
| --- | --- |
| `setup` | Check Codex CLI version and sign-in status. |
| `config get --json` | Show saved settings, CLI defaults, and effective values. |
| `config set --executor default` | Switch to the Antigravity default executor. |
| `config set --executor codex --mode review-only --model gpt-5.3-codex --effort medium` | Switch to read-only Codex review with an example model and reasoning effort. |
| `config set --model default --effort default` | Inherit the model and reasoning effort from the CLI. |
| `config set --language auto\|zh\|en` | Follow Antigravity’s locale or select Chinese or English. |
| `config reset` | Restore the plugin defaults, including Auto for the panel language. |
| `task --cwd . --write --background --prompt-file .codex-tasks/task.md` | Read a prepared task file, start a writable background job, and return its ID. Omit `--write` for read-only mode. |
| `status` / `status JOB_ID` | List jobs or check a specific background job's progress. |
| `result JOB_ID` | Read a background job's result. |
| `cancel JOB_ID` | Stop a background job. |

## Repository layout and local verification

```text
install.ps1 / install.sh             Global installation and upgrades
plugins/codex/
  rules/AGENTS.md                    Planner and Executor routing rules
  skills/                            Codex usage guides
  scripts/                           Runner, background jobs, and lifecycle hooks
  hooks.json / mcp_config.json        Antigravity registration
  orchestrator-config.json           Plugin defaults
  mcp/                               Stdio server and settings panel source
tests/verify.mjs                      Six zero-cost checks
```

Run these commands from the repository root.

```sh
npm --prefix plugins/codex/mcp install
npm run build:ui
npm test
```

The suite covers privacy, runner arguments, the config CLI, both hooks, and MCP Stdio. It uses a temporary plugin installation and model cache, cleans up on exit, and preserves workspace settings. It requires no Codex sign-in or paid model calls.

## Credits and license

Thanks to [vacuityv/codex-plugin-antigravity](https://github.com/vacuityv/codex-plugin-antigravity) for the upstream Antigravity port and to [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc) for the original Codex plugin design.

This project uses the [MIT License](LICENSE).
