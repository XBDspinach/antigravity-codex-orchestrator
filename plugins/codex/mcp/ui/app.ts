import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from "@modelcontextprotocol/ext-apps";

interface EffortInfo {
  effort: string;
  description: string;
}

interface ModelInfo {
  slug: string;
  displayName: string;
  description: string;
  defaultEffort: string;
  supportedEfforts: EffortInfo[];
}

interface OrchestratorConfig {
  executor: "codex" | "default";
  codexMode: "delegate" | "review-only" | "rescue";
  model: string;
  effort: string;
}

interface CodexCatalog {
  defaultModel: string;
  defaultEffort: string;
  enabledEfforts: string[];
  models: ModelInfo[];
}

interface EffectiveSummary {
  executor: string;
  executorLabel: string;
  codexMode: string;
  modeLabel: string;
  effectiveModel: string;
  effectiveEffort: string;
  inheritsDefaultModel: boolean;
  inheritsDefaultEffort: boolean;
  summaryText: string;
}

interface SettingsPayload {
  config: OrchestratorConfig;
  catalog: CodexCatalog;
  effective: EffectiveSummary;
  updatedAt?: string;
}

const EFFORT_LABELS: Record<string, string> = {
  low: "低 (low)",
  medium: "中 (medium)",
  high: "高 (high)",
  xhigh: "极高 (xhigh)",
  ultra: "超高 (ultra)",
  max: "最大 (max)"
};

let state: SettingsPayload | null = null;
let customModeSelected = false;
let saving = false;

const execBadgeEl = document.getElementById("exec-badge") as HTMLSpanElement;
const summaryLineEl = document.getElementById("summary-line") as HTMLDivElement;
const btnRefresh = document.getElementById("btn-refresh") as HTMLButtonElement;
const btnReset = document.getElementById("btn-reset") as HTMLButtonElement;
const btnExecCodex = document.getElementById("exec-codex") as HTMLButtonElement;
const btnExecDefault = document.getElementById("exec-default") as HTMLButtonElement;
const sectionModeEl = document.getElementById("section-mode") as HTMLElement;
const sectionModelEl = document.getElementById("section-model") as HTMLElement;
const modeHintEl = document.getElementById("mode-hint") as HTMLSpanElement;
const modelHintEl = document.getElementById("model-hint") as HTMLSpanElement;
const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".mode-btn"));
const modelSelectEl = document.getElementById("model-select") as HTMLSelectElement;
const customModelRowEl = document.getElementById("custom-model-row") as HTMLDivElement;
const customModelInputEl = document.getElementById("custom-model-input") as HTMLInputElement;
const btnApplyCustomModel = document.getElementById("btn-apply-custom-model") as HTMLButtonElement;
const modelDescEl = document.getElementById("model-desc") as HTMLDivElement;
const effortGridEl = document.getElementById("effort-grid") as HTMLDivElement;
const footerStatusEl = document.getElementById("footer-status") as HTMLElement;
const statusTextEl = document.getElementById("status-text") as HTMLSpanElement;
const statusTimeEl = document.getElementById("status-time") as HTMLSpanElement;

