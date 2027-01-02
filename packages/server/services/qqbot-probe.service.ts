import { getDatabase } from "../database/client.ts";
import { scanCredentials } from "./qqbot-scan.ts";
import type { QQBot } from "@tencent-connect/qqbot-nodejs";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, appendFile } from "node:fs/promises";
import { getAppConfig } from "../utils/runtime-config.ts";
import { encryptAiSecret, decryptAiSecret } from "./ai-secret.service.ts";
import { join } from "node:path";
import { createError } from "h3";

import { createQQBot, type Scope, type Binding, type Config, type QQDestination } from "./qqbot-delivery.ts";
type State = {
  result: string;
  qrImage?: string;
  codeText?: string;
  expiresAt?: number;
  bound?: boolean;
  immediateRetryAt?: number;
  reason?: string;
  http?: number;
  code?: number;
};
type Stage = "immediate" | "late" | "daily";
type Action = "connect" | "bind" | "push";
class ProbeError extends Error {}

const failure = (reason: string) => new ProbeError(reason);
export function safeError(error: unknown) {
  const err = error as { httpStatus?: number; bizCode?: number };
  return {
    reason: error instanceof ProbeError ? error.message : "SDK 或网络错误",
    http: Number.isInteger(err?.httpStatus) ? err.httpStatus : undefined,
    code: Number.isInteger(err?.bizCode) ? err.bizCode : undefined,
  };
}

type BindStep = "scope" | "missing" | "mismatch" | "reply";

function matchesCode(content: string, code: string) {
  const text = content
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/^\s*<@!?[\w-]+>\s*/, "")
    .trim()
    .replace(/^\/?绑定(?:码)?\s*:?\s*/, "");
  return text.toLowerCase() === code.toLowerCase();
}

export function bind(
  bot: QQBot,
  scope: Scope,
  code: string,
  timeout = 300000,
  signal?: AbortSignal,
  onStep: (step: BindStep) => void = () => {},
) {
  return new Promise<Binding>((resolve, reject) => {
    let claimed = false;
    let received = false;
    const stop = () => {
      claimed = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      stop();
      reject(failure("绑定已取消"));
    };
    let timer = setTimeout(() => {
      stop();
      reject(
        failure(
          received
            ? "绑定码已过期，请重新生成并核对会话和绑定码"
            : "绑定超时，未收到 QQ 消息，请检查接收方式和机器人使用范围",
        ),
      );
    }, timeout);
    timer.unref();
    if (signal?.aborted) return cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    bot.on("message", async (_, msg) => {
      if (claimed) return;
      received = true;
      const target = msg.replyTarget;
      if (target?.scope !== scope) return onStep("scope");
      if (!matchesCode(msg.content || "", code)) return onStep("mismatch");
      if (!target.targetId || !target.msgId) return onStep("missing");
      claimed = true;
      clearTimeout(timer);
      onStep("reply");
      timer = setTimeout(() => {
        stop();
        reject(failure("绑定码正确，但 QQ 回复超时，绑定未保存"));
      }, 20000);
      try {
        await bot.sendText(target, "家藏已收到绑定码，请返回家藏查看绑定结果。");
        resolve({ scope, targetId: target.targetId, boundAt: Date.now() });
      } catch (err) {
        const { http, code: bizCode } = safeError(err);
        reject(Object.assign(failure("绑定码正确，但 QQ 回复失败，绑定未保存"), { httpStatus: http, bizCode }));
      } finally {
        stop();
      }
    });
  });
}

export async function push(bot: QQBot, { scope, targetId }: Binding, label: string) {
  // Construct a new target so no message/event ID can leak into a proactive send.
  const kind = label === "immediate" ? "即时" : label === "late" ? "延时" : "跨日";
  await bot.sendText(
    { scope, targetId },
    "家藏 · " + kind + "推送测试\n收到这条消息，说明 QQ 机器人可以向当前会话发送提醒。",
  );
}

export function stageKey(stage: Stage, binding: Pick<Binding, "boundAt">, now = Date.now()) {
  const elapsed = now - binding.boundAt;
  const day = Math.floor(elapsed / 86400000);
  if (stage === "immediate") return stage;
  if (stage === "late" && elapsed >= 65 * 60000 && day === 0) return stage;
  if (stage === "daily" && day >= 1) return "day-" + day;
  throw failure("时间未到或测试窗口已过");
}

