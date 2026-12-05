#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema
} from "@modelcontextprotocol/sdk/types.js";
import { consumeCodexResetCredit, readCodexUsage } from "../scripts/lib/codex-usage.mjs";
import {
  getEffectiveSummary,
  readCodexEnvCatalog,
  readConfig,
  resetConfig,
  VALID_LANGUAGES,
  writeConfig
} from "../scripts/lib/orchestrator-config.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_NAME = "Codex Orchestrator";
const APP_URI = "ui://codex-settings/app.html";
const APP_MIME = "text/html;profile=mcp-app";
const DIST_HTML_PATH = path.join(__dirname, "dist", "app.html");

function buildPayload(config) {
  const catalog = readCodexEnvCatalog();
  const effective = getEffectiveSummary(config, catalog);
  return {
    config,
    catalog,
    effective,
    updatedAt: new Date().toISOString()
  };
}

function readAppHtml() {
  if (!fs.existsSync(DIST_HTML_PATH)) {
    throw new Error(`UI bundle missing at ${DIST_HTML_PATH}. Run 'npm run build:ui' in mcp/ first.`);
  }
  return fs.readFileSync(DIST_HTML_PATH, "utf8");
}

const server = new Server(
  {
    name: "codex-settings",
    version: "0.1.0"
  },
  {
    capabilities: {
      tools: {},
      resources: {}
    }
  }
);