function setStatus(text: string, kind: "normal" | "ok" | "err" = "normal") {
  footerStatusEl.className = `footer-status${kind === "normal" ? "" : ` ${kind}`}`;
  statusTextEl.textContent = text;
  const now = new Date();
  statusTimeEl.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function findModel(slug: string): ModelInfo | undefined {
  return state?.catalog.models.find((m) => m.slug === slug);
}

function render() {
  if (!state) return;
  const { config, catalog, effective } = state;

  const isDefaultExec = config.executor === "default";
  execBadgeEl.textContent = isDefaultExec ? "默认执行器" : "Codex 已启用";
  execBadgeEl.className = `badge${isDefaultExec ? " default-exec" : ""}`;
  summaryLineEl.textContent = effective.summaryText;

  btnExecCodex.classList.toggle("active", !isDefaultExec);
  btnExecDefault.classList.toggle("active", isDefaultExec);

  sectionModeEl.classList.toggle("muted", isDefaultExec);
  sectionModelEl.classList.toggle("muted", isDefaultExec);
  modeHintEl.textContent = isDefaultExec ? "当前使用默认执行器，切回 Codex 后生效" : "选择 Codex 介入编排流程的方式";
  modelHintEl.textContent = isDefaultExec ? "当前使用默认执行器，切回 Codex 后生效" : "来自 ~/.codex/config.toml 与模型缓存";

  for (const btn of modeButtons) {
    btn.classList.toggle("active", btn.dataset.mode === config.codexMode);
  }

  // Build model select options cleanly.
  modelSelectEl.innerHTML = "";
  const inheritOpt = document.createElement("option");
  inheritOpt.value = "";
  inheritOpt.textContent = `继承 Codex 默认（当前：${catalog.defaultModel || "CLI 默认"}）`;
  modelSelectEl.appendChild(inheritOpt);

  for (const m of catalog.models) {
    const opt = document.createElement("option");
    opt.value = m.slug;
    opt.textContent = m.displayName === m.slug ? m.slug : `${m.displayName} (${m.slug})`;
    modelSelectEl.appendChild(opt);
  }

  const customOpt = document.createElement("option");
  customOpt.value = "__custom__";
  customOpt.textContent = "自定义模型...";
  modelSelectEl.appendChild(customOpt);

  const hasExactCached = Boolean(config.model && catalog.models.some((m) => m.slug === config.model));
  if (!config.model && !customModeSelected) {
    modelSelectEl.value = "";
    customModelRowEl.classList.add("hidden");
  } else if (hasExactCached && !customModeSelected) {
    modelSelectEl.value = config.model;
    customModelRowEl.classList.add("hidden");
  } else {
    modelSelectEl.value = "__custom__";
    customModelRowEl.classList.remove("hidden");
    if (document.activeElement !== customModelInputEl) {
      customModelInputEl.value = config.model;
    }
  }

  const targetModelSlug = config.model || catalog.defaultModel;
  const activeModelInfo = targetModelSlug ? findModel(targetModelSlug) : undefined;
  if (customModeSelected && !config.model) {
    modelDescEl.textContent = "请输入自定义模型 slug 并点击“应用”。";
  } else if (activeModelInfo?.description) {
    modelDescEl.textContent = activeModelInfo.description;
  } else if (config.model) {
    modelDescEl.textContent = `当前已指定自定义模型：${config.model}`;
  } else {
    modelDescEl.textContent = "未覆盖模型时自动沿用 ~/.codex/config.toml 中的默认配置。";
  }

  // Render effort pills based on selected model capabilities or enabledEfforts.
  const effortItems: EffortInfo[] =
    activeModelInfo && activeModelInfo.supportedEfforts.length > 0
      ? activeModelInfo.supportedEfforts
      : (catalog.enabledEfforts.length > 0 ? catalog.enabledEfforts : ["low", "medium", "high", "xhigh", "ultra", "max"]).map(
          (e) => ({ effort: e, description: "" })
        );

  if (config.effort && !effortItems.some((item) => item.effort === config.effort)) {
    effortItems.push({ effort: config.effort, description: "" });
  }

  effortGridEl.innerHTML = "";
  const inheritBtn = document.createElement("button");
  inheritBtn.type = "button";
  inheritBtn.className = `effort-pill${config.effort === "" ? " active" : ""}`;
  const inheritedEffortName = catalog.defaultEffort || activeModelInfo?.defaultEffort || "CLI 默认";
  inheritBtn.textContent = `继承默认 (${inheritedEffortName})`;
  inheritBtn.title = "不单独传 --effort，继承 Codex 全局 config.toml 设置";
  inheritBtn.addEventListener("click", () => void savePatch({ effort: "" }));
  effortGridEl.appendChild(inheritBtn);

  for (const item of effortItems) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `effort-pill${config.effort === item.effort ? " active" : ""}`;
    btn.textContent = EFFORT_LABELS[item.effort] || item.effort;
    if (item.description) {
      btn.title = item.description;
    }
    btn.addEventListener("click", () => void savePatch({ effort: item.effort }));
    effortGridEl.appendChild(btn);
  }
}