const immediateCooldownMs = 60_000;

// The same bot and recipient share a cooldown across sessions, admins and rebindings.
function cooldownKey(config: Config, target: Pick<Binding, "scope" | "targetId">) {
  return (
    "qqbot.immediate." +
    createHash("sha256")
      .update(JSON.stringify([config.appId, config.environment, target.scope, target.targetId]))
      .digest("hex")
  );
}
function retryAt(config: Config, target: Pick<Binding, "scope" | "targetId">) {
  const row = getDatabase()
    .prepare("SELECT value_json FROM app_settings WHERE setting_key=?")
    .get(cooldownKey(config, target)) as { value_json: string } | undefined;
  return Number(row?.value_json) || 0;
}

export function reserveImmediate(config: Config, target: Binding, now = Date.now()) {
  const until = now + immediateCooldownMs;
  // Reserve before network I/O: a timeout can still mean that QQ delivered the message.
  const result = getDatabase()
    .prepare(
      `
    INSERT INTO app_settings(setting_key,value_json) VALUES (?,?)
    ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=CURRENT_TIMESTAMP
    WHERE CAST(app_settings.value_json AS INTEGER) <= ?
  `,
    )
    .run(cooldownKey(config, target), String(until), now);
  return { allowed: result.changes === 1, until: result.changes === 1 ? until : retryAt(config, target) };
}

async function runProbe(
  owner: string,
  config: Config,
  action: Action,
  stage: Stage,
  progress: (state: State) => void,
  signal: AbortSignal,
  destination: { target?: Binding },
  scannedOpenId?: string,
) {
  const { environment, scope, appId } = config;
  const dir = join(getAppConfig().storageDir, "qqbot-probe");
  const alias = createHash("sha256")
    .update(JSON.stringify([owner, appId]))
    .digest("hex");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const prefix = join(dir, "probe-" + alias + "-" + environment + "-" + scope);
  let immediateRetryAt: number | undefined;
  let lastStep: BindStep | "waiting" | undefined;
  const report = async (result: State & { key?: string }) => {
    const line = JSON.stringify({
      at: new Date().toISOString(),
      environment,
      scope,
      action,
      stage: action === "push" ? stage : undefined,
      lastStep,
      ...result,
    });
    progress({ ...result, immediateRetryAt });
    await appendFile(prefix + ".jsonl", line + "\n", { mode: 0o600 }).catch(() => {});
  };
  signal.throwIfAborted();
  const bot = createQQBot(config);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (action === "bind") {
      const code = randomBytes(6).toString("hex");
      const expiresAt = Date.now() + 300000;
      const waiting = (result: string) => progress({ codeText: "绑定 " + code, expiresAt, result });
      const messages = {
        scope: scope === "c2c" ? "收到群消息，请改为私聊机器人" : "收到私聊消息，请在目标群中 @机器人",
        missing: "已收到指令，但缺少会话或消息标识，请重新发送文字消息",
        mismatch: "已收到 QQ 消息，但绑定码不匹配，请发送下方最新指令",
      };
      const result = bind(bot, scope, code, 300000, signal, (step) => {
        lastStep = step;
        if (step === "reply") progress({ result: "绑定码正确，正在回复 QQ…" });
        else waiting(messages[step]);
      });
      bot.on("ready", () => {
        lastStep = "waiting";
        waiting("已连接，尚未收到 QQ 消息");
      });
      const binding = await Promise.race([
        result,
        bot.start(signal).then(() => {
          throw failure("连接结束");
        }),
      ]);
      signal.throwIfAborted();
      try {
        await writeFile(prefix + ".json", encryptAiSecret(JSON.stringify(binding)), { mode: 0o600 });
      } catch {
        throw failure("已回复 QQ，但无法保存绑定，请检查存储权限");
      }
      destination.target = binding;
      immediateRetryAt = retryAt(config, binding);
      await report({ result: "绑定成功，请在 QQ 核对机器人回复", bound: true });
    } else if (action === "connect") {
      const ready = new Promise((resolve, reject) => {
        bot.on("ready", resolve);
        timer = setTimeout(() => reject(failure("网关连接超时")), 30000);
      });
      await Promise.race([
        ready,
        bot.start(signal).then(() => {
          throw failure("连接结束");
        }),
      ]);
      const previous: Binding | undefined = await readFile(prefix + ".json", "utf8")
        .then((data) => JSON.parse(decryptAiSecret(data)))
        .catch(() => undefined);
      signal.throwIfAborted();
      if (scope === "c2c" && scannedOpenId) {
        // Preserve the timestamp for a repeat scan so delayed tests keep their original time window.
        if (previous?.scope === scope && previous.targetId === scannedOpenId) {
          destination.target = previous;
        } else {
          const binding: Binding = { scope, targetId: scannedOpenId, boundAt: Date.now() };
          destination.target = binding;
          await writeFile(prefix + ".json", encryptAiSecret(JSON.stringify(binding)), { mode: 0o600 }).catch(
            () => {
              throw failure("扫码成功，但无法保存接收目标，请检查存储权限");
            },
          );
        }

        immediateRetryAt = retryAt(config, { scope, targetId: scannedOpenId });
        await report({ result: "扫码授权成功，已自动绑定扫码账号的 QQ 私聊", bound: true });
      } else {
        const bound = previous?.scope === scope && !!previous.targetId;
        if (bound) {
          destination.target = previous;
          immediateRetryAt = retryAt(config, previous);
        }
        await report({
          result: bound ? "机器人连接验证通过，已找到原绑定" : "机器人连接验证通过，请生成绑定码",
          bound,
        });
      }
    } else {
      const target = destination.target;
      if (!target?.targetId || target.scope !== scope) throw failure("请先绑定接收目标");
      const key = stageKey(stage, target);
      signal.throwIfAborted();
      if (stage === "immediate") {
        const reservation = reserveImmediate(config, target);
        immediateRetryAt = reservation.until;
        if (!reservation.allowed) throw failure("即时测试过于频繁，本次未发送，请等待倒计时结束");
      } else {
        await writeFile(prefix + "-" + target.boundAt + "-" + key + ".lock", "", {
          flag: "wx",
          mode: 0o600,
        }).catch((err) => {
          throw failure(err.code === "EEXIST" ? "已尝试过本轮发送，停止重复投递" : "无法写入发送记录");
        });
      }
      signal.throwIfAborted();
      await push(bot, target, key);
      await report({ result: "平台已受理主动请求，请核对 QQ 实收", key });
    }
    return true;
  } catch (err) {
    await report({ result: "未通过", ...safeError(err) });
    return false;
  } finally {
    clearTimeout(timer);
    bot.stop();
  }
}

