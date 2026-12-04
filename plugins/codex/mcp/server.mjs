#!/usr/bin/env node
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
import {
  getEffectiveSummary,
  readCodexEnvCatalog,
  readConfig,
  resetConfig,
  writeConfig
} from "../scripts/lib/orchestrator-config.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
        name: "Codex 编排设置面板",
        description: "Antigravity 内嵌图形化配置面板，用于切换默认执行器/Codex及选择协作模式、模型与推理强度。",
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
        title: "Codex 编排设置",
        description:
          "打开 Antigravity 内嵌图形设置面板，切换默认执行器与 Codex 执行器，并配置 Codex 协作模式（delegate/review-only/rescue）、模型与推理强度。",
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
              { type: "aux_pane", title: "Codex 编排设置" },
              { type: "global", title: "Codex 编排设置" }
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
