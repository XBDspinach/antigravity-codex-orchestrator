import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { resolveCodexCommand } from "./codex.mjs";

function cleanupChildProcess(child) {
  if (!child) return;
  try {
    child.stdin?.end();
  } catch {
    /* ignore */
  }
  if (child.exitCode !== null || child.killed) {
    return;
  }
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  if (process.platform === "win32" && child.pid) {
    const pid = child.pid;
    const timer = setTimeout(() => {
      if (child.exitCode === null) {
        try {
          spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true
          });
        } catch {
          /* ignore */
        }
      }
    }, 200);
    timer.unref?.();
    child.once("exit", () => clearTimeout(timer));
  }
}

function callAppServerRpc(method, params, { timeoutMs = 15000 } = {}) {
  const { command, prefixArgs } = resolveCodexCommand();
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...prefixArgs, "app-server", "--listen", "stdio://"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });

    let settled = false;
    let stdoutBuf = "";
    let stderrBuf = "";
    let initDone = false;

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupChildProcess(child);
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => {
      const detail = stderrBuf.trim().slice(0, 300);
      finish(new Error(`Codex app-server request timed out (${method})${detail ? `: ${detail}` : ""}`));
    }, timeoutMs);

    child.stderr?.on("data", (chunk) => {
      if (stderrBuf.length < 2000) {
        stderrBuf += chunk.toString("utf8");
      }
    });

    child.on("error", (err) => {
      finish(new Error(`Failed to start Codex app-server: ${err.message}`));
    });

    child.on("exit", (code) => {
      if (!settled) {
        const detail = stderrBuf.trim().slice(0, 300);
        finish(
          new Error(`Codex app-server exited unexpectedly (code ${code ?? "null"})${detail ? `: ${detail}` : ""}`)
        );
      }
    });

    const sendFrame = (obj) => {
      child.stdin.write(JSON.stringify(obj) + "\n");
    };

    child.stdout?.on("data", (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1 && !initDone) {
          if (msg.error) {
            finish(new Error(msg.error.message || JSON.stringify(msg.error)));
            return;
          }
          initDone = true;
          sendFrame({ method: "initialized" });
          const reqFrame = { id: 2, method };
          if (params !== undefined) reqFrame.params = params;
          sendFrame(reqFrame);
        } else if (msg.id === 2) {
          if (msg.error) {
            finish(new Error(msg.error.message || JSON.stringify(msg.error)));
          } else {
            finish(null, msg.result);
          }
          return;
        }
      }
    });

    sendFrame({
      id: 1,
      method: "initialize",
      params: {
        clientInfo: { name: "antigravity-codex-orchestrator", version: "0.1.0" },
        capabilities: { experimentalApi: true }
      }
    });
  });
}

function normalizeWindow(win) {
  if (!win || typeof win !== "object") return null;
  const rawUsed = Number(win.usedPercent);
  const usedPercent = Number.isFinite(rawUsed) ? Math.max(0, Math.min(100, rawUsed)) : 0;
  const remainingPercent = Math.max(0, Math.min(100, 100 - usedPercent));
  const rawMins = win.windowDurationMins === null || win.windowDurationMins === undefined ? NaN : Number(win.windowDurationMins);
  const windowDurationMins = Number.isFinite(rawMins) ? rawMins : null;
  const rawResets = win.resetsAt === null || win.resetsAt === undefined ? NaN : Number(win.resetsAt);
  const resetsAt = Number.isFinite(rawResets) ? rawResets : null;
  return {
    usedPercent,
    remainingPercent,
    windowDurationMins,
    resetsAt
  };
}

/**
 * Normalize raw `account/rateLimits/read` payload while stripping sensitive fields such as `accountId`.
 * @param {any} raw
 */
export function normalizeUsageSnapshot(raw) {
  const bucket = raw?.rateLimitsByLimitId?.codex ?? raw?.rateLimits ?? {};
  const primary = normalizeWindow(bucket?.primary);
  const secondary = normalizeWindow(bucket?.secondary);
  const windows = [primary, secondary].filter(Boolean);

  const fiveHour =
    windows.find((w) => w.windowDurationMins !== null && w.windowDurationMins <= 600) ??
    (primary && (primary.windowDurationMins === null || primary.windowDurationMins < 1440) ? primary : null);

  const weekly =
    windows.find((w) => w !== fiveHour && w.windowDurationMins !== null && w.windowDurationMins >= 1440) ??
    (secondary && secondary !== fiveHour ? secondary : null);

  const rawCredits = raw?.rateLimitResetCredits;
  const parsedCount = Number(rawCredits?.availableCount);
  const availableCount = Number.isFinite(parsedCount) ? Math.max(0, Math.trunc(parsedCount)) : 0;

  let credits = null;
  if (Array.isArray(rawCredits?.credits)) {
    credits = rawCredits.credits
      .filter((c) => c && typeof c === "object" && (!c.status || c.status === "available"))
      .map((c) => {
        const granted = Number(c.grantedAt);
        const expires = c.expiresAt === null || c.expiresAt === undefined ? NaN : Number(c.expiresAt);
        return {
          id: String(c.id ?? ""),
          title: c.title ? String(c.title) : "重置卡",
          description: c.description ? String(c.description) : "",
          status: c.status ? String(c.status) : "available",
          resetType: c.resetType ? String(c.resetType) : "codexRateLimits",
          grantedAt: Number.isFinite(granted) ? granted : null,
          expiresAt: Number.isFinite(expires) ? expires : null
        };
      })
      .sort((a, b) => (a.expiresAt ?? Number.MAX_SAFE_INTEGER) - (b.expiresAt ?? Number.MAX_SAFE_INTEGER));
  }

  return {
    ordinaryUsageAllowed: typeof raw?.ordinaryUsageAllowed === "boolean" ? raw.ordinaryUsageAllowed : null,
    planType: bucket?.planType ? String(bucket.planType) : null,
    rateLimitReachedType: bucket?.rateLimitReachedType ? String(bucket.rateLimitReachedType) : null,
    fiveHour,
    weekly,
    resetCredits: {
      availableCount,
      credits
    }
  };
}

