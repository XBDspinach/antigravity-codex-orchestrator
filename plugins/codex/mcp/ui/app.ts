import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext
} from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

type Language = "auto" | "zh" | "en";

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
  language: Language;
}

interface CodexCatalog {
  defaultModel: string;
  defaultEffort: string;
  enabledEfforts: string[];
  models: ModelInfo[];
}

interface SettingsPayload {
  config: OrchestratorConfig;
  catalog: CodexCatalog;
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

const en = {
  displayLanguage: "Display Language",
  languageAuto: "Follow Antigravity’s language",
  languageChinese: "Simplified Chinese",
  languageEnglish: "English",
  refresh: "Refresh",
  refreshTitle: "Reload settings, models, and quotas",
  reset: "Reset",
  resetTitle: "Restore default executor, mode, model, and effort",
  loading: "Loading…",
  loadingSettings: "Loading settings and models…",
  codexEnabled: "Codex Enabled",
  executor: "Executor",
  executorHint: "Choose who runs subtasks",
  codexExecutor: "Codex Executor",
  codexExecutorDesc: "Antigravity plans and verifies work handled by the local Codex CLI.",
  defaultExecutor: "Default Executor",
  defaultExecutorDesc: "Antigravity handles implementation and verification.",
  defaultSummary: "Antigravity Default Executor (automatic delegation off)",
  modeTitle: "Codex Collaboration Mode",
  modeHint: "Choose when to use Codex",
  codexOnlyHint: "Applies when the Codex executor is selected",
  delegate: "Delegate Coding",
  delegateDesc: "Codex implements features and fixes. Antigravity plans and verifies the changes.",
  "review-only": "Review Only",
  reviewOnlyDesc: "Antigravity implements changes, then Codex performs a read-only review.",
  rescue: "Rescue",
  rescueDesc: "Antigravity works first and calls Codex after repeated failures or for difficult debugging.",
  modelTitle: "Codex Model & Reasoning Effort",
  modelHint: "From ~/.codex/config.toml and the model cache",
  modelLabel: "Model",
  modelPlaceholder: "Model slug, e.g. gpt-5.3-codex",
  apply: "Apply",
  cliDefault: "CLI default",
  inheritModel: "Inherit Codex default ({model})",
  customModel: "Custom model…",
  customModelHint: "Enter a model slug and select Apply.",
  customModelSelected: "Custom model ({model})",
  modelDefaultHint: "Uses the default model in ~/.codex/config.toml.",
  effortLabel: "Reasoning Effort",
  inheritEffort: "Inherit default ({effort})",
  inheritEffortTitle: "Use the reasoning effort from the Codex config.toml",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  ultra: "Ultra",
  max: "Max",

  quotaTitle: "Codex Quotas & Reset Credits",
  rateLimitReached: "Rate Limit Reached",
  refreshQuotas: "Refresh Quotas",
  refreshingQuotas: "Refreshing…",
  refreshQuotasTitle: "Read quotas and reset credits from the local Codex CLI",
  fiveHourLimit: "5-Hour Limit",
  weeklyLimit: "Weekly Limit",
  remainingPercent: "{percent}% left",
  usedPercent: "{percent}% used",
  unavailable: "Unavailable",
  loadingQuotas: "Checking Codex quotas…",
  missingWindow: "This account did not report this limit",
  noResetTime: "Reset time unavailable",
  resetSoon: "Resets soon ({time})",
  resetAt: "Resets {time} (in about {duration})",
  neverExpires: "Never expires",
  expiresAt: "Expires {time}",
  availableCredits: "Available Reset Credits",
  creditsCount: "Available Reset Credits ({count})",
  creditName: "Reset Credit",
  thisCredit: "this reset credit",
  nextCredit: "the next available reset credit",
  useNext: "Use Next",
  useCard: "Use Card",
  redeemOne: "Redeem 1 Credit",
  confirmCredit: "Use {credit} to reset eligible quotas now? Redemption is final.",
  cancel: "Cancel",
  confirm: "Confirm",
  redeeming: "Redeeming…",
  creditsLoading: "Checking for reset credits…",
  creditsUnavailable: "Select Refresh Quotas to load reset credits.",
  noCredits: "No reset credits available",
  countOnlyCredits: "Reset Credits × {count}",
  countOnlyDescription: "Redemption uses the next available credit.",
  quotasReadFailed: "Couldn’t load Codex quotas",
  quotasMissing: "Codex returned no quota data",
  creditUseFailed: "Couldn’t redeem the reset credit",
  creditReset: "Credit redeemed. Eligible quotas were reset.",
  creditNothingToReset: "There’s no eligible usage to reset. Your credit is still available.",
  creditNoCredit: "No reset credits available",
  creditAlreadyRedeemed: "This request was already processed.",
  creditDone: "Reset credit request completed",

  ready: "Ready",
  initializing: "Initializing…",
  readingSettings: "Reading settings…",
  settingsReady: "Settings loaded",
  settingsRefreshed: "Settings refreshed",
  settingsReadFailed: "Couldn’t load settings",
  savingSettings: "Saving settings…",
  settingsSaved: "Saved. Settings take effect on the next turn.",
  settingsSaveFailed: "Couldn’t save settings",
  languageSaveFailed: "Couldn’t save the display language"
};

const zh: typeof en = {
  displayLanguage: "显示语言",
  languageAuto: "跟随 Antigravity 的语言",
  languageChinese: "简体中文",
  languageEnglish: "英语",
  refresh: "刷新",
  refreshTitle: "重新读取配置、模型与额度",
  reset: "恢复默认",
  resetTitle: "恢复默认执行器、模式、模型和推理强度",
  loading: "加载中…",
  loadingSettings: "正在加载本地配置与模型目录…",
  codexEnabled: "Codex 已启用",
  executor: "编排执行器",
  executorHint: "选择由谁执行子任务",
  codexExecutor: "Codex 执行器",
  codexExecutorDesc: "Antigravity 负责规划和验收，调用本地 Codex CLI 执行任务。",
  defaultExecutor: "默认执行器",
  defaultExecutorDesc: "由 Antigravity 完成实现和验收。",
  defaultSummary: "Antigravity 默认执行器（自动派单已关闭）",
  modeTitle: "Codex 协作模式",
  modeHint: "选择何时调用 Codex",
  codexOnlyHint: "选择 Codex 执行器后生效",
  delegate: "全自动编码",
  delegateDesc: "Codex 实现功能和修复问题，Antigravity 负责规划和验收。",
  "review-only": "仅审查把关",
  reviewOnlyDesc: "Antigravity 实现改动，再由 Codex 做只读审查。",
  rescue: "遇阻救援",
  rescueDesc: "Antigravity 先执行，连续失败或遇到疑难问题时调用 Codex。",
  modelTitle: "Codex 模型与推理强度",
  modelHint: "来自 ~/.codex/config.toml 与模型缓存",
  modelLabel: "模型",
  modelPlaceholder: "模型标识，例如 gpt-5.3-codex",
  apply: "应用",
  cliDefault: "CLI 默认",
  inheritModel: "继承 Codex 默认（{model}）",
  customModel: "自定义模型…",
  customModelHint: "输入模型标识，然后点击“应用”。",
  customModelSelected: "自定义模型（{model}）",
  modelDefaultHint: "使用 ~/.codex/config.toml 中的默认模型。",
  effortLabel: "推理强度",
  inheritEffort: "继承默认（{effort}）",
  inheritEffortTitle: "使用 Codex 的 config.toml 中配置的推理强度",
  low: "低 (low)",
  medium: "中 (medium)",
  high: "高 (high)",
  xhigh: "极高 (xhigh)",
  ultra: "超高 (ultra)",
  max: "最大 (max)",

  quotaTitle: "Codex 额度与重置卡",
  rateLimitReached: "已触及限额",
  refreshQuotas: "刷新额度",
  refreshingQuotas: "刷新中…",
  refreshQuotasTitle: "从本机 Codex CLI 读取额度与重置卡",
  fiveHourLimit: "5 小时限额",
  weeklyLimit: "周限额",
  remainingPercent: "剩余 {percent}%",
  usedPercent: "已用 {percent}%",
  unavailable: "暂无数据",
  loadingQuotas: "正在查询 Codex 额度…",
  missingWindow: "当前账号未返回该限额",
  noResetTime: "暂无刷新时间",
  resetSoon: "即将刷新（{time}）",
  resetAt: "{time} 刷新（约 {duration}后）",
  neverExpires: "永不过期",
  expiresAt: "{time} 到期",
  availableCredits: "可用重置卡",
  creditsCount: "可用重置卡（{count} 张）",
  creditName: "重置卡",
  thisCredit: "此重置卡",
  nextCredit: "下一张可用重置卡",
  useNext: "使用下一张",
  useCard: "使用此卡",
  redeemOne: "使用 1 张",
  confirmCredit: "现在使用「{credit}」重置符合条件的额度？使用后不可撤销。",
  cancel: "取消",
  confirm: "确认使用",
  redeeming: "使用中…",
  creditsLoading: "正在查询重置卡…",
  creditsUnavailable: "点击“刷新额度”可读取重置卡信息。",
  noCredits: "暂无可用重置卡",
  countOnlyCredits: "重置卡 × {count}",
  countOnlyDescription: "将使用下一张可用重置卡。",
  quotasReadFailed: "读取 Codex 额度失败",
  quotasMissing: "Codex 未返回额度数据",
  creditUseFailed: "使用重置卡失败",
  creditReset: "已使用重置卡，符合条件的额度已重置。",
  creditNothingToReset: "暂无可重置的额度，重置卡仍可使用。",
  creditNoCredit: "暂无可用重置卡",
  creditAlreadyRedeemed: "该请求已处理。",
  creditDone: "重置卡操作已完成",

  ready: "准备就绪",
  initializing: "正在初始化面板…",
  readingSettings: "正在读取配置…",
  settingsReady: "配置已就绪",
  settingsRefreshed: "已刷新配置",
  settingsReadFailed: "读取配置失败",
  savingSettings: "正在保存设置…",
  settingsSaved: "已保存，设置将在下一轮对话生效。",
  settingsSaveFailed: "保存设置失败",
  languageSaveFailed: "保存显示语言失败"
};

const translations = { en, zh };
const defaultEfforts = ["low", "medium", "high", "xhigh", "ultra", "max"];
type MessageKey = keyof typeof en;
type Notice = { key: MessageKey; kind: "normal" | "ok" | "err"; detail?: string };

const creditOutcomes = new Map<string, MessageKey>([
  ["reset", "creditReset"],
  ["nothingToReset", "creditNothingToReset"],
  ["noCredit", "creditNoCredit"],
  ["alreadyRedeemed", "creditAlreadyRedeemed"]
]);

let hostLocale: string = typeof navigator !== "undefined" ? navigator.language || "en" : "en";
let state: SettingsPayload | null = null;
let usageState: CodexUsageSnapshot | null = null;
let usageLoading = false;
let usageNotice: Notice | null = null;
let footerStatus: Notice & { time?: Date } = { key: "ready", kind: "normal" };
let pendingConsume: { creditId: string | null; title?: string } | null = null;
let consuming = false;
let customModeSelected = false;
let saving = false;

const execBadgeEl = document.getElementById("exec-badge") as HTMLSpanElement;
const summaryLineEl = document.getElementById("summary-line") as HTMLDivElement;
const btnRefresh = document.getElementById("btn-refresh") as HTMLButtonElement;
const btnReset = document.getElementById("btn-reset") as HTMLButtonElement;
const languageButtons = document.querySelectorAll<HTMLButtonElement>("[data-lang]");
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

function getActiveLang(): "zh" | "en" {
  const language = state?.config.language;
  if (language === "zh" || language === "en") return language;
  return /^zh/i.test(hostLocale) ? "zh" : "en";
}

function t(key: MessageKey, values?: Record<string, string | number>): string {
  const message = translations[getActiveLang()][key];
  return values ? message.replace(/\{(\w+)\}/g, (_, name) => String(values[name])) : message;
}

function formatNotice({ key, detail }: Notice): string {
  return detail ? `${t(key)} (${detail})` : t(key);
}

function renderFooterStatus() {
  const { kind, time } = footerStatus;
  footerStatusEl.className = `footer-status${kind === "normal" ? "" : ` ${kind}`}`;
  statusTextEl.textContent = formatNotice(footerStatus);
  statusTimeEl.textContent = time?.toLocaleTimeString(getActiveLang(), {
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  }) ?? "";
}

function setStatus(key: MessageKey, kind: Notice["kind"] = "normal", detail?: string) {
  footerStatus = { key, kind, detail, time: new Date() };
  renderFooterStatus();
}

function findModel(slug: string): ModelInfo | undefined {
  return state?.catalog.models.find((m) => m.slug === slug);
}

function formatDateTime(timestamp: number, year?: "numeric"): string {
  return new Date(timestamp).toLocaleString(getActiveLang(), {
    year, month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
  });
}

function formatDuration(value: number, unit: "day" | "hour" | "minute"): string {
  return new Intl.NumberFormat(getActiveLang(), { style: "unit", unit, unitDisplay: "long" }).format(value);
}

function formatResetTime(resetsAt: number | null): string {
  if (resetsAt === null || !Number.isFinite(resetsAt)) {
    return t("noResetTime");
  }
  const targetMs = resetsAt * 1000;
  const time = formatDateTime(targetMs);
  const totalMins = Math.ceil((targetMs - Date.now()) / 60_000);
  if (totalMins <= 0) return t("resetSoon", { time });

  const totalHours = Math.floor(totalMins / 60);
  const days = Math.floor(totalHours / 24);
  const duration = days
    ? [formatDuration(days, "day"), totalHours % 24 && formatDuration(totalHours % 24, "hour")]
    : [totalHours && formatDuration(totalHours, "hour"), totalMins % 60 && formatDuration(totalMins % 60, "minute")];
  return t("resetAt", { time, duration: duration.filter(Boolean).join(" ") });
}

function formatExpiry(expiresAt: number | null): string {
  if (expiresAt === null || !Number.isFinite(expiresAt)) {
    return t("neverExpires");
  }
  return t("expiresAt", { time: formatDateTime(expiresAt * 1000, "numeric") });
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
    pctEl.textContent = t("remainingPercent", { percent: win.remainingPercent });
    const subEl = document.createElement("span");
    subEl.className = "usage-used-sub";
    subEl.textContent = t("usedPercent", { percent: win.usedPercent });
    pctEl.appendChild(subEl);
  } else {
    pctEl.textContent = t(usageLoading ? "loading" : "unavailable");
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
  resetEl.textContent = win ? formatResetTime(win.resetsAt) : t(usageLoading ? "loadingQuotas" : "missingWindow");
  card.appendChild(resetEl);

  return card;
}

function renderUsage() {
  btnRefreshUsage.disabled = usageLoading || consuming;
  btnRefreshUsage.textContent = t(usageLoading ? "refreshingQuotas" : "refreshQuotas");

  if (usageState?.planType) {
    usagePlanBadgeEl.textContent = usageState.planType;
    usagePlanBadgeEl.classList.remove("hidden");
  } else {
    usagePlanBadgeEl.classList.add("hidden");
  }

  usageLimitBadgeEl.classList.toggle("hidden", usageState?.ordinaryUsageAllowed !== false);

  usageWindowsEl.replaceChildren(
    createWindowCard(t("fiveHourLimit"), usageState?.fiveHour ?? null),
    createWindowCard(t("weeklyLimit"), usageState?.weekly ?? null)
  );

  const availCount = usageState?.resetCredits?.availableCount ?? 0;
  const credits = usageState?.resetCredits?.credits ?? null;

  creditsTitleEl.textContent = usageState ? t("creditsCount", { count: availCount }) : t("availableCredits");
  btnUseNextCredit.classList.toggle("hidden", availCount <= 0);
  btnUseNextCredit.disabled = consuming || usageLoading;

  creditConfirmBarEl.classList.toggle("hidden", !pendingConsume);
  btnConfirmCancel.disabled = consuming;
  btnConfirmRedeem.disabled = consuming;
  btnConfirmRedeem.textContent = t(consuming ? "redeeming" : "confirm");
  if (pendingConsume) {
    const credit = pendingConsume.title || t(pendingConsume.creditId ? "thisCredit" : "nextCredit");
    creditConfirmTextEl.textContent = t("confirmCredit", { credit });
  }

  creditsListEl.innerHTML = "";
  if (!usageState || availCount <= 0 || credits?.length === 0) {
    const empty = document.createElement("div");
    empty.className = "credit-desc";
    empty.textContent = t(usageState ? "noCredits" : usageLoading ? "creditsLoading" : "creditsUnavailable");
    creditsListEl.appendChild(empty);
  } else if (credits) {
    for (const cardItem of credits) {
      const row = document.createElement("div");
      row.className = "credit-row";

      const info = document.createElement("div");
      info.className = "credit-info";

      const title = document.createElement("div");
      title.className = "credit-title";
      title.textContent = cardItem.title || t("creditName");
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
      useBtn.textContent = t("useCard");
      useBtn.disabled = consuming || usageLoading;
      useBtn.addEventListener("click", () => showCreditConfirmation(cardItem));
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
    title.textContent = t("countOnlyCredits", { count: availCount });
    const desc = document.createElement("div");
    desc.className = "credit-desc";
    desc.textContent = t("countOnlyDescription");
    info.appendChild(title);
    info.appendChild(desc);
    row.appendChild(info);

    const useBtn = document.createElement("button");
    useBtn.type = "button";
    useBtn.className = "btn-ghost";
    useBtn.textContent = t("redeemOne");
    useBtn.disabled = consuming || usageLoading;
    useBtn.addEventListener("click", () => showCreditConfirmation());
    row.appendChild(useBtn);
    creditsListEl.appendChild(row);
  }

  if (usageNotice) {
    usageMsgEl.className = `usage-msg${usageNotice.kind === "normal" ? "" : ` ${usageNotice.kind}`}`;
    usageMsgEl.textContent = formatNotice(usageNotice);
  } else {
    usageMsgEl.classList.add("hidden");
  }
}

function showCreditConfirmation(credit?: ResetCreditItem) {
  usageNotice = null;
  pendingConsume = { creditId: credit?.id || null, title: credit?.title };
  renderUsage();
}

function render() {
  document.documentElement.lang = getActiveLang() === "zh" ? "zh-CN" : "en";
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n as MessageKey);
  }
  for (const attribute of ["title", "placeholder", "aria-label"]) {
    const hook = `data-i18n-${attribute}`;
    for (const el of document.querySelectorAll(`[${hook}]`)) {
      el.setAttribute(attribute, t(el.getAttribute(hook) as MessageKey));
    }
  }
  const selectedLanguage = state?.config.language ?? "auto";
  for (const btn of languageButtons) {
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === selectedLanguage));
  }
  renderFooterStatus();

  if (!state) {
    execBadgeEl.textContent = t("loading");
    summaryLineEl.textContent = t("loadingSettings");
    modeHintEl.textContent = t("modeHint");
    modelHintEl.textContent = t("modelHint");
    return;
  }
  const { config, catalog } = state;

  const isDefaultExec = config.executor === "default";
  execBadgeEl.textContent = t(isDefaultExec ? "defaultExecutor" : "codexEnabled");
  execBadgeEl.className = `badge${isDefaultExec ? " default-exec" : ""}`;
  const model = config.model || catalog.defaultModel || t("cliDefault");
  const effort = config.effort || catalog.defaultEffort || t("cliDefault");
  summaryLineEl.textContent = isDefaultExec
    ? t("defaultSummary")
    : `${t("codexExecutor")} · ${t(config.codexMode)} (${config.codexMode}) · ${model} (${effort})`;

  btnExecCodex.classList.toggle("active", !isDefaultExec);
  btnExecDefault.classList.toggle("active", isDefaultExec);

  sectionModeEl.classList.toggle("muted", isDefaultExec);
  sectionModelEl.classList.toggle("muted", isDefaultExec);
  modeHintEl.textContent = t(isDefaultExec ? "codexOnlyHint" : "modeHint");
  modelHintEl.textContent = t(isDefaultExec ? "codexOnlyHint" : "modelHint");

  for (const btn of modeButtons) {
    btn.classList.toggle("active", btn.dataset.mode === config.codexMode);
  }

  modelSelectEl.innerHTML = "";
  const inheritOpt = document.createElement("option");
  inheritOpt.value = "";
  inheritOpt.textContent = t("inheritModel", { model: catalog.defaultModel || t("cliDefault") });
  modelSelectEl.appendChild(inheritOpt);

  for (const m of catalog.models) {
    const opt = document.createElement("option");
    opt.value = m.slug;
    opt.textContent = m.displayName === m.slug ? m.slug : `${m.displayName} (${m.slug})`;
    modelSelectEl.appendChild(opt);
  }

  const customOpt = document.createElement("option");
  customOpt.value = "__custom__";
  customOpt.textContent = t("customModel");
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
  }

  const targetModelSlug = config.model || catalog.defaultModel;
  const activeModelInfo = targetModelSlug ? findModel(targetModelSlug) : undefined;
  if (customModeSelected && !config.model) {
    modelDescEl.textContent = t("customModelHint");
  } else if (activeModelInfo?.description) {
    modelDescEl.textContent = activeModelInfo.description;
  } else if (config.model) {
    modelDescEl.textContent = t("customModelSelected", { model: config.model });
  } else {
    modelDescEl.textContent = t("modelDefaultHint");
  }

  const effortItems: EffortInfo[] =
    activeModelInfo && activeModelInfo.supportedEfforts.length > 0
      ? [...activeModelInfo.supportedEfforts]
      : (catalog.enabledEfforts.length > 0 ? catalog.enabledEfforts : defaultEfforts).map(
          (e) => ({ effort: e, description: "" })
        );

  if (config.effort && !effortItems.some((item) => item.effort === config.effort)) {
    effortItems.push({ effort: config.effort, description: "" });
  }

  effortGridEl.innerHTML = "";
  const inheritBtn = document.createElement("button");
  inheritBtn.type = "button";
  inheritBtn.className = `effort-pill${config.effort === "" ? " active" : ""}`;
  const inheritedEffortName = catalog.defaultEffort || activeModelInfo?.defaultEffort || t("cliDefault");
  inheritBtn.textContent = t("inheritEffort", { effort: inheritedEffortName });
  inheritBtn.title = t("inheritEffortTitle");
  inheritBtn.addEventListener("click", () => void savePatch({ effort: "" }));
  effortGridEl.appendChild(inheritBtn);

  for (const item of effortItems) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `effort-pill${config.effort === item.effort ? " active" : ""}`;
    btn.textContent = defaultEfforts.includes(item.effort) ? t(item.effort as MessageKey) : item.effort;
    if (item.description) {
      btn.title = item.description;
    }
    btn.addEventListener("click", () => void savePatch({ effort: item.effort }));
    effortGridEl.appendChild(btn);
  }
}

