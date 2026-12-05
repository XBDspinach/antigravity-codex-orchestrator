---
name: codex
description: Delegate coding, debugging, or investigation tasks to OpenAI Codex, or get a Codex code review, from inside Antigravity. Activate this skill whenever the user asks to "use Codex", "ask Codex", "review with Codex", "get a second opinion from Codex", "delegate this to Codex", or otherwise hand work to the OpenAI Codex CLI. The Antigravity agent shells out to the local `codex` CLI via a bundled Node runner.
---

# Use Codex from Antigravity

This skill lets the Antigravity (Gemini) agent hand work to **OpenAI Codex** by
running a bundled Node runner in the terminal. Everything goes through one
entrypoint that shells out to `codex exec`.

Pass one command per `run_command` call. The `PreToolUse` allowlist rejects newlines, `;`, `&&`, `|`, `<`, `>`, backticks, and `$(`. Use the path for the active plugin installation.

Windows PowerShell

```powershell
node "$HOME\.gemini\config\plugins\codex\scripts\codex-runner.mjs" setup
```

macOS / Linux Bash

```bash
node "$HOME/.gemini/config/plugins/codex/scripts/codex-runner.mjs" setup
```

For a workspace-scoped installation, use the absolute path to the runner under that workspace's `.agents/plugins/codex` directory.

## When to use which command

| User intent | Command |
|---|---|
| "Is Codex set up / installed?" | `setup` |
| "Review my changes with Codex" | `review` |
| "Challenge this design / adversarial review" | `adversarial-review "<focus>"` |
| "Delegate this / ask Codex to fix/build X" | `task "<what to do>"` |
| "How's the background Codex job?" | `status` |
| "Show me Codex's result" | `result` |
| "Stop the Codex job" | `cancel` |
| "Switch executor / Codex mode / model / panel language" | `config [get\|set\|reset]` (or open **Codex Orchestrator**) |

## How to run each

- **Setup check**. Run the platform's `setup` command above. If Codex is missing, install it with `npm install -g @openai/codex`. Sign in with `codex login`.

- **Orchestrator settings (UI panel or CLI)**:
  - Open **Codex Orchestrator** from the Antigravity side pane `+` menu or left sidebar, or call MCP tool `open_codex_settings`. Choose the executor, Codex collaboration mode (`delegate` / `review-only` / `rescue`), model, and reasoning effort. Use **Auto / 中 / EN** to switch the panel language.
  - Replace `setup` in the platform command with one of these command tails.
    ```text
    config get
    config set --executor codex --mode delegate --model gpt-5.3-codex --effort high
    config set --language en
    config reset
    ```

- **Code review** (read-only). Use `review --base main` to compare against `main`.
  Omit `--base` to review uncommitted working-tree changes. Add `--background`
  for large diffs, then poll with `status` and fetch with `result`.

- **Delegate a task**. Use this command tail with the platform's runner path.
  ```text
  task --cwd "." --write --effort high --prompt-file ".codex-tasks/task.md"
  ```
  Key options for `task` (and `--cwd` / `--effort` also work on `review`):
  - `--cwd <dir>`: target repository / working directory (avoids `cd <dir> &&` so the single-line allowlist hook matches).
  - `--prompt-file <file>`: read the full task spec from disk and stream it via stdin (avoids Windows quoting/length limits and flag collisions).
  - `--`: stop parsing runner flags so inline prompt text containing `--flags` is preserved verbatim.
  - `--write`: use `workspace-write` sandbox instead of `read-only`.
  - `--effort <level>`: pass `-c model_reasoning_effort=<level>` (`low`, `medium`, `high`, `xhigh`, etc.).
  - `--worktree`: isolate edits in a Codex-managed Git worktree.
  - `--resume-last`: continue Codex's previous session in `cwd`.

  **Foreground vs background — this matters for UX.** Codex is a real agent and a
  non-trivial task (generating files, a refactor, writing tests, anything with
  `--write`) legitimately takes 1–3 minutes. A foreground run **blocks the
  terminal** for that whole time (though Antigravity's `run_command` automatically
  backgrounds long commands and wakes you when finished). For cross-turn tracking,
  add `--background`: the runner returns a **job ID immediately**; then poll
  `status <id>` and fetch `result <id>`.

  Note: the runner uses `codex exec` (non-interactive) with a `-s` sandbox, so
  Codex never pauses for an approval prompt and never waits on stdin — a
  foreground run that seems "stuck" is just Codex still working, not hung.

## Rules

- **Direct user Codex requests** ("review with Codex", "ask Codex X"): run one runner command per request and return Codex's output **verbatim** — do not silently rewrite or improve its answer.
- **Antigravity Orchestrator Mode**: follow `rules/AGENTS.md` to dispatch coding/debugging subtasks to Codex (`--prompt-file`, `--write`), run verification checks independently, and loop failed checks back via `--resume-last` (up to 3 rounds).
- Reviews are always read-only. Only pass `--write` on `task` when edits are intended.
- If the runner says Codex is missing or unauthenticated, stop and tell the user
  to run the setup step above.