/**
 * Read current Codex 5-hour / weekly rate limits and available reset credits.
 * Uses `CODEX_USAGE_MOCK_FILE` when set (for isolated tests).
 */
export async function readCodexUsage({ timeoutMs = 15000 } = {}) {
  const mockFile = process.env.CODEX_USAGE_MOCK_FILE;
  if (mockFile) {
    const raw = JSON.parse(fs.readFileSync(mockFile, "utf8"));
    return normalizeUsageSnapshot(raw);
  }
  const raw = await callAppServerRpc(
    "account/rateLimits/read",
    { excludeResetCreditDetails: false },
    { timeoutMs }
  );
  return normalizeUsageSnapshot(raw);
}

function consumeMockResetCredit(mockFile, { creditId, idempotencyKey }) {
  const raw = JSON.parse(fs.readFileSync(mockFile, "utf8"));
  raw.__consumedKeys = Array.isArray(raw.__consumedKeys) ? raw.__consumedKeys : [];
  if (raw.__consumedKeys.includes(idempotencyKey)) {
    return { outcome: "alreadyRedeemed" };
  }

  const summary = raw.rateLimitResetCredits || { availableCount: 0, credits: null };
  const availCount = Number(summary.availableCount ?? 0);
  if (availCount <= 0 || (Array.isArray(summary.credits) && summary.credits.length === 0)) {
    return { outcome: "noCredit" };
  }

  if (creditId && Array.isArray(summary.credits) && !summary.credits.some((c) => c.id === creditId && (!c.status || c.status === "available"))) {
    return { outcome: "noCredit" };
  }

  const bucket = raw.rateLimitsByLimitId?.codex ?? raw.rateLimits;
  const primaryUsed = Number(bucket?.primary?.usedPercent ?? 0);
  const secondaryUsed = Number(bucket?.secondary?.usedPercent ?? 0);
  if (primaryUsed <= 0 && secondaryUsed <= 0 && raw.ordinaryUsageAllowed !== false) {
    return { outcome: "nothingToReset" };
  }

  raw.__consumedKeys.push(idempotencyKey);
  raw.ordinaryUsageAllowed = true;

  for (const snap of [raw.rateLimits, raw.rateLimitsByLimitId?.codex].filter(Boolean)) {
    if (snap.primary) snap.primary.usedPercent = 0;
    if (snap.secondary) snap.secondary.usedPercent = 0;
    snap.rateLimitReachedType = null;
  }

  if (Array.isArray(summary.credits)) {
    const idx = creditId
      ? summary.credits.findIndex((c) => c.id === creditId && (!c.status || c.status === "available"))
      : summary.credits.findIndex((c) => !c.status || c.status === "available");
    if (idx >= 0) {
      summary.credits.splice(idx, 1);
    }
    summary.availableCount = Math.max(0, availCount - 1);
  } else {
    summary.availableCount = Math.max(0, availCount - 1);
  }
  raw.rateLimitResetCredits = summary;

  fs.writeFileSync(mockFile, JSON.stringify(raw, null, 2), "utf8");
  return { outcome: "reset" };
}

/**
 * Redeem an available Codex reset credit using an idempotency key.
 * In test mode (`CODEX_USAGE_MOCK_FILE`), operates purely on the local mock file.
 */
export async function consumeCodexResetCredit({
  creditId = null,
  idempotencyKey = crypto.randomUUID(),
  timeoutMs = 20000
} = {}) {
  if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
    throw new Error("idempotencyKey must be a non-empty string");
  }
  const cleanKey = idempotencyKey.trim();
  const cleanCreditId = typeof creditId === "string" && creditId.trim() ? creditId.trim() : null;

  const mockFile = process.env.CODEX_USAGE_MOCK_FILE;
  if (mockFile) {
    return consumeMockResetCredit(mockFile, { creditId: cleanCreditId, idempotencyKey: cleanKey });
  }

  const params = cleanCreditId
    ? { creditId: cleanCreditId, idempotencyKey: cleanKey }
    : { idempotencyKey: cleanKey };
  return callAppServerRpc("account/rateLimitResetCredit/consume", params, { timeoutMs });
}
