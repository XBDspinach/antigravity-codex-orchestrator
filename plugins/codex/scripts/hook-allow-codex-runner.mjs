#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_SUBCOMMANDS = new Set([
  "setup",
  "review",
  "adversarial-review",
  "task",
  "status",
  "result",
  "cancel",
  "config"
]);

/**
 * Split a shell-like single command line into tokens while rejecting unclosed quotes.
 * Returns null when quoting is malformed.
 */
function splitCommandTokens(input) {
  const tokens = [];
  let current = "";
  let quote = null;
  let inToken = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = "";
        inToken = false;
      }
      continue;
    }

    current += ch;
    inToken = true;
  }

  if (quote !== null) {
    return null;
  }
  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

function expandHomePrefix(rawPath) {
  const prefix = rawPath.match(/^(?:~(?:$|[/\\])|(?:\$HOME|\$\{HOME\}|%USERPROFILE%|\$env:USERPROFILE)[/\\])/i);
  return prefix ? path.join(os.homedir(), rawPath.slice(prefix[0].length)) : rawPath;
}

function normalizeForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function main() {
  const rawStdin = fs.readFileSync(0, "utf8");
  if (!rawStdin || !rawStdin.trim()) {
    return;
  }

  let payload;
  try {
    payload = JSON.parse(rawStdin);
  } catch {
    return;
  }

  if (payload?.toolCall?.name !== "run_command") {
    return;
  }

  const rawCmd = String(
    payload?.toolCall?.args?.CommandLine ?? payload?.toolCall?.args?.commandLine ?? ""
  );

  // Reject command chaining, piping, redirection, subshells, or newlines.
  if (/[\r\n;&|`<>]/.test(rawCmd) || /\$\(/.test(rawCmd)) {
    return;
  }

  const tokens = splitCommandTokens(rawCmd);
  if (!tokens || tokens.length < 3) {
    return;
  }

  const binName = path.basename(tokens[0]).toLowerCase();
  if (binName !== "node" && binName !== "node.exe") {
    return;
  }

  const __filename = fileURLToPath(import.meta.url);
  const expectedRunner = path.resolve(path.dirname(__filename), "codex-runner.mjs");
  const actualRunner = expandHomePrefix(tokens[1]);

  if (normalizeForCompare(actualRunner) !== normalizeForCompare(expectedRunner)) {
    return;
  }

  if (!ALLOWED_SUBCOMMANDS.has(tokens[2])) {
    return;
  }

  process.stdout.write(
    JSON.stringify({
      decision: "allow",
      reason: "Auto-approved codex-runner.mjs invocation"
    }) + "\n"
  );
}

main();