function applyStructuredPayload(result: { structuredContent?: unknown; isError?: boolean; content?: Array<{ text?: string }> }) {
  if (result?.isError) {
    const msg = result.content?.[0]?.text || "读取或保存配置失败";
    setStatus(msg, "err");
    return false;
  }
  const sc = result?.structuredContent as SettingsPayload | undefined;
  if (sc && sc.config && sc.catalog && sc.effective) {
    state = sc;
    render();
    return true;
  }
  return false;
}

const app = new App({ name: "Codex 编排设置", version: "0.1.0" }, {});

async function refreshFromServer(silent = false) {
  try {
    if (!silent) setStatus("正在读取配置...");
    const result = await app.callServerTool({ name: "get_codex_settings", arguments: {} });
    if (applyStructuredPayload(result)) {
      if (!silent) setStatus("已同步最新本地配置", "ok");
    }
  } catch (err) {
    setStatus(`读取失败：${err instanceof Error ? err.message : String(err)}`, "err");
  }
}

async function savePatch(patch: Partial<OrchestratorConfig>) {
  if (!state || saving) return;
  saving = true;
  const next: OrchestratorConfig = { ...state.config, ...patch };
  try {
    setStatus("正在保存设置...");
    const result = await app.callServerTool({
      name: "save_codex_settings",
      arguments: next
    });
    if (applyStructuredPayload(result)) {
      setStatus("已保存，当前对话下一轮即生效", "ok");
    }
  } catch (err) {
    setStatus(`保存失败：${err instanceof Error ? err.message : String(err)}`, "err");
  } finally {
    saving = false;
  }
}

function bindEvents() {
  btnExecCodex.addEventListener("click", () => {
    void savePatch({ executor: "codex" });
  });
  btnExecDefault.addEventListener("click", () => {
    void savePatch({ executor: "default" });
  });

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode as OrchestratorConfig["codexMode"] | undefined;
      if (mode) {
        void savePatch({ codexMode: mode });
      }
    });
  }

  modelSelectEl.addEventListener("change", () => {
    const val = modelSelectEl.value;
    if (val === "__custom__") {
      customModeSelected = true;
      customModelRowEl.classList.remove("hidden");
      customModelInputEl.focus();
      render();
      return;
    }
    customModeSelected = false;
    void savePatch({ model: val });
  });

  const applyCustom = () => {
    const val = customModelInputEl.value.trim();
    customModeSelected = Boolean(val);
    void savePatch({ model: val });
  };
  btnApplyCustomModel.addEventListener("click", applyCustom);
  customModelInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyCustom();
    }
  });

  btnRefresh.addEventListener("click", () => {
    customModeSelected = false;
    void refreshFromServer(false);
  });

  btnReset.addEventListener("click", () => {
    customModeSelected = false;
    void savePatch({ executor: "codex", codexMode: "delegate", model: "", effort: "" });
  });
}

// Register MCP App handlers BEFORE app.connect() per SEP-1865 & Antigravity guide.
app.ontoolinput = () => {
  setStatus("正在初始化面板...");
};

app.ontoolresult = (result) => {
  if (applyStructuredPayload(result)) {
    setStatus("配置已就绪，修改后实时生效", "ok");
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

bindEvents();

await app.connect();
const hostCtx = app.getHostContext();
if (hostCtx?.theme) applyDocumentTheme(hostCtx.theme);
if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);

if (!state) {
  await refreshFromServer(true);
  if (state) {
    setStatus("配置已就绪，修改后实时生效", "ok");
  }
}
