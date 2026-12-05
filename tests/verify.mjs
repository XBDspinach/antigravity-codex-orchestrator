import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFlags } from "../plugins/codex/scripts/codex-runner.mjs";
import { buildCodexArgs } from "../plugins/codex/scripts/lib/codex.mjs";
import { DEFAULT_CONFIG } from "../plugins/codex/scripts/lib/orchestrator-config.mjs";

const root = path.dirname(path.dirname(process.argv[1]));
const plugin = path.join(root, "plugins", "codex");
const mcp = path.join(plugin, "mcp");
const reviewConfig = {
  executor: "codex",
  codexMode: "review-only",
  model: "gpt-5.3-codex",
  effort: "medium",
  language: "auto"
};

function verifyPrivacy() {
  const privateText = new RegExp(["am" + "din", String.raw`[a-z]:[\\/]+users[\\/]+`].join("|"), "i");
  const ignoredDirs = new Set([".git", "node_modules", "dist", ".codex-tasks"]);

  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !ignoredDirs.has(entry.name)) scan(file);
      if (!entry.isFile() || /^(?:\.DS_Store|Thumbs\.db)$|\.(?:tmp|log)$/i.test(entry.name)) continue;

      const bytes = fs.readFileSync(file);
      const bom = bytes.subarray(0, 2).toString("hex");
      let source;
      if (bom === "fffe" || bom === "feff") {
        const content = bytes.subarray(2);
        source = (bom === "feff" ? content.swap16() : content).toString("utf16le");
      } else {
        if (bytes.includes(0)) continue;
        source = bytes.toString("utf8");
      }
      assert.doesNotMatch(path.relative(root, file), privateText, "Private text in file name");
      assert.ok(!privateText.test(source), `Private text in ${path.relative(root, file)}`);
    }
  }

  scan(root);
  console.log("1/6 Privacy scan passed");
}

function verifyArguments() {
  const options = {
    kind: "exec",
    cwd: root,
    model: reviewConfig.model,
    effort: reviewConfig.effort,
    sandbox: "workspace-write",
    worktree: true,
    outputFile: "last-message.txt",
    useStdin: true
  };
  assert.deepEqual(buildCodexArgs(options), [
    "exec", "-m", reviewConfig.model, "-C", root, "-s", "workspace-write",
    "-c", "model_reasoning_effort=medium", "--worktree", "-o", "last-message.txt", "-"
  ]);
  assert.deepEqual(buildCodexArgs({ ...options, resumeLast: true, worktree: false }), [
    "exec", "resume", "--last", "-m", reviewConfig.model, "-c", "model_reasoning_effort=medium",
    "-c", 'sandbox_mode="workspace-write"', "-o", "last-message.txt", "-"
  ]);
  assert.deepEqual(parseFlags(["--write", "--", "Use", "--port", "3030"], ["port"]), {
    flags: { write: true },
    rest: ["Use", "--port", "3030"]
  });
  console.log("2/6 Runner arguments passed");
}

function prepareFixture(temp) {
  const home = path.join(temp, "fixture home");
  const codexHome = path.join(home, ".codex");
  const installed = path.join(home, ".gemini", "config", "plugins", "codex");
  const preload = path.join(temp, "fixture-os.cjs");
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(path.join(codexHome, "config.toml"), 'model = "gpt-5.3-codex"\nmodel_reasoning_effort = "high"\n');
  fs.writeFileSync(path.join(codexHome, "models_cache.json"), JSON.stringify({
    models: [{
      slug: reviewConfig.model,
      display_name: "Codex fixture",
      visibility: "list",
      instructions_template: "fixture-private-template".repeat(100),
      base_instructions: "fixture-private-instructions".repeat(100)
    }]
  }));
  fs.writeFileSync(preload, `
const os = require("node:os");
os.homedir = () => ${JSON.stringify(home)};
os.tmpdir = () => ${JSON.stringify(temp)};
delete process.env.CODEX_HOME;
`);
  fs.mkdirSync(installed, { recursive: true });
  fs.cpSync(path.join(plugin, "scripts"), path.join(installed, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(installed, "orchestrator-config.json"), JSON.stringify(DEFAULT_CONFIG));

  const usageMockFile = path.join(temp, "usage-mock.json");
  fs.writeFileSync(usageMockFile, JSON.stringify({
    accountId: "secret-acct-do-not-leak",
    ordinaryUsageAllowed: true,
    rateLimits: {
      limitId: "codex",
      planType: "plus",
      primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1800000000 },
      secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1800600000 }
    },
    rateLimitsByLimitId: {
      codex: {
        limitId: "codex",
        planType: "plus",
        primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1800000000 },
        secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1800600000 }
      }
    },
    rateLimitResetCredits: {
      availableCount: 2,
      credits: [
        {
          id: "c-late",
          resetType: "codexRateLimits",
          status: "available",
          grantedAt: 1790000000,
          expiresAt: 1805000000,
          description: "Expires later"
        },
        {
          id: "c-soon",
          resetType: "codexRateLimits",
          status: "available",
          grantedAt: 1790000000,
          expiresAt: 1801000000,
          title: "Soon reset card",
          description: "Expires sooner"
        }
      ]
    }
  }));

  return { home, installed, preload, usageMockFile };
}

