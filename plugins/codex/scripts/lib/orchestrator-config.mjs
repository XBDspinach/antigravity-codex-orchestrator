import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PLUGIN_ROOT = path.resolve(__dirname, "..", "..");
export const CONFIG_PATH = path.join(PLUGIN_ROOT, "orchestrator-config.json");

export const VALID_EXECUTORS = ["codex", "default"];
export const VALID_MODES = ["delegate", "review-only", "rescue"];
export const VALID_EFFORTS = ["", "low", "medium", "high", "xhigh", "ultra", "max"];
export const VALID_LANGUAGES = ["auto", "zh", "en"];

export const DEFAULT_CONFIG = Object.freeze({
  executor: "codex",
  codexMode: "delegate",
  model: "",
  effort: "",
  language: "auto"
});

const MODE_LABELS = {
  delegate: "全自动编码 (delegate)",
  "review-only": "仅审查把关 (review-only)",
  rescue: "遇阻救援 (rescue)"
};

const EXECUTOR_LABELS = {
  codex: "Codex 执行器",
  default: "Antigravity 默认执行器"
};

/**
 * Normalize and validate an orchestrator configuration object.
 * @param {unknown} raw
 * @param {{ strict?: boolean }} [options]
 * @returns {{ executor: string, codexMode: string, model: string, effort: string, language: string }}
 */
export function sanitizeConfig(raw, { strict = false } = {}) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};

  let executor = DEFAULT_CONFIG.executor;
  if (input.executor !== undefined && input.executor !== null) {
    const val = typeof input.executor === "string" ? input.executor.trim().toLowerCase() : "";
    if (VALID_EXECUTORS.includes(val)) {
      executor = val;
    } else if (strict) {
      throw new Error(`Invalid executor: "${String(input.executor)}". Allowed: ${VALID_EXECUTORS.join(", ")}`);
    }
  }

  let codexMode = DEFAULT_CONFIG.codexMode;
  if (input.codexMode !== undefined && input.codexMode !== null) {
    const val = typeof input.codexMode === "string" ? input.codexMode.trim().toLowerCase() : "";
    if (VALID_MODES.includes(val)) {
      codexMode = val;
    } else if (strict) {
      throw new Error(`Invalid codexMode: "${String(input.codexMode)}". Allowed: ${VALID_MODES.join(", ")}`);
    }
  }

  let model = DEFAULT_CONFIG.model;
  if (input.model !== undefined && input.model !== null) {
    if (typeof input.model !== "string") {
      if (strict) throw new Error("Invalid model: expected string");
    } else {
      const trimmed = input.model.trim();
      model = trimmed.toLowerCase() === "default" ? "" : trimmed;
    }
  }

  let effort = DEFAULT_CONFIG.effort;
  if (input.effort !== undefined && input.effort !== null) {
    if (typeof input.effort !== "string") {
      if (strict) throw new Error("Invalid effort: expected string");
    } else {
      const normalized = input.effort.trim().toLowerCase();
      const mapped = normalized === "default" ? "" : normalized;
      if (VALID_EFFORTS.includes(mapped)) {
        effort = mapped;
      } else if (strict) {
        throw new Error(
          `Invalid effort: "${String(input.effort)}". Allowed: ${VALID_EFFORTS.filter(Boolean).join(", ")}, default`
        );
      }
    }
  }

  let language = DEFAULT_CONFIG.language;
  if (input.language !== undefined && input.language !== null) {
    if (typeof input.language !== "string") {
      if (strict) throw new Error("Invalid language: expected string");
    } else {
      const normalized = input.language.trim().toLowerCase();
      if (VALID_LANGUAGES.includes(normalized)) {
        language = normalized;
      } else if (strict) {
        throw new Error(`Invalid language: "${input.language}". Allowed: ${VALID_LANGUAGES.join(", ")}`);
      }
    }
  }

  return { executor, codexMode, model, effort, language };
}

/**
 * Read persisted orchestrator config from disk, falling back cleanly to defaults.
 * @returns {{ executor: string, codexMode: string, model: string, effort: string, language: string }}
 */