function toolErrorDetail(result: CallToolResult): string | undefined {
  const content = result.content?.[0];
  return content?.type === "text" ? content.text : undefined;
}

function applyStructuredPayload(result: CallToolResult, errorKey: MessageKey) {
  if (result.isError) {
    setStatus(errorKey, "err", toolErrorDetail(result));
    return false;
  }
  const sc = result.structuredContent as SettingsPayload | undefined;
  if (sc?.config && sc.catalog) {
    if (sc.config.model !== state?.config.model) customModelInputEl.value = sc.config.model;
    state = sc;
    render();
    renderUsage();
    return true;
  }
  return false;
}

const app = new App({ name: "Codex Orchestrator", version: "0.1.0" }, {});

async function refreshFromServer(silent = false) {
  try {
    if (!silent) setStatus("readingSettings");
    const result = await app.callServerTool({ name: "get_codex_settings", arguments: {} });
    if (applyStructuredPayload(result, "settingsReadFailed") && !silent) {
      setStatus("settingsRefreshed", "ok");
    }
  } catch (err) {
    setStatus("settingsReadFailed", "err", err instanceof Error ? err.message : String(err));
  }
}

async function refreshUsage(clearNotice = false) {
  if (usageLoading) return;
  usageLoading = true;
  if (clearNotice || usageNotice?.kind === "err") usageNotice = null;
  renderUsage();
  try {
    const result = await app.callServerTool({ name: "get_codex_usage", arguments: {} });
    if (result.isError) {
      usageNotice = { key: "quotasReadFailed", kind: "err", detail: toolErrorDetail(result) };
    } else {
      const sc = result.structuredContent as UsagePayload | undefined;
      if (sc?.usage) {
        usageState = sc.usage;
      } else {
        usageNotice = { key: "quotasMissing", kind: "err" };
      }
    }
  } catch (err) {
    usageNotice = { key: "quotasReadFailed", kind: "err", detail: err instanceof Error ? err.message : String(err) };
  } finally {
    usageLoading = false;
    renderUsage();
  }
}

