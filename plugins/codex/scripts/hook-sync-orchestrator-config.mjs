#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  configSignature,
  getEffectiveSummary,
  readCodexEnvCatalog,
  readConfig
} from "./lib/orchestrator-config.mjs";

const SYNC_CACHE_DIR = path.join(os.tmpdir(), "agy-codex-orch-sync");

function safeOutEmpty() {
  process.stdout.write("{}\n");
}

function main() {
  try {
    const rawStdin = fs.readFileSync(0, "utf8");
    const payload = rawStdin && rawStdin.trim() ? JSON.parse(rawStdin) : {};
    const rawCid = typeof payload?.conversationId === "string" ? payload.conversationId : "";
    const safeCid = rawCid.replace(/[^a-zA-Z0-9_-]/g, "");
    const invocationNum = Number(payload?.invocationNum ?? 0);

    const cfg = readConfig();
    const sig = configSignature(cfg);

    if (safeCid) {
      const sigFile = path.join(SYNC_CACHE_DIR, `${safeCid}.sig`);
      if (fs.existsSync(sigFile)) {
        const prevSig = fs.readFileSync(sigFile, "utf8").trim();
        if (prevSig === sig) {
          safeOutEmpty();
          return;
        }
      }
      fs.mkdirSync(SYNC_CACHE_DIR, { recursive: true });
      fs.writeFileSync(sigFile, sig, "utf8");
    } else if (invocationNum > 1) {
      safeOutEmpty();
      return;
    }

    const catalog = readCodexEnvCatalog();
    const eff = getEffectiveSummary(cfg, catalog);

    const lines = [
      `[Codex 编排器实时配置] executor=${cfg.executor}（${eff.executorLabel}）`
    ];
    if (cfg.executor === "default") {
      lines.push(
        "指令：当前已切换为 Antigravity 默认执行器，请直接规划与编码，不自动派单给 Codex（仅在用户明确点名 Codex 时按 codex Skill 调用）。"
      );
    } else {
      lines.push(
        `模式：codexMode=${cfg.codexMode}（${eff.modeLabel}）｜模型=${eff.effectiveModel}${eff.inheritsDefaultModel ? "（继承默认）" : ""}｜推理强度=${eff.effectiveEffort}${eff.inheritsDefaultEffort ? "（继承默认）" : ""}`
      );
      lines.push(
        "指令：请严格按 plugins/codex/rules/AGENTS.md 中上述最新模式执行本轮及后续子任务。"
      );
    }

    process.stdout.write(
      JSON.stringify({
        injectSteps: [
          {
            systemMessage: {
              systemMessage: lines.join("\n")
            }
          }
        ]
      }) + "\n"
    );
  } catch {
    safeOutEmpty();
  }
}

main();
