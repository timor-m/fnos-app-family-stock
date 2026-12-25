import { createError } from "h3";
import { decryptAiSecret } from "./ai-secret.service";
import type { PushChannel, PushDigest } from "./push-notification.helpers";

export type Provider = "serverchan" | "pushplus";
export type ProviderKeys = Partial<Record<Provider, string>>;
export type ProviderInput = { providerKey?: unknown; clearProviderKey?: unknown };

export function isProvider(channel: PushChannel): channel is Provider {
  return channel === "serverchan" || channel === "pushplus";
}

export function resolveProviderKey(channel: Provider, keys: ProviderKeys = {}, input: ProviderInput = {}) {
  if (input.clearProviderKey === true) return "";
  const label = channel === "serverchan" ? "Server酱 SendKey" : "PushPlus Token";
  const invalid = () => createError({statusCode:400, statusMessage:label + " 格式无效"});
  if (input.providerKey !== undefined && typeof input.providerKey !== "string") throw invalid();
  const replacement = typeof input.providerKey === "string" ? input.providerKey.trim() : "";
  const encrypted = keys[channel];
  const key = replacement || (encrypted ? decryptAiSecret(encrypted) : "");
  if (!key) return "";
  const pattern = channel === "serverchan" ? /^(?:SCT|sctp\d+t)[a-zA-Z0-9_-]+$/ : /^[a-zA-Z0-9_-]+$/;
  if (key.length > 512 || !pattern.test(key)) throw invalid();
  return key;
}

export async function postProvider(channel: Provider, key: string, digest: PushDigest, signal: AbortSignal) {
  const server = channel === "serverchan";
  const name = server ? "Server酱" : "PushPlus";
  const uid = /^sctp(\d+)t/.exec(key)?.[1];
  const base = uid ? `https://${uid}.push.ft07.com/send` : "https://sctapi.ftqq.com";
  const title = digest.title.replace(/[\r\n]+/g, " ");
  const body = server
    ? new URLSearchParams({title, desp:digest.markdown})
    : JSON.stringify({token:key, title, content:digest.markdown, template:"markdown"});
  // Never expose the request URL, provider response text or network error to logs or clients.
  const failure = (reason:string) => createError({statusCode:502, statusMessage:name + " " + reason});
  const response = await fetch(server ? `${base}/${key}.send` : "https://www.pushplus.plus/send", {
    method:"POST", body, signal, redirect:"error",
    headers: server ? {} : {"content-type":"application/json; charset=utf-8"}
  }).catch(() => { throw failure("连接失败或请求超时"); });
  if (!response.ok) {
    await response.body?.cancel().catch(()=>{});
    throw failure(`服务返回 HTTP ${response.status}`);
  }
  const result = await response.json().catch(() => null);
  const code = result?.code;
  if (typeof code !== "number" || !Number.isInteger(code)) throw failure("返回了无效的响应");
  if (code !== (server ? 0 : 200)) throw failure(`拒绝推送（错误码 ${code}），请检查密钥和发送额度`);
  return {statusCode:response.status};
}
