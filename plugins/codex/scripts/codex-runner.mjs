#!/usr/bin/env node
// codex-runner.mjs — the Codex-for-Antigravity companion runtime.
//
// Drives the `codex` CLI (`codex exec`) on behalf of the Antigravity agent for:
//   setup                check the codex CLI is installed + authenticated
//   review               read-only code review of local git changes
//   adversarial-review   steerable review that challenges the design
//   task                 delegate a coding/diagnosis task to Codex
//   status / result / cancel   manage background jobs
//
// Long runs can be detached with `--background`; the job then survives this
// process and is tracked on disk (see lib/jobs.mjs).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildCodexArgs, codexAuthStatus, codexVersion, runCodexSync, runCodexToLog } from "./lib/codex.mjs";
import { describeReviewTarget, isGitRepo } from "./lib/git.mjs";
import {
  createJob,
  elapsed,
  listJobs,
  newJobId,
  paths,
  pidAlive,
  readMeta,
  updateMeta
} from "./lib/jobs.mjs";
import {
  getEffectiveSummary,
  readCodexEnvCatalog,
  readConfig,
  resetConfig,
  writeConfig
} from "./lib/orchestrator-config.mjs";

const __filename = fileURLToPath(import.meta.url);
const CWD = process.cwd();

const ADVERSARIAL_PREAMBLE = [
  "Perform an ADVERSARIAL design review of the changes below.",
  "Do not just list implementation defects — challenge the approach itself.",
  "Interrogate: Is this the right design? What assumptions does it depend on, and which are unstated or fragile?",
  "Where could it fail under real-world conditions (auth, data loss, rollback, races, reliability, scale)?",
  "Would a simpler or safer alternative have been better? Name the tradeoff.",
  "Cite specific files/lines. End with a one-paragraph verdict on whether the direction is sound.",
  ""
].join("\n");

// ---------------------------------------------------------------------------
// arg parsing
// ---------------------------------------------------------------------------

/** Split a raw arg string into tokens, respecting simple quoting. */
function tokenize(raw) {
  if (!raw) return [];
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

/**
 * Pull known flags out of a token list, returning { flags, rest }.
 * `rest` keeps positional/free text (e.g. review focus, task prompt).
 * Everything after an exact `--` token is kept verbatim in `rest`.
 */
export function parseFlags(tokens, valueFlags = []) {
  const flags = {};
  const rest = [];
  let stopFlags = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!stopFlags && t === "--") {
      stopFlags = true;
      continue;
    }
    if (!stopFlags && t.startsWith("--")) {
      const name = t.slice(2);
      if (valueFlags.includes(name)) {
        flags[name] = tokens[++i] ?? "";
      } else {
        flags[name] = true;
      }
    } else {
      rest.push(t);
    }
  }
  return { flags, rest };
}

function resolveCwd(flags) {
  return flags?.cwd ? path.resolve(CWD, flags.cwd) : CWD;
}

// ---------------------------------------------------------------------------
// setup
// ---------------------------------------------------------------------------

function cmdSetup(tokens) {
  const { flags } = parseFlags(tokens);
  const version = codexVersion();
  const report = { tool: "codex", available: version.available, version: version.version };

  if (!version.available) {
    report.loggedIn = false;
    report.ready = false;
    report.detail = version.detail;
    report.fix = "Install Codex: `npm install -g @openai/codex` (Node 18.18+), then rerun setup.";
  } else {
    const auth = codexAuthStatus();
    report.loggedIn = auth.loggedIn;
    report.authDetail = auth.detail;
    report.ready = auth.loggedIn;
    if (!auth.loggedIn) {
      report.fix = "Authenticate Codex: run `codex login` in a terminal (ChatGPT sign-in or API key), then rerun setup.";
    }
  }

  if (flags.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return report.ready ? 0 : 1;
  }

  const lines = [];
  lines.push("## Codex for Antigravity — setup check\n");
  lines.push(`- Codex CLI: ${version.available ? `✅ installed (${version.version})` : "❌ not found"}`);
  if (version.available) {
    lines.push(`- Auth: ${report.loggedIn ? `✅ ${report.authDetail}` : "❌ not authenticated"}`);
  }
  lines.push(`- Ready: ${report.ready ? "✅ yes — Codex review and task delegation are good to go" : "⚠️ not yet"}`);
  if (report.fix) {
    lines.push(`\n**Next step:** ${report.fix}`);
  }
  process.stdout.write(lines.join("\n") + "\n");
  return report.ready ? 0 : 1;
}

// ---------------------------------------------------------------------------
// review / adversarial-review
// ---------------------------------------------------------------------------