export function readConfig() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      return { ...DEFAULT_CONFIG };
    }
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    return sanitizeConfig(raw, { strict: false });
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function writeConfigAtomic(cfg) {
  const payload = JSON.stringify(cfg, null, 2) + "\n";
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  const tmpPath = `${CONFIG_PATH}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, "utf8");
    try {
      fs.renameSync(tmpPath, CONFIG_PATH);
    } catch {
      fs.writeFileSync(CONFIG_PATH, payload, "utf8");
    }
  } finally {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Merge a partial patch into the persisted configuration, validate strictly, and save atomically.
 * @param {object} patch
 */
export function writeConfig(patch = {}) {
  const merged = { ...readConfig(), ...(patch && typeof patch === "object" ? patch : {}) };
  const next = sanitizeConfig(merged, { strict: true });
  writeConfigAtomic(next);
  return next;
}

/**
 * Reset configuration back to defaults and persist.
 */
export function resetConfig() {
  const next = { ...DEFAULT_CONFIG };
  writeConfigAtomic(next);
  return next;
}

/**
 * Stable signature string used by hooks to detect configuration changes.
 * @param {{ executor: string, codexMode: string, model: string, effort: string }} cfg
 */
export function configSignature(cfg) {
  return `${cfg.executor}|${cfg.codexMode}|${cfg.model}|${cfg.effort}`;
}

/**
 * Read Codex CLI defaults (`config.toml`) and cached model catalog (`models_cache.json`).
 * Never reads `auth.json` or any secret files.
 */
export function readCodexEnvCatalog() {
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  const catalog = {
    defaultModel: "",
    defaultEffort: "",
    enabledEfforts: ["low", "medium", "high", "xhigh", "ultra", "max"],
    models: []
  };

  try {
    const tomlPath = path.join(codexHome, "config.toml");
    if (fs.existsSync(tomlPath)) {
      const content = fs.readFileSync(tomlPath, "utf8");
      const firstSectionIdx = content.search(/^\s*\[/m);
      const topSection = firstSectionIdx >= 0 ? content.slice(0, firstSectionIdx) : content;

      const modelMatch = topSection.match(/^\s*model\s*=\s*["']([^"']+)["']/m);
      if (modelMatch) {
        catalog.defaultModel = modelMatch[1].trim();
      }
      const effortMatch = topSection.match(/^\s*model_reasoning_effort\s*=\s*["']([^"']+)["']/m);
      if (effortMatch) {
        catalog.defaultEffort = effortMatch[1].trim().toLowerCase();
      }
      const enabledMatch = content.match(/^\s*enabled-reasoning-efforts\s*=\s*\[([^\]]*)\]/m);
      if (enabledMatch) {
        const parsed = Array.from(enabledMatch[1].matchAll(/["']([^"']+)["']/g), (m) => m[1].trim().toLowerCase())
          .filter(Boolean);
        if (parsed.length > 0) {
          catalog.enabledEfforts = parsed;
        }
      }
    }
  } catch {
    /* keep defaults */
  }

  try {
    const cachePath = path.join(codexHome, "models_cache.json");
    if (fs.existsSync(cachePath)) {
      const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      if (Array.isArray(raw?.models)) {
        const listed = raw.models.filter((m) => m && m.slug && m.visibility === "list");
        const source = listed.length > 0 ? listed : raw.models.filter((m) => m && m.slug);
        source.sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999));
        catalog.models = source.map((m) => ({
          slug: String(m.slug),
          displayName: String(m.display_name || m.slug),
          description: String(m.description || ""),
          defaultEffort: String(m.default_reasoning_level || "").toLowerCase(),
          supportedEfforts: Array.isArray(m.supported_reasoning_levels)
            ? m.supported_reasoning_levels
                .filter((lvl) => lvl && lvl.effort)
                .map((lvl) => ({
                  effort: String(lvl.effort).toLowerCase(),
                  description: String(lvl.description || "")
                }))
            : []
        }));
      }
    }
  } catch {
    /* keep empty models */
  }

  return catalog;
}

/**
 * Compute human-readable effective settings from persisted config and Codex env catalog.
 * @param {{ executor: string, codexMode: string, model: string, effort: string }} cfg
 * @param {{ defaultModel?: string, defaultEffort?: string }} catalog
 */
export function getEffectiveSummary(cfg, catalog = {}) {
  const effectiveModel = cfg.model || catalog.defaultModel || "(CLI 默认)";
  const effectiveEffort = cfg.effort || catalog.defaultEffort || "(CLI 默认)";
  const executorLabel = EXECUTOR_LABELS[cfg.executor] || cfg.executor;
  const modeLabel = MODE_LABELS[cfg.codexMode] || cfg.codexMode;
  const summaryText =
    cfg.executor === "default"
      ? `${executorLabel}（自动派单已关闭）`
      : `${executorLabel} · ${modeLabel} · ${effectiveModel} (${effectiveEffort})`;

  return {
    executor: cfg.executor,
    executorLabel,
    codexMode: cfg.codexMode,
    modeLabel,
    effectiveModel,
    effectiveEffort,
    inheritsDefaultModel: !cfg.model,
    inheritsDefaultEffort: !cfg.effort,
    summaryText
  };
}
