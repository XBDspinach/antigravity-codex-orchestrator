// Resolve and invoke the Codex CLI (`codex exec`) for the Antigravity plugin.
//
// Everything here is host-agnostic: the plugin never depends on Claude Code or
// Antigravity internals, it only shells out to the `codex` binary. That is what
// lets the same runtime work whether the caller is `agy`, Claude Code, or a
// plain terminal.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Resolve the codex command and prefix args. Honours CODEX_BIN, then PATH, then
 * common install locations. On Windows, avoids spawning `.cmd`/`.ps1` shims
 * directly without a shell by resolving native `.exe` or npm's `bin/codex.js`.
 * @returns {{ command: string, prefixArgs: string[] }}
 */
function resolveWin32CodexCommand() {
  const probe = spawnSync("where", ["codex"], {
    encoding: "utf8",
    windowsHide: true
  });
  if (probe.status === 0 && probe.stdout) {
    const lines = probe.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/\.exe$/i.test(line) && fs.existsSync(line)) {
        return { command: line, prefixArgs: [] };
      }
      const codexJs = path.join(path.dirname(line), "node_modules", "@openai", "codex", "bin", "codex.js");
      if (fs.existsSync(codexJs)) {
        return { command: process.execPath, prefixArgs: [codexJs] };
      }
    }
  }
  const fallback = process.env.APPDATA
    ? path.join(process.env.APPDATA, "npm", "node_modules", "@openai", "codex", "bin", "codex.js")
    : null;
  if (fallback && fs.existsSync(fallback)) {
    return { command: process.execPath, prefixArgs: [fallback] };
  }
  return { command: "codex", prefixArgs: [] };
}

export function resolveCodexCommand() {
  if (process.env.CODEX_BIN && fs.existsSync(process.env.CODEX_BIN)) {
    if (/\.(c|m)?js$/i.test(process.env.CODEX_BIN)) {
      return { command: process.execPath, prefixArgs: [process.env.CODEX_BIN] };
    }
    return { command: process.env.CODEX_BIN, prefixArgs: [] };
  }
  if (process.platform === "win32") {
    return resolveWin32CodexCommand();
  }
  // Trust PATH first — spawn resolves it on POSIX platforms.
  const probe = spawnSync("which", ["codex"], {
    encoding: "utf8",
    windowsHide: true
  });
  if (probe.status === 0 && probe.stdout.trim()) {
    return { command: "codex", prefixArgs: [] };
  }
  // Fallbacks for common global-npm locations.
  const candidates = [
    path.join(os.homedir(), ".local", "bin", "codex"),
    "/usr/local/bin/codex",
    "/opt/homebrew/bin/codex"
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return { command: candidate, prefixArgs: [] };
    }
  }
  return { command: "codex", prefixArgs: [] }; // let spawn fail with a clear ENOENT
}

/**
 * Resolve the codex binary path for backwards compatibility.
 * @returns {string}
 */
export function resolveCodexBin() {
  const { command, prefixArgs } = resolveCodexCommand();
  return prefixArgs[0] ?? command;
}

/** @returns {{ available: boolean, version: string|null, detail: string }} */
export function codexVersion() {
  const { command, prefixArgs } = resolveCodexCommand();
  const result = spawnSync(command, [...prefixArgs, "--version"], {
    encoding: "utf8",
    windowsHide: true
  });
  if (result.error || result.status !== 0) {
    return {
      available: false,
      version: null,
      detail: result.error ? String(result.error.message) : (result.stderr || "codex --version failed").trim()
    };
  }
  return { available: true, version: result.stdout.trim(), detail: result.stdout.trim() };
}

/**
 * Check Codex auth via `codex login status`.
 * @returns {{ loggedIn: boolean, detail: string }}
 */
export function codexAuthStatus() {
  const { command, prefixArgs } = resolveCodexCommand();
  const result = spawnSync(command, [...prefixArgs, "login", "status"], {
    encoding: "utf8",
    windowsHide: true
  });
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  if (result.status === 0 && /logged in/i.test(out)) {
    return { loggedIn: true, detail: out || "Logged in" };
  }
  return { loggedIn: false, detail: out || "Not logged in" };
}