type Session = {
  id: string;
  config: Config;
  target?: Binding;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  state: State;
  busy: boolean;
  verified: boolean;
  bound: boolean;
  immediateRetryAt: number;
};
const sessions = new Map<string, Session>();
function clear(owner: string) {
  const current = sessions.get(owner);
  if (!current) return;
  sessions.delete(owner);
  clearTimeout(current.timer);
  current.controller.abort();
}

export function probeRequest(owner: string, input: Record<string, unknown>, scan = scanCredentials) {
  const { action, appId, appSecret, environment, scope, id, stage } = input;
  const invalid = (statusMessage: string) => createError({ statusCode: 400, statusMessage });
  let session = sessions.get(owner);
  if (action === "connect" || action === "scan") {
    if (
      (action === "connect" &&
        (typeof appId !== "string" ||
          !/^\d{1,24}$/.test(appId) ||
          typeof appSecret !== "string" ||
          !/^\S{1,512}$/.test(appSecret))) ||
      (environment !== "sandbox" && environment !== "production") ||
      (scope !== "group" && scope !== "c2c")
    )
      throw invalid("请检查 QQ 机器人凭据和测试选项");
    clear(owner);
    const timer = setTimeout(() => clear(owner), 20 * 60000);
    timer.unref();
    session = {
      id: randomBytes(24).toString("hex"),
      config: {
        appId: action === "connect" ? String(appId) : "",
        appSecret: action === "connect" ? String(appSecret) : "",
        scope,
        environment,
      },
      controller: new AbortController(),
      timer,
      state: { result: "" },
      busy: false,
      verified: false,
      bound: false,
      immediateRetryAt: 0,
    };
    sessions.set(owner, session);
  } else if (!session || session.id !== id) throw invalid("验证会话已失效，请重新连接");
  const current = session;
  if (action === "clear") {
    clear(owner);
    return { result: "凭据已清除" };
  }
  if (action === "status")
    return {
      ...current.state,
      remainingSeconds: current.state.expiresAt
        ? Math.max(0, Math.ceil((current.state.expiresAt - Date.now()) / 1000))
        : undefined,
      immediateWaitMs: Math.max(0, current.immediateRetryAt - Date.now()),
      busy: current.busy,
      verified: current.verified,
      bound: current.bound,
    };
  if (current.busy) throw invalid("请等待当前验证结束");
  if (action !== "connect" && action !== "scan" && !current.verified) throw invalid("请先验证机器人连接");
  if (action !== "connect" && action !== "scan" && action !== "push" && action !== "bind")
    throw invalid("未知测试操作");
  if (action === "push" && stage !== "immediate" && stage !== "late" && stage !== "daily")
    throw invalid("请选择测试时间");
  if (action === "push" && !current.bound) throw invalid("请先完成绑定");
  current.busy = true;
  current.state = { result: "正在连接 QQ 开放平台…" };
  const signal = current.controller.signal;
  const progress = (state: State) => {
    if (signal.aborted) return;
    if (state.immediateRetryAt !== undefined) current.immediateRetryAt = state.immediateRetryAt;
    if (state.bound !== undefined) current.bound = state.bound;
    current.state = state;
  };
  async function execute(task: Action | "scan") {
    let openId: string | undefined;
    if (task === "scan") {
      progress({ result: "正在获取 QQ 授权二维码…" });
      try {
        const credentials = await scan(signal, (qrImage) =>
          progress({ qrImage, result: qrImage ? "请用手机 QQ 扫码并确认授权" : "二维码已过期，正在刷新…" }),
        );
        signal.throwIfAborted();
        const botId = String(credentials.appId);
        if (
          !/^\d{1,24}$/.test(botId) ||
          typeof credentials.appSecret !== "string" ||
          !/^\S{1,512}$/.test(credentials.appSecret)
        )
          throw invalid("凭据无效");
        current.config.appId = botId;
        current.config.appSecret = credentials.appSecret;
        if (
          current.config.scope === "c2c" &&
          typeof credentials.userOpenid === "string" &&
          /^[a-zA-Z0-9_-]{1,256}$/.test(credentials.userOpenid)
        )
          openId = credentials.userOpenid;
        progress({ result: "扫码授权成功，正在验证机器人连接…" });
      } catch {
        progress({ result: "扫码未完成，请重新获取二维码或切换手动配置" });
        return;
      }
    }
    const success = await runProbe(
      owner,
      current.config,
      task === "scan" ? "connect" : task,
      task === "push" ? (stage as Stage) : "immediate",
      progress,
      signal,
      current,
      openId,
    );
    if (task === "connect" || task === "scan") current.verified = success;
    if (task === "scan" && success && !current.bound && !signal.aborted) {
      progress({ result: "正在生成接收目标绑定码…" });
      await runProbe(owner, current.config, "bind", "immediate", progress, signal, current);
    }
  }
  execute(action)
    .catch(() => progress({ result: "验证失败，请检查服务或存储权限" }))
    .finally(() => {
      current.busy = false;
    });
  return { id: current.id, busy: true };
}

export function saveQQSession(owner: string, id: unknown) {
  const session = sessions.get(owner);
  if (!session || session.id !== id || session.busy || !session.verified || !session.bound || !session.target)
    throw createError({ statusCode: 400, statusMessage: "请先连接机器人并完成接收目标绑定" });
  return encryptAiSecret(JSON.stringify({ config: session.config, target: session.target }));
}

export async function testSavedQQ(owner: string, destination: QQDestination, stage: unknown) {
  if (stage !== "immediate" && stage !== "late" && stage !== "daily")
    throw createError({ statusCode: 400, statusMessage: "请选择测试时间" });
  let state: State = { result: "测试未完成" };
  await runProbe(
    owner,
    destination.config,
    "push",
    stage,
    (s) => {
      state = s;
    },
    AbortSignal.timeout(30000),
    destination,
  );
  return {
    ...state,
    verified: true,
    bound: true,
    immediateWaitMs: Math.max(0, (state.immediateRetryAt || 0) - Date.now()),
  };
}