function cmdReview(kind, tokens) {
  const { flags, rest } = parseFlags(tokens, ["base", "scope", "model", "effort", "cwd"]);
  const cwd = resolveCwd(flags);
  const focus = rest.join(" ").trim();
  const background = Boolean(flags.background);
  const scope = flags.scope || "auto";
  const base = flags.base || null;

  if (!isGitRepo(cwd)) {
    process.stdout.write("Not inside a git repository — nothing for Codex to review.\n");
    return 1;
  }

  const target = describeReviewTarget(cwd, { base, scope });
  if (target.empty) {
    process.stdout.write(`No changes to review (${target.scope}: ${target.summary}).\n`);
    return 0;
  }

  // adversarial-review folds its framing + any focus text into a custom prompt.
  let prompt = null;
  if (kind === "adversarial-review") {
    prompt = ADVERSARIAL_PREAMBLE + (focus ? `Extra focus from the user: ${focus}\n` : "");
  } else if (focus) {
    prompt = focus; // plain review normally has none, but pass through if given
  }

  const savedCfg = readConfig();
  const args = buildCodexArgs({
    kind: "review",
    cwd,
    prompt,
    model: flags.model || savedCfg.model || null,
    effort: flags.effort || savedCfg.effort || null,
    base: target.scope === "branch" ? target.base : null,
    uncommitted: target.scope !== "branch"
  });

  if (background) {
    return launchBackground({ kind, cwd, args, summary: `${kind} (${target.scope})` });
  }

  const label = kind === "adversarial-review" ? "adversarial review" : "review";
  process.stderr.write(`Running Codex ${label} on ${target.scope} changes (${target.summary})…\n`);
  const res = runCodexSync(args, { cwd, timeoutMs: 55 * 60 * 1000 });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.code !== 0 && res.stderr) {
    process.stdout.write(`\n[codex exited ${res.code}]\n${res.stderr}\n`);
  }
  return res.code;
}

// ---------------------------------------------------------------------------
// task (rescue / delegation)
// ---------------------------------------------------------------------------

function cmdTask(tokens) {
  const { flags, rest } = parseFlags(tokens, ["model", "effort", "sandbox", "prompt-file", "cwd"]);
  const cwd = resolveCwd(flags);

  let filePrompt = "";
  if (flags["prompt-file"]) {
    const promptFilePath = path.resolve(cwd, flags["prompt-file"]);
    if (!fs.existsSync(promptFilePath)) {
      process.stdout.write(`Prompt file not found: ${promptFilePath}\n`);
      return 1;
    }
    filePrompt = fs.readFileSync(promptFilePath, "utf8").trim();
  }

  const inlinePrompt = rest.join(" ").trim();
  const prompt = [filePrompt, inlinePrompt].filter(Boolean).join("\n\n").trim();
  if (!prompt) {
    process.stdout.write(
      "No task text provided. Usage: task [--cwd <dir>] [--background] [--write] [--resume-last] [--effort <level>] [--worktree] [--prompt-file <file>] [--] <what codex should do>\n"
    );
    return 1;
  }

  const savedCfg = readConfig();
  const background = Boolean(flags.background);
  const write = Boolean(flags.write);
  const sandbox = flags.sandbox || (write ? "workspace-write" : "read-only");
  const resumeLast = Boolean(flags["resume-last"]);
  const model = flags.model || savedCfg.model || null;
  const effort = flags.effort || savedCfg.effort || null;
  const worktree = Boolean(flags.worktree);
  const skipGitCheck = !isGitRepo(cwd);

  if (background) {
    return launchBackground({
      kind: "task",
      cwd,
      summary: shorten(prompt),
      stdinText: prompt,
      buildArgs: (p) =>
        buildCodexArgs({
          kind: "exec",
          cwd,
          model,
          effort,
          sandbox,
          worktree,
          resumeLast,
          skipGitCheck,
          outputFile: p.output,
          useStdin: true
        })
    });
  }

  const args = buildCodexArgs({
    kind: "exec",
    cwd,
    model,
    effort,
    sandbox,
    worktree,
    resumeLast,
    skipGitCheck,
    useStdin: true
  });

  process.stderr.write(`Delegating to Codex (${sandbox}${resumeLast ? ", resume" : ""})…\n`);
  const res = runCodexSync(args, { cwd, timeoutMs: 55 * 60 * 1000, stdinText: prompt });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.code !== 0 && res.stderr) {
    process.stdout.write(`\n[codex exited ${res.code}]\n${res.stderr}\n`);
  }
  return res.code;
}

// ---------------------------------------------------------------------------
// background job lifecycle
// ---------------------------------------------------------------------------