async function executeConsumeCredit() {
  if (!pendingConsume || consuming) return;
  consuming = true;
  usageNotice = null;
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
    if (result.isError) {
      usageNotice = { key: "creditUseFailed", kind: "err", detail: toolErrorDetail(result) };
    } else {
      const sc = result.structuredContent as UsagePayload | undefined;
      const outcome = sc?.outcome ?? "";
      usageNotice = { key: creditOutcomes.get(outcome) ?? "creditDone", kind: outcome === "reset" ? "ok" : "normal" };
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
    usageNotice = { key: "creditUseFailed", kind: "err", detail: err instanceof Error ? err.message : String(err) };
  } finally {
    consuming = false;
    renderUsage();
  }
}

async function savePatch(patch: Partial<OrchestratorConfig>) {
  if (!state || saving) return;
  saving = true;
  const changingLanguage = patch.language !== undefined;
  const errorKey = changingLanguage ? "languageSaveFailed" : "settingsSaveFailed";
  try {
    if (!changingLanguage) setStatus("savingSettings");
    const result = await app.callServerTool({
      name: "save_codex_settings",
      arguments: patch
    });
    if (applyStructuredPayload(result, errorKey)) {
      if (!changingLanguage) setStatus("settingsSaved", "ok");
      else if (footerStatus.key === "languageSaveFailed") setStatus("settingsReady", "ok");
    }
  } catch (err) {
    setStatus(errorKey, "err", err instanceof Error ? err.message : String(err));
  } finally {
    saving = false;
  }
}

function bindEvents() {
  for (const btn of languageButtons) {
    btn.addEventListener("click", () => {
      const language = btn.dataset.lang as Language;
      if (language !== (state?.config.language ?? "auto")) void savePatch({ language });
    });
  }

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
      customModelInputEl.value = state?.config.model ?? "";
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
    customModelInputEl.value = state?.config.model ?? "";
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
    showCreditConfirmation(usageState?.resetCredits.credits?.[0]);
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
  setStatus("initializing");
};

app.ontoolresult = (result) => {
  if (applyStructuredPayload(result, "settingsReadFailed")) {
    setStatus("settingsReady", "ok");
  }
};

function applyHostContext(ctx: McpUiHostContext) {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.locale !== undefined) {
    hostLocale = ctx.locale;
    render();
    renderUsage();
  }
}

app.onhostcontextchanged = applyHostContext;

bindEvents();
render();
renderUsage();

await app.connect();
const hostCtx = app.getHostContext();
if (hostCtx) applyHostContext(hostCtx);

if (!state) {
  await refreshFromServer(true);
  if (state) {
    setStatus("settingsReady", "ok");
  }
}

void refreshUsage(false);
