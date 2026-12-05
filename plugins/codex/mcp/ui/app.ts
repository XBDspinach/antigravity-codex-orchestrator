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

interface UsageWindow {
  usedPercent: number;
  remainingPercent: number;
  windowDurationMins: number | null;
  resetsAt: number | null;
}

interface ResetCreditItem {
  id: string;
  title: string;
  description: string;
  status: string;
  resetType: string;
  grantedAt: number | null;
  expiresAt: number | null;
}

interface CodexUsageSnapshot {
  ordinaryUsageAllowed: boolean | null;
  planType: string | null;
  rateLimitReachedType: string | null;
  fiveHour: UsageWindow | null;
  weekly: UsageWindow | null;
  resetCredits: {
    availableCount: number;
    credits: ResetCreditItem[] | null;
  };
}

interface UsagePayload {
  usage: CodexUsageSnapshot | null;
  fetchedAt?: string;
  outcome?: string;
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
let usageState: CodexUsageSnapshot | null = null;
let usageLoading = false;
let usageError = "";
let usageNotice: { text: string; kind: "normal" | "ok" | "err" } | null = null;
let pendingConsume: { creditId: string | null; label: string } | null = null;
let consuming = false;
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

const usagePlanBadgeEl = document.getElementById("usage-plan-badge") as HTMLSpanElement;
const usageLimitBadgeEl = document.getElementById("usage-limit-badge") as HTMLSpanElement;
const btnRefreshUsage = document.getElementById("btn-refresh-usage") as HTMLButtonElement;
const usageWindowsEl = document.getElementById("usage-windows") as HTMLDivElement;
const creditsTitleEl = document.getElementById("credits-title") as HTMLSpanElement;
const btnUseNextCredit = document.getElementById("btn-use-next-credit") as HTMLButtonElement;
const creditConfirmBarEl = document.getElementById("credit-confirm-bar") as HTMLDivElement;
const creditConfirmTextEl = document.getElementById("credit-confirm-text") as HTMLDivElement;
const btnConfirmCancel = document.getElementById("btn-confirm-cancel") as HTMLButtonElement;
const btnConfirmRedeem = document.getElementById("btn-confirm-redeem") as HTMLButtonElement;
const creditsListEl = document.getElementById("credits-list") as HTMLDivElement;
const usageMsgEl = document.getElementById("usage-msg") as HTMLDivElement;

function setStatus(text: string, kind: "normal" | "ok" | "err" = "normal") {
  footerStatusEl.className = `footer-status${kind === "normal" ? "" : ` ${kind}`}`;
  statusTextEl.textContent = text;
  const now = new Date();
  statusTimeEl.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function findModel(slug: string): ModelInfo | undefined {
  return state?.catalog.models.find((m) => m.slug === slug);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatResetTime(resetsAt: number | null): string {
  if (resetsAt === null || !Number.isFinite(resetsAt)) {
    return "暂无刷新时间";
  }
  const targetMs = resetsAt * 1000;
  const d = new Date(targetMs);
  const absStr = `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const diffSec = Math.floor((targetMs - Date.now()) / 1000);
  if (diffSec <= 0) {
    return `刷新时间：${absStr}（即将刷新）`;
  }
  const totalMins = Math.ceil(diffSec / 60);
  if (totalMins < 60) {
    return `刷新时间：${absStr}（约 ${totalMins} 分钟后）`;
  }
  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    return remMins > 0
      ? `刷新时间：${absStr}（约 ${totalHours} 小时 ${remMins} 分钟后）`
      : `刷新时间：${absStr}（约 ${totalHours} 小时后）`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0
    ? `刷新时间：${absStr}（约 ${days} 天 ${remHours} 小时后）`
    : `刷新时间：${absStr}（约 ${days} 天后）`;
}

function formatExpiry(expiresAt: number | null): string {
  if (expiresAt === null || !Number.isFinite(expiresAt)) {
    return "永不过期";
  }
  const d = new Date(expiresAt * 1000);
  return `到期：${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const hex = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-${hex()}-${hex()}${hex()}${hex()}`;
}

function createWindowCard(label: string, win: UsageWindow | null): HTMLElement {
  const card = document.createElement("div");
  card.className = "usage-card";

  const top = document.createElement("div");
  top.className = "usage-card-top";

  const nameEl = document.createElement("span");
  nameEl.className = "usage-name";
  nameEl.textContent = label;
  top.appendChild(nameEl);

  const pctEl = document.createElement("span");
  pctEl.className = "usage-pct";
  if (win) {
    pctEl.textContent = `剩余 ${win.remainingPercent}%`;
    const subEl = document.createElement("span");
    subEl.className = "usage-used-sub";
    subEl.textContent = `已用 ${win.usedPercent}%`;
    pctEl.appendChild(subEl);
  } else {
    pctEl.textContent = usageLoading ? "读取中..." : "暂无数据";
  }
  top.appendChild(pctEl);
  card.appendChild(top);

  const track = document.createElement("div");
  track.className = "usage-bar-track";
  const fill = document.createElement("div");
  const rem = win ? win.remainingPercent : 0;
  let fillTone = "";
  if (win) {
    if (rem <= 10) fillTone = " fill-low";
    else if (rem <= 30) fillTone = " fill-warn";
  }
  fill.className = `usage-bar-fill${fillTone}`;
  fill.style.width = `${rem}%`;
  track.appendChild(fill);
  card.appendChild(track);

  const resetEl = document.createElement("div");
  resetEl.className = "usage-reset-time";
  resetEl.textContent = win
    ? formatResetTime(win.resetsAt)
    : usageLoading
      ? "正在查询本地 Codex 额度..."
      : "当前账号未返回该限额窗口";
  card.appendChild(resetEl);

  return card;
}

function renderUsage() {
  btnRefreshUsage.disabled = usageLoading || consuming;
  btnRefreshUsage.textContent = usageLoading ? "刷新中..." : "刷新额度";

  if (usageState?.planType) {
    usagePlanBadgeEl.textContent = usageState.planType;
    usagePlanBadgeEl.classList.remove("hidden");
  } else {
    usagePlanBadgeEl.classList.add("hidden");
  }

  usageLimitBadgeEl.classList.toggle("hidden", usageState?.ordinaryUsageAllowed !== false);

  usageWindowsEl.innerHTML = "";
  usageWindowsEl.appendChild(createWindowCard("5 小时限额", usageState?.fiveHour ?? null));
  usageWindowsEl.appendChild(createWindowCard("周限额", usageState?.weekly ?? null));

  const availCount = usageState?.resetCredits?.availableCount ?? 0;
  const credits = usageState?.resetCredits?.credits ?? null;

  creditsTitleEl.textContent = usageState ? `可用重置卡（${availCount} 张）` : "可用重置卡";
  btnUseNextCredit.classList.toggle("hidden", availCount <= 0);
  btnUseNextCredit.disabled = consuming || usageLoading;

  if (pendingConsume) {
    creditConfirmBarEl.classList.remove("hidden");
    creditConfirmTextEl.textContent = `确认消耗「${pendingConsume.label}」立即尝试重置符合条件的限额窗口？（消耗后不可撤销）`;
    btnConfirmCancel.disabled = consuming;
    btnConfirmRedeem.disabled = consuming;
    btnConfirmRedeem.textContent = consuming ? "正在使用..." : "确认使用";
  } else {
    creditConfirmBarEl.classList.add("hidden");
  }

  creditsListEl.innerHTML = "";
  if (!usageState) {
    const empty = document.createElement("div");
    empty.className = "credit-desc";
    empty.textContent = usageLoading ? "正在读取可用重置卡..." : "点击“刷新额度”可重新读取重置卡信息。";
    creditsListEl.appendChild(empty);
  } else if (availCount <= 0 || (Array.isArray(credits) && credits.length === 0)) {
    const empty = document.createElement("div");
    empty.className = "credit-desc";
    empty.textContent = "当前暂无可用重置卡";
    creditsListEl.appendChild(empty);
  } else if (Array.isArray(credits)) {
    for (const cardItem of credits) {
      const row = document.createElement("div");
      row.className = "credit-row";

      const info = document.createElement("div");
      info.className = "credit-info";

      const title = document.createElement("div");
      title.className = "credit-title";
      title.textContent = cardItem.title || "重置卡";
      info.appendChild(title);

      if (cardItem.description) {
        const desc = document.createElement("div");
        desc.className = "credit-desc";
        desc.textContent = cardItem.description;
        info.appendChild(desc);
      }

      const exp = document.createElement("div");
      exp.className = "credit-expiry";
      exp.textContent = formatExpiry(cardItem.expiresAt);
      info.appendChild(exp);

      row.appendChild(info);

      const useBtn = document.createElement("button");
      useBtn.type = "button";
      useBtn.className = "btn-ghost";
      useBtn.textContent = "使用此卡";
      useBtn.disabled = consuming || usageLoading;
      useBtn.addEventListener("click", () => {
        usageNotice = null;
        pendingConsume = {
          creditId: cardItem.id || null,
          label: cardItem.title || "此重置卡"
        };
        renderUsage();
      });
      row.appendChild(useBtn);

      creditsListEl.appendChild(row);
    }
  } else {
    const row = document.createElement("div");
    row.className = "credit-row";

    const info = document.createElement("div");
    info.className = "credit-info";
    const title = document.createElement("div");
    title.className = "credit-title";
    title.textContent = `可用重置卡 × ${availCount}`;
    const desc = document.createElement("div");
    desc.className = "credit-desc";
    desc.textContent = "仅返回可用数量，使用时将自动选择下一张可用重置卡";
    info.appendChild(title);
    info.appendChild(desc);
    row.appendChild(info);

    const useBtn = document.createElement("button");
    useBtn.type = "button";
    useBtn.className = "btn-ghost";
    useBtn.textContent = "立即使用 1 张";
    useBtn.disabled = consuming || usageLoading;
    useBtn.addEventListener("click", () => {
      usageNotice = null;
      pendingConsume = { creditId: null, label: "下一张可用重置卡" };
      renderUsage();
    });
    row.appendChild(useBtn);
    creditsListEl.appendChild(row);
  }

  if (usageError) {
    usageMsgEl.className = "usage-msg err";
    usageMsgEl.textContent = usageError;
    usageMsgEl.classList.remove("hidden");
  } else if (usageNotice) {
    usageMsgEl.className = `usage-msg${usageNotice.kind === "normal" ? "" : ` ${usageNotice.kind}`}`;
    usageMsgEl.textContent = usageNotice.text;
    usageMsgEl.classList.remove("hidden");
  } else {
    usageMsgEl.classList.add("hidden");
  }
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

async function refreshUsage(clearNotice = false) {
  if (usageLoading) return;
  usageLoading = true;
  usageError = "";
  if (clearNotice) usageNotice = null;
  renderUsage();
  try {
    const result = await app.callServerTool({ name: "get_codex_usage", arguments: {} });
    if (result?.isError) {
      usageError = result.content?.[0]?.text || "读取 Codex 额度失败";
    } else {
      const sc = result?.structuredContent as UsagePayload | undefined;
      if (sc?.usage) {
        usageState = sc.usage;
      } else {
        usageError = "未收到有效额度数据";
      }
    }
  } catch (err) {
    usageError = `读取额度失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    usageLoading = false;
    renderUsage();
  }
}

async function executeConsumeCredit() {
  if (!pendingConsume || consuming) return;
  consuming = true;
  usageError = "";
  const targetCreditId = pendingConsume.creditId;
  renderUsage();
  try {
    const args: Record<string, unknown> = { idempotencyKey: generateIdempotencyKey() };
    if (targetCreditId) {
      args.creditId = targetCreditId;
    }
    const result = await app.callServerTool({
      name: "consume_codex_reset_credit",
      arguments: args
    });
    pendingConsume = null;
    if (result?.isError) {
      usageError = result.content?.[0]?.text || "使用重置卡失败";
    } else {
      const sc = result?.structuredContent as UsagePayload | undefined;
      const textMsg = result?.content?.[0]?.text || "重置卡操作已完成";
      const okOutcome = sc?.outcome === "reset";
      usageNotice = { text: textMsg, kind: okOutcome ? "ok" : "normal" };
      if (sc?.usage) {
        usageState = sc.usage;
      } else {
        consuming = false;
        await refreshUsage(false);
        return;
      }
    }
  } catch (err) {
    pendingConsume = null;
    usageError = `使用重置卡失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    consuming = false;
    renderUsage();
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
    void refreshUsage(true);
  });

  btnReset.addEventListener("click", () => {
    customModeSelected = false;
    void savePatch({ executor: "codex", codexMode: "delegate", model: "", effort: "" });
  });

  btnRefreshUsage.addEventListener("click", () => {
    void refreshUsage(true);
  });

  btnUseNextCredit.addEventListener("click", () => {
    const first = usageState?.resetCredits?.credits?.[0];
    usageNotice = null;
    pendingConsume = {
      creditId: first?.id || null,
      label: first?.title || "下一张可用重置卡"
    };
    renderUsage();
  });

  btnConfirmCancel.addEventListener("click", () => {
    pendingConsume = null;
    renderUsage();
  });

  btnConfirmRedeem.addEventListener("click", () => {
    void executeConsumeCredit();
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
renderUsage();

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

void refreshUsage(false);