function launchBackground({ kind, cwd = CWD, args = null, buildArgs = null, stdinText = null, summary }) {
  const id = newJobId(kind);
  const p = paths(id);
  const finalArgs = typeof buildArgs === "function" ? buildArgs(p) : args;

  let stdinFile = null;
  if (typeof stdinText === "string") {
    fs.mkdirSync(p.dir, { recursive: true });
    fs.writeFileSync(p.prompt, stdinText, "utf8");
    stdinFile = p.prompt;
  }

  createJob({ id, kind, cwd, summary, args: finalArgs, stdinFile });

  const child = spawn(process.execPath, [__filename, "__run-job", id], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.unref();

  process.stdout.write(
    [
      `Started Codex ${kind} in the background.`,
      `Job ID: ${id}`,
      ``,
      `Check progress:  status ${id}`,
      `Get the result:  result ${id}`,
      `Cancel it:       cancel ${id}`
    ].join("\n") + "\n"
  );
  return 0;
}

async function runJob(id) {
  const meta = readMeta(id);
  if (!meta) process.exit(1);
  const p = paths(id);
  updateMeta(id, { status: "running", phase: "codex working", pid: process.pid });

  const code = await runCodexToLog(meta.args, {
    cwd: meta.cwd,
    logPath: p.log,
    stdinFile: meta.stdinFile || null
  });

  // Capture a result payload. Tasks use codex's -o output file; reviews use the log.
  let output = "";
  if (fs.existsSync(p.output) && fs.statSync(p.output).size > 0) {
    output = fs.readFileSync(p.output, "utf8");
  } else if (fs.existsSync(p.log)) {
    output = fs.readFileSync(p.log, "utf8");
    fs.writeFileSync(p.output, output);
  }

  updateMeta(id, {
    status: code === 0 ? "completed" : "failed",
    phase: code === 0 ? "done" : `codex exited ${code}`,
    exitCode: code,
    finishedAt: new Date().toISOString()
  });
  process.exit(0);
}

// ---------------------------------------------------------------------------
// status / result / cancel
// ---------------------------------------------------------------------------

function cmdStatus(tokens) {
  const { flags, rest } = parseFlags(tokens, ["timeout-ms", "cwd"]);
  const cwd = resolveCwd(flags);
  const id = rest[0];

  if (id) {
    const meta = readMeta(id);
    if (!meta) {
      process.stdout.write(`No Codex job found with ID \`${id}\`.\n`);
      return 1;
    }
    const lines = [
      `# Codex job ${id}`,
      ``,
      `- Kind: ${meta.kind}`,
      `- Status: ${meta.status}`,
      `- Phase: ${meta.phase}`,
      `- Elapsed: ${elapsed(meta)}`,
      `- Summary: ${meta.summary ?? "—"}`
    ];
    if (meta.status === "completed" || meta.status === "failed") {
      lines.push(``, `Result: \`result ${id}\``);
    }
    process.stdout.write(lines.join("\n") + "\n");
    return 0;
  }

  const jobs = listJobs({ cwd, all: Boolean(flags.all) });
  if (jobs.length === 0) {
    process.stdout.write("No Codex jobs recorded for this repository yet.\n");
    return 0;
  }
  const rows = jobs
    .slice(0, 20)
    .map((j) => `| ${j.id} | ${j.kind} | ${j.status} | ${j.phase} | ${elapsed(j)} | ${j.summary ?? ""} |`)
    .join("\n");
  process.stdout.write(
    `| Job ID | Kind | Status | Phase | Elapsed | Summary |\n|---|---|---|---|---|---|\n${rows}\n`
  );
  return 0;
}

function cmdResult(tokens) {
  const { flags, rest } = parseFlags(tokens, ["cwd"]);
  const cwd = resolveCwd(flags);
  let id = rest[0];
  if (!id) {
    const jobs = listJobs({ cwd }).filter((j) => j.status === "completed" || j.status === "failed");
    if (jobs.length === 0) {
      process.stdout.write("No finished Codex jobs to show. Try `status`.\n");
      return 1;
    }
    id = jobs[0].id;
  }
  const meta = readMeta(id);
  if (!meta) {
    process.stdout.write(`No Codex job found with ID \`${id}\`.\n`);
    return 1;
  }
  if (meta.status === "running" || meta.status === "starting") {
    process.stdout.write(`Job \`${id}\` is still ${meta.status}. Check \`status ${id}\`.\n`);
    return 0;
  }
  const p = paths(id);
  const body = fs.existsSync(p.output) ? fs.readFileSync(p.output, "utf8") : "(no output captured)";
  process.stdout.write(`# Codex ${meta.kind} result — ${id} (${meta.status})\n\n${body}\n`);
  return meta.status === "completed" ? 0 : 1;
}

function cmdCancel(tokens) {
  const { flags, rest } = parseFlags(tokens, ["cwd"]);
  const cwd = resolveCwd(flags);
  let id = rest[0];
  if (!id) {
    const active = listJobs({ cwd }).filter((j) => j.status === "running" || j.status === "starting");
    if (active.length === 0) {
      process.stdout.write("No active Codex jobs to cancel.\n");
      return 0;
    }
    id = active[0].id;
  }
  const meta = readMeta(id);
  if (!meta) {
    process.stdout.write(`No Codex job found with ID \`${id}\`.\n`);
    return 1;
  }
  if (meta.pid && pidAlive(meta.pid)) {
    try {
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/PID", String(meta.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true
        });
      } else {
        process.kill(meta.pid);
      }
    } catch {
      /* already gone */
    }
  }
  updateMeta(id, { status: "cancelled", phase: "cancelled by user", finishedAt: new Date().toISOString() });
  process.stdout.write(`Cancelled Codex job \`${id}\`.\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// config
// ---------------------------------------------------------------------------

function cmdConfig(tokens) {
  const first = tokens[0] && !tokens[0].startsWith("--") ? tokens[0] : "get";
  const subTokens = tokens[0] && !tokens[0].startsWith("--") ? tokens.slice(1) : tokens;
  const { flags } = parseFlags(subTokens, ["executor", "mode", "model", "effort", "language"]);
  const asJson = Boolean(flags.json);

  let cfg;
  try {
    if (first === "get") {
      cfg = readConfig();
    } else if (first === "reset") {
      cfg = resetConfig();
    } else if (first === "set") {
      const patch = {};
      if (flags.executor !== undefined) patch.executor = flags.executor;
      if (flags.mode !== undefined) patch.codexMode = flags.mode;
      if (flags.model !== undefined) patch.model = flags.model;
      if (flags.effort !== undefined) patch.effort = flags.effort;
      if (flags.language !== undefined) patch.language = flags.language;
      cfg = writeConfig(patch);
    } else {
      process.stdout.write(
        "Usage: codex-runner.mjs config [get|set|reset] [--executor codex|default] [--mode delegate|review-only|rescue] [--model <slug|default>] [--effort <level|default>] [--language auto|zh|en] [--json]\n"
      );
      return 1;
    }
  } catch (err) {
    process.stdout.write(`Config error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }

  const catalog = readCodexEnvCatalog();
  const effective = getEffectiveSummary(cfg, catalog);

  if (asJson) {
    process.stdout.write(JSON.stringify({ config: cfg, effective, defaults: { model: catalog.defaultModel, effort: catalog.defaultEffort } }, null, 2) + "\n");
    return 0;
  }

  process.stdout.write(
    [
      "## Codex Orchestrator Config",
      `- Executor: ${effective.executorLabel} (\`${cfg.executor}\`)`,
      `- Codex Mode: ${effective.modeLabel} (\`${cfg.codexMode}\`)`,
      `- Model: \`${effective.effectiveModel}\`${effective.inheritsDefaultModel ? " (inherited default)" : ""}`,
      `- Effort: \`${effective.effectiveEffort}\`${effective.inheritsDefaultEffort ? " (inherited default)" : ""}`,
      `- Language: \`${cfg.language}\``
    ].join("\n") + "\n"
  );
  return 0;
}

// ---------------------------------------------------------------------------
// helpers + dispatch
// ---------------------------------------------------------------------------

function shorten(text, limit = 72) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length <= limit ? s : `${s.slice(0, limit - 1)}…`;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const tokens = rest.length === 1 ? tokenize(rest[0]) : rest;

  switch (command) {
    case "setup":
      return cmdSetup(tokens);
    case "review":
      return cmdReview("review", tokens);
    case "adversarial-review":
      return cmdReview("adversarial-review", tokens);
    case "task":
      return cmdTask(tokens);
    case "status":
      return cmdStatus(tokens);
    case "result":
      return cmdResult(tokens);
    case "cancel":
      return cmdCancel(tokens);
    case "config":
      return cmdConfig(tokens);
    case "__run-job":
      return runJob(tokens[0]);
    default:
      process.stdout.write(
        "Usage: codex-runner.mjs <setup|review|adversarial-review|task|status|result|cancel|config> [args]\n"
      );
      return 1;
  }
}

const isDirectCli =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectCli) {
  main()
    .then((code) => {
      if (typeof code === "number") process.exitCode = code;
    })
    .catch((err) => {
      process.stderr.write(`codex-runner error: ${err?.stack || err}\n`);
      process.exitCode = 1;
    });
}