server.setRequestHandler(ListResourcesRequestSchema, async () => {
  return {
    resources: [
      {
        uri: APP_URI,
        name: APP_NAME,
        description: "Embedded Antigravity panel for choosing an executor, Codex collaboration mode, model, reasoning effort, and display language, and checking Codex quotas.",
        mimeType: APP_MIME,
        _meta: {
          ui: {
            prefersBorder: false
          }
        }
      }
    ]
  };
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (request.params.uri !== APP_URI) {
    throw new Error(`Unknown resource URI: ${request.params.uri}`);
  }
  const html = readAppHtml();
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: html,
        _meta: {
          ui: {
            prefersBorder: false
          }
        }
      }
    ]
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "open_codex_settings",
        title: APP_NAME,
        description:
          "Open Codex Orchestrator in Antigravity to configure the executor, Codex settings, and display language, or check Codex quotas.",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false
        },
        _meta: {
          ui: {
            resourceUri: APP_URI
          },
          "com.google.antigravity/ui": {
            entrypoints: [
              { type: "aux_pane", title: APP_NAME },
              { type: "global", title: APP_NAME }
            ]
          }
        }
      },
      {
        name: "get_codex_settings",
        title: "获取 Codex 编排配置",
        description: "读取当前持久化编排器配置与 Codex 本地模型目录。",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false
        },
        _meta: {
          ui: {
            visibility: ["app"]
          }
        }
      },
      {
        name: "save_codex_settings",
        title: "保存 Codex 编排配置",
        description: "实时更新并持久化编排执行器、Codex 协作模式、模型及推理强度配置。",
        inputSchema: {
          type: "object",
          properties: {
            executor: {
              type: "string",
              enum: ["codex", "default"],
              description: "执行器：codex 或 default（Antigravity 原生默认）"
            },
            codexMode: {
              type: "string",
              enum: ["delegate", "review-only", "rescue"],
              description: "Codex 协作模式"
            },
            model: {
              type: "string",
              description: "Codex 模型 slug，空字符串表示继承 config.toml 默认"
            },
            effort: {
              type: "string",
              enum: ["", "low", "medium", "high", "xhigh", "ultra", "max"],
              description: "推理强度，空字符串表示继承 config.toml 默认"
            },
            language: {
              type: "string",
              enum: VALID_LANGUAGES,
              description: "UI display language: auto (follow host locale), zh, or en"
            },
            reset: {
              type: "boolean",
              description: "为 true 时恢复默认配置"
            }
          },
          additionalProperties: false
        },
        _meta: {
          ui: {
            visibility: ["app"]
          }
        }
      },
      {
        name: "get_codex_usage",
        title: "读取 Codex 额度与重置卡",
        description: "只读获取 Codex 当前 5 小时限额、周限额、刷新时间与可用重置卡列表。",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false
        },
        _meta: {
          ui: {
            visibility: ["app"]
          }
        }
      },
      {
        name: "consume_codex_reset_credit",
        title: "使用 Codex 重置卡",
        description: "消耗一张可用重置卡立即刷新额度窗口（支持指定 creditId 与幂等 idempotencyKey）。",
        inputSchema: {
          type: "object",
          properties: {
            creditId: {
              type: ["string", "null"],
              description: "指定要使用的重置卡 ID；省略或为 null 时自动选择下一张可用重置卡"
            },
            idempotencyKey: {
              type: "string",
              description: "单次重置请求的幂等键（推荐 UUID）"
            }
          },
          additionalProperties: false
        },
        _meta: {
          ui: {
            visibility: ["app"]
          }
        }
      }
    ]
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const args = request.params.arguments && typeof request.params.arguments === "object" ? request.params.arguments : {};

  try {
    if (name === "open_codex_settings" || name === "get_codex_settings") {
      const cfg = readConfig();
      const payload = buildPayload(cfg);
      return {
        content: [
          {
            type: "text",
            text: `当前编排设置：${payload.effective.summaryText}`
          }
        ],
        structuredContent: payload
      };
    }

    if (name === "save_codex_settings") {
      let nextCfg;
      if (args.reset === true) {
        nextCfg = resetConfig();
      } else {
        const patch = {};
        if (args.executor !== undefined) patch.executor = args.executor;
        if (args.codexMode !== undefined) patch.codexMode = args.codexMode;
        if (args.model !== undefined) patch.model = args.model;
        if (args.effort !== undefined) patch.effort = args.effort;
        if (args.language !== undefined) patch.language = args.language;
        nextCfg = writeConfig(patch);
      }
      const payload = buildPayload(nextCfg);
      return {
        content: [
          {
            type: "text",
            text: `已保存编排设置：${payload.effective.summaryText}`
          }
        ],
        structuredContent: payload
      };
    }

    if (name === "get_codex_usage") {
      const usage = await readCodexUsage();
      const fetchedAt = new Date().toISOString();
      const fiveLeft = usage.fiveHour ? `${usage.fiveHour.remainingPercent}%` : "未知";
      const weekLeft = usage.weekly ? `${usage.weekly.remainingPercent}%` : "未知";
      return {
        content: [
          {
            type: "text",
            text: `Codex 额度：5小时剩余 ${fiveLeft}，周限额剩余 ${weekLeft}，可用重置卡 ${usage.resetCredits.availableCount} 张`
          }
        ],
        structuredContent: {
          usage,
          fetchedAt
        }
      };
    }

    if (name === "consume_codex_reset_credit") {
      const idempotencyKey =
        typeof args.idempotencyKey === "string" && args.idempotencyKey.trim()
          ? args.idempotencyKey.trim()
          : crypto.randomUUID();
      const creditId = typeof args.creditId === "string" && args.creditId.trim() ? args.creditId.trim() : null;
      const res = await consumeCodexResetCredit({ creditId, idempotencyKey });
      const outcome = String(res?.outcome || "unknown");
      let usage = null;
      try {
        usage = await readCodexUsage();
      } catch {
        usage = null;
      }
      const outcomeMessages = {
        reset: "重置卡已使用，已重置符合条件的额度窗口",
        nothingToReset: "当前无需重置（暂无可重置的使用量，未扣减重置卡）",
        noCredit: "当前没有可用的重置卡",
        alreadyRedeemed: "该重置请求已处理过（幂等保护，未重复扣卡）"
      };
      return {
        content: [
          {
            type: "text",
            text: outcomeMessages[outcome] || `重置卡操作完成（${outcome}）`
          }
        ],
        structuredContent: {
          outcome,
          idempotencyKey,
          usage,
          fetchedAt: new Date().toISOString()
        }
      };
    }

    return {
      isError: true,
      content: [{ type: "text", text: `Unknown tool: ${name}` }]
    };
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: err instanceof Error ? err.message : String(err)
        }
      ]
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