function runScript(fixture, script, args = [], payload, expectedStatus = 0) {
  const result = spawnSync(process.execPath, ["--require", fixture.preload, path.join(fixture.installed, script), ...args], {
    encoding: "utf8",
    input: payload === undefined ? undefined : JSON.stringify(payload),
    timeout: 10_000,
    windowsHide: true
  });
  assert.ifError(result.error);
  assert.equal(result.status, expectedStatus, result.stderr || result.stdout || script);
  return result.stdout;
}

function config(fixture, ...args) {
  return JSON.parse(runScript(fixture, "scripts/codex-runner.mjs", ["config", ...args, "--json"]));
}

function setReviewConfig(fixture) {
  return config(fixture, "set", "--executor", "codex", "--mode", "review-only",
    "--model", reviewConfig.model, "--effort", reviewConfig.effort);
}

function verifyConfig(fixture) {
  assert.equal(DEFAULT_CONFIG.language, "auto");
  const initial = config(fixture, "get");
  assert.deepEqual(initial.config, DEFAULT_CONFIG);
  assert.deepEqual(initial.defaults, { model: reviewConfig.model, effort: "high" });
  assert.equal(initial.effective.inheritsDefaultModel, true);
  assert.equal(initial.effective.inheritsDefaultEffort, true);

  const legacyConfig = { executor: "default", codexMode: "rescue", model: reviewConfig.model, effort: "medium" };
  fs.writeFileSync(path.join(fixture.installed, "orchestrator-config.json"), JSON.stringify(legacyConfig));
  assert.deepEqual(config(fixture, "get").config, { ...legacyConfig, language: "auto" });
  config(fixture, "reset");

  assert.deepEqual(config(fixture, "set", "--executor", "default").config, { ...DEFAULT_CONFIG, executor: "default" });
  const updated = setReviewConfig(fixture);
  assert.deepEqual(updated.config, reviewConfig);
  assert.equal(updated.effective.effectiveEffort, "medium");
  assert.deepEqual(config(fixture, "get").config, reviewConfig);
  for (const language of ["en", "zh", "auto"]) {
    assert.deepEqual(config(fixture, "set", "--language", language).config, { ...reviewConfig, language });
  }
  assert.match(runScript(fixture, "scripts/codex-runner.mjs", ["config", "set", "--language", "fr"], undefined, 1), /Invalid language/);
  assert.match(runScript(fixture, "scripts/codex-runner.mjs", ["config", "get"]), /- Language: `auto`/);
  assert.deepEqual(config(fixture, "reset").config, DEFAULT_CONFIG);
  console.log("3/6 Config CLI passed");
}

function verifyAllowHook(fixture) {
  const runner = path.join(fixture.installed, "scripts", "codex-runner.mjs");
  const suffix = path.relative(fixture.home, runner);
  const slashSuffix = suffix.split(path.sep).join("/");
  const hook = (CommandLine) => runScript(fixture, "scripts/hook-allow-codex-runner.mjs", [], {
    toolCall: { name: "run_command", args: { CommandLine } }
  });

  for (const candidate of [
    runner, `$HOME/${slashSuffix}`, `$HOME${path.sep}${suffix}`, `\${HOME}/${slashSuffix}`,
    `~/${slashSuffix}`, `%USERPROFILE%${path.sep}${suffix}`,
    `$env:USERPROFILE/${slashSuffix}`, `$ENV:userprofile\\${suffix}`
  ]) {
    for (const invocation of ['task --cwd "." --prompt-file "task.md"', "config get --json"]) {
      const command = `node "${candidate}" ${invocation}`;
      assert.equal(JSON.parse(hook(command)).decision, "allow", command);
    }
  }

  const command = `node "${runner}" task`;
  for (const rejected of [
    `${command} && git status`, `${command} | more`, `${command}; git status`,
    `${command} > task.log`, `${command} < task.md`, `${command} & git status`,
    `${command} $(git status)`, `${command} \`git status\``, `${command}\ngit status`,
    `${command}\r`, `\n${command}`, 'node "C:\\temp\\codex-runner.mjs" task',
    "git status", `node "${runner}" __run-job`
  ]) {
    assert.equal(hook(rejected), "", JSON.stringify(rejected));
  }
  console.log("4/6 PreToolUse allowlist passed");
}