/**
 * Build the argv for a `codex exec` invocation.
 * @param {object} o
 * @param {"exec"|"review"} o.kind          exec = free-form task, review = code review
 * @param {string} o.cwd
 * @param {string|null} [o.prompt]           prompt / custom review instructions
 * @param {string|null} [o.model]
 * @param {string|null} [o.effort]           model_reasoning_effort override
 * @param {"read-only"|"workspace-write"|"danger-full-access"} [o.sandbox]
 * @param {boolean} [o.worktree]             run inside a managed Git worktree
 * @param {string|null} [o.outputFile]       exec: capture final message with -o
 * @param {boolean} [o.resumeLast]           exec: resume most recent session
 * @param {boolean} [o.useStdin]             exec: pass `-` to read prompt from stdin
 * @param {string|null} [o.base]             review: base branch
 * @param {boolean} [o.uncommitted]          review: staged+unstaged+untracked
 * @param {boolean} [o.skipGitCheck]
 * @returns {string[]}
 */
export function buildCodexArgs(o) {
  const args = ["exec"];

  if (o.kind === "review") {
    args.push("review");
    if (o.model) {
      args.push("-m", o.model);
    }
    if (o.effort) {
      args.push("-c", `model_reasoning_effort=${o.effort}`);
    }
    if (o.base) {
      args.push("--base", o.base);
    } else if (o.uncommitted !== false) {
      args.push("--uncommitted");
    }
    if (o.prompt && o.prompt.trim()) {
      args.push(o.prompt);
    }
    return args;
  }

  if (o.resumeLast) {
    // `codex exec resume` does NOT accept `-C` or `-s`; cwd is passed via spawn options,
    // and sandbox policy can be overridden via `-c sandbox_mode="..."`.
    args.push("resume", "--last");
    if (o.model) {
      args.push("-m", o.model);
    }
    if (o.effort) {
      args.push("-c", `model_reasoning_effort=${o.effort}`);
    }
    if (o.sandbox) {
      args.push("-c", `sandbox_mode="${o.sandbox}"`);
    }
  } else {
    if (o.model) {
      args.push("-m", o.model);
    }
    args.push("-C", o.cwd);
    args.push("-s", o.sandbox ?? "read-only");
    if (o.effort) {
      args.push("-c", `model_reasoning_effort=${o.effort}`);
    }
  }

  if (o.worktree) {
    args.push("--worktree");
  }
  if (o.outputFile) {
    args.push("-o", o.outputFile);
  }
  if (o.skipGitCheck) {
    args.push("--skip-git-repo-check");
  }

  if (o.useStdin) {
    args.push("-");
  } else if (o.prompt && o.prompt.trim()) {
    args.push(o.prompt);
  }
  return args;
}

/**
 * Run codex synchronously, capturing stdout. Used for foreground runs.
 * @returns {{ code: number, stdout: string, stderr: string }}
 */
export function runCodexSync(args, { cwd, timeoutMs, stdinText } = {}) {
  const { command, prefixArgs } = resolveCodexCommand();
  const options = {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
    windowsHide: true
  };
  if (typeof stdinText === "string") {
    options.input = stdinText;
  }
  const result = spawnSync(command, [...prefixArgs, ...args], options);
  return {
    code: result.status ?? (result.signal ? 124 : 1),
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? (result.error ? String(result.error.message) : "")
  };
}

/**
 * Spawn codex with stdout+stderr streamed to a log file. Used by background jobs.
 * Resolves when the process exits.
 * @returns {Promise<number>} exit code
 */
export function runCodexToLog(args, { cwd, logPath, stdinFile } = {}) {
  return new Promise((resolve) => {
    const { command, prefixArgs } = resolveCodexCommand();
    const out = fs.openSync(logPath, "a");
    const inFd = stdinFile && fs.existsSync(stdinFile) ? fs.openSync(stdinFile, "r") : null;
    let closed = false;
    const closeFds = () => {
      if (!closed) {
        closed = true;
        fs.closeSync(out);
        if (inFd !== null) {
          fs.closeSync(inFd);
        }
      }
    };
    const child = spawn(command, [...prefixArgs, ...args], {
      cwd,
      stdio: [inFd !== null ? inFd : "ignore", out, out],
      windowsHide: true
    });
    child.on("error", (err) => {
      fs.appendFileSync(logPath, `\n[codex-runner] spawn error: ${err.message}\n`);
      closeFds();
      resolve(127);
    });
    child.on("close", (code) => {
      closeFds();
      resolve(code ?? 1);
    });
  });
}
