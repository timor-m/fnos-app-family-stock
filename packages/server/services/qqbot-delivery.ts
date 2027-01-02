import { QQBot } from "@tencent-connect/qqbot-nodejs";
import { createError } from "h3";
import { decryptAiSecret } from "./ai-secret.service.ts";
import type { PushDigest } from "./push-notification.helpers.ts";

export type Scope = "c2c" | "group";
export type Binding = { scope: Scope; targetId: string; boundAt: number };
export type Config = { appId: string; appSecret: string; scope: Scope; environment: "sandbox" | "production" };
export type QQDestination = { config: Config; target: Binding };

export function createQQBot({ appId, appSecret, environment }: Config) {
  return new QQBot({
    appId,
    appSecret,
    markdownSupport: false,
    reconnect: { maxAttempts: 0 },
    ...(environment === "sandbox" ? { baseUrl: "https://sandbox.api.sgroup.qq.com" } : {}),
  });
}

export function readQQDestination(encrypted?: string): QQDestination {
  try {
    const { config, target } = JSON.parse(decryptAiSecret(encrypted || ""));
    if (
      config.appId &&
      config.appSecret &&
      ["sandbox", "production"].includes(config.environment) &&
      ["c2c", "group"].includes(config.scope) &&
      target.scope === config.scope &&
      target.targetId
    )
      return { config, target };
  } catch {
    /* Reconnection is required after a restore without the original key. */
  }
  throw createError({ statusCode: 400, statusMessage: "请重新连接并保存 QQ 机器人" });
}

export function qqSummary(encrypted?: string) {
  if (!encrypted) return null;
  try {
    const { config, target } = readQQDestination(encrypted);
    return {
      scope: target.scope,
      environment: config.environment,
      appIdSuffix: config.appId.slice(-4),
      boundAt: target.boundAt,
    };
  } catch {
    return null;
  }
}

export async function sendQQDigest(encrypted: string, digest: PushDigest) {
  const { config, target } = readQQDestination(encrypted);
  const bot = createQQBot(config);
  try {
    // Only counts may leave the household in a group notification.
    const body = target.scope === "group" ? digest.title : digest.text;
    const chars = Array.from(body);
    const content = chars.length > 600 ? chars.slice(0, 580).join("") + "…\n打开家藏查看全部提醒" : body;
    await bot.sendText({ scope: target.scope, targetId: target.targetId }, content);
  } catch (err) {
    const { bizCode, httpStatus } = (err || {}) as { bizCode?: number; httpStatus?: number };
    const code = Number.isInteger(bizCode) ? bizCode : Number.isInteger(httpStatus) ? httpStatus : null;
    throw new Error(
      code ? "QQ 发送失败（" + code + "），请检查机器人权限及额度" : "QQ 发送失败，请检查网络或重新连接",
    );
  } finally {
    bot.stop();
  }
}