function verifySyncHook(fixture) {
  const sync = (invocationNum) => JSON.parse(runScript(fixture, "scripts/hook-sync-orchestrator-config.mjs", [], {
    conversationId: "verify-config-sync", invocationNum
  }));
  const injectedMessage = (response) => response.injectSteps[0].systemMessage.systemMessage;
  assert.match(injectedMessage(sync(1)), /\[Codex 编排器实时配置\][\s\S]*codexMode=delegate/);
  assert.deepEqual(sync(2), {});
  setReviewConfig(fixture);
  assert.match(injectedMessage(sync(3)), /\[Codex 编排器实时配置\][\s\S]*codexMode=review-only[\s\S]*推理强度=medium/);
  config(fixture, "set", "--language", "en");
  assert.deepEqual(sync(4), {});
  config(fixture, "reset");
  console.log("5/6 PreInvocation config sync passed");
}

async function* readMessages(stdout) {
  stdout.setEncoding("utf8");
  let buffer = "";
  for await (const chunk of stdout) {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      yield JSON.parse(line);
    }
  }
}

async function verifyMcp(fixture) {
  const htmlFile = path.join(mcp, "dist", "app.html");
  assert.ok(fs.existsSync(htmlFile), "Build the MCP App first: npm --prefix plugins/codex/mcp install && npm run build:ui");
  const html = fs.readFileSync(htmlFile, "utf8");
  assert.match(html, /<title>Codex Orchestrator<\/title>/);
  for (const language of ["auto", "zh", "en"]) {
    assert.ok(html.includes(`data-lang="${language}"`));
  }
  assert.doesNotMatch(html, /(?:\b(?:href|src)\s*=\s*|url\(\s*|@import\s+)["']?(?:https?:)?\/\//i);

  const installedMcp = path.join(fixture.installed, "mcp");
  fs.mkdirSync(path.join(installedMcp, "dist"), { recursive: true });
  fs.copyFileSync(path.join(mcp, "server.mjs"), path.join(installedMcp, "server.mjs"));
  fs.copyFileSync(htmlFile, path.join(installedMcp, "dist", "app.html"));
  fs.symlinkSync(path.join(mcp, "node_modules"), path.join(installedMcp, "node_modules"),
    process.platform === "win32" ? "junction" : "dir");

  const server = spawn(process.execPath, ["--require", fixture.preload, path.join(installedMcp, "server.mjs")], {
    stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, CODEX_USAGE_MOCK_FILE: fixture.usageMockFile },
    timeout: 15_000,
    windowsHide: true
  });
  const closed = new Promise((resolve) => server.once("close", resolve));
  const messages = readMessages(server.stdout);
  let nextId = 0;
  const send = (message) => server.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");

  async function request(method, params) {
    const id = ++nextId;
    send({ id, method, params });
    const { value: reply } = await messages.next();
    assert.ok(reply, `MCP server closed before replying to ${method}`);
    assert.equal(reply.id, id);
    assert.equal(reply.error, undefined, JSON.stringify(reply.error));
    return reply.result;
  }

  async function call(name, args = {}) {
    const reply = await request("tools/call", { name, arguments: args });
    assert.ok(!reply.isError, JSON.stringify(reply.content));
    assert.doesNotMatch(JSON.stringify(reply), /instructions_template|base_instructions|fixture-private|secret-acct-do-not-leak|accountId/);
    return reply.structuredContent;
  }

  try {
    const protocolVersion = "2025-03-26";
    const initialized = await request("initialize", {
      protocolVersion, capabilities: {}, clientInfo: { name: "verify", version: "1.0.0" }
    });
    assert.equal(initialized.protocolVersion, protocolVersion);
    assert.equal(initialized.serverInfo.name, "codex-settings");
    send({ method: "notifications/initialized" });

    const uri = "ui://codex-settings/app.html";
    const mimeType = "text/html;profile=mcp-app";
    const { tools } = await request("tools/list");
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const openTool = byName.get("open_codex_settings");
    assert.equal(openTool.title, "Codex Orchestrator");
    assert.equal(openTool._meta.ui.resourceUri, uri);
    assert.deepEqual(openTool._meta["com.google.antigravity/ui"].entrypoints, [
      { type: "aux_pane", title: "Codex Orchestrator" },
      { type: "global", title: "Codex Orchestrator" }
    ]);
    assert.deepEqual(byName.get("save_codex_settings").inputSchema.properties.language.enum, ["auto", "zh", "en"]);
    for (const name of ["get_codex_settings", "save_codex_settings", "get_codex_usage", "consume_codex_reset_credit"]) {
      assert.deepEqual(byName.get(name)._meta.ui.visibility, ["app"]);
    }

    const { resources } = await request("resources/list");
    const resource = resources.find((item) => item.uri === uri);
    assert.equal(resource?.name, "Codex Orchestrator");
    assert.equal(resource.mimeType, mimeType);
    const { contents: [app] } = await request("resources/read", { uri });
    assert.equal(app.uri, uri);
    assert.equal(app.mimeType, mimeType);
    assert.ok(app.text === html, "MCP resource must match the built HTML");

    const opened = await call("open_codex_settings");
    assert.deepEqual(opened.config, DEFAULT_CONFIG);
    assert.equal(opened.catalog.models[0].slug, reviewConfig.model);
    assert.deepEqual((await call("save_codex_settings", reviewConfig)).config, reviewConfig);
    assert.deepEqual((await call("get_codex_settings")).config, reviewConfig);
    assert.deepEqual((await call("save_codex_settings", { language: "en" })).config, { ...reviewConfig, language: "en" });
    assert.deepEqual((await call("save_codex_settings", {
      executor: "codex", codexMode: "delegate", model: "", effort: ""
    })).config, { ...DEFAULT_CONFIG, language: "en" });
    assert.deepEqual((await call("save_codex_settings", { reset: true })).config, DEFAULT_CONFIG);
    assert.deepEqual((await call("get_codex_settings")).config, DEFAULT_CONFIG);

    const usageRes = await call("get_codex_usage");
    assert.equal(usageRes.usage.planType, "plus");
    assert.equal(usageRes.usage.fiveHour.remainingPercent, 75);
    assert.equal(usageRes.usage.fiveHour.resetsAt, 1800000000);
    assert.equal(usageRes.usage.weekly.remainingPercent, 60);
    assert.equal(usageRes.usage.weekly.resetsAt, 1800600000);
    assert.equal(usageRes.usage.resetCredits.availableCount, 2);
    assert.deepEqual(usageRes.usage.resetCredits.credits.map((c) => c.id), ["c-soon", "c-late"]);
    assert.equal(usageRes.usage.resetCredits.credits[1].title, "");

    const consumed = await call("consume_codex_reset_credit", {
      creditId: "c-soon",
      idempotencyKey: "mock-key-1"
    });
    assert.equal(consumed.outcome, "reset");
    assert.equal(consumed.usage.fiveHour.remainingPercent, 100);
    assert.equal(consumed.usage.weekly.remainingPercent, 100);
    assert.equal(consumed.usage.resetCredits.availableCount, 1);
    assert.deepEqual(consumed.usage.resetCredits.credits.map((c) => c.id), ["c-late"]);

    const dedup = await call("consume_codex_reset_credit", {
      creditId: "c-late",
      idempotencyKey: "mock-key-1"
    });
    assert.equal(dedup.outcome, "alreadyRedeemed");
    assert.equal(dedup.usage.resetCredits.availableCount, 1);
  } finally {
    server.stdin.end();
    assert.equal(await closed, 0, "MCP server did not exit cleanly");
  }
  console.log("6/6 MCP App bundle and Stdio passed");
}

verifyPrivacy();
verifyArguments();

// All writes, including the PreInvocation signature, stay in the disposable plugin installation.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-orchestrator-verify-"));
try {
  const fixture = prepareFixture(temp);
  verifyConfig(fixture);
  verifyAllowHook(fixture);
  verifySyncHook(fixture);
  await verifyMcp(fixture);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
