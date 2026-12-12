import { createError } from "h3";
import { getDatabase } from "../database/client";
import { decryptAiSecret, encryptAiSecret } from "./ai-secret.service";
import { externalBarcode, lookupApiZero } from "./barcode-provider";

type Source = "local" | "apizero" | "custom";
type Settings = { source: Source; apiKeyEncrypted?: string };
const settingKey = (uid: string) => "barcode.lookup." + uid;

function read(uid: string): Settings {
  const row = getDatabase().prepare("SELECT value_json FROM app_settings WHERE setting_key=?")
    .get(settingKey(uid)) as { value_json: string } | undefined;
  if (!row) return { source: process.env.STOCK_BARCODE_URL ? "custom" : "local" };
  const settings: Settings = JSON.parse(row.value_json);
  if (settings.source === "custom" && !process.env.STOCK_BARCODE_URL) settings.source = "local";
  return settings;
}

export function barcodeSettings(uid: string) {
  const settings = read(uid);
  return { source: settings.source, hasKey: Boolean(settings.apiKeyEncrypted), customAvailable: Boolean(process.env.STOCK_BARCODE_URL) };
}

function validateKey(value: unknown) {
  if (typeof value !== "string" || !/^[!-~]{1,512}$/.test(value))
    throw createError({ statusCode: 400, statusMessage: "请只填写 API Key，不要包含空格或换行" });
  return value;
}

export function saveBarcodeSettings(uid: string, input: Record<string, unknown>) {
  const { source, apiKey, removeKey } = input;
  if (source !== "local" && source !== "apizero" && !(source === "custom" && process.env.STOCK_BARCODE_URL))
    throw createError({ statusCode: 400, statusMessage: "请选择可用的商品数据源" });
  if (apiKey !== undefined && (removeKey || source !== "apizero"))
    throw createError({ statusCode: 400, statusMessage: "请检查 API Key，不要包含空格或换行" });
  const apiKeyEncrypted = removeKey === true ? undefined :
    apiKey !== undefined ? encryptAiSecret(validateKey(apiKey)) : read(uid).apiKeyEncrypted;
  getDatabase().prepare(`INSERT INTO app_settings(setting_key,value_json) VALUES (?,?)
    ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=CURRENT_TIMESTAMP`)
    .run(settingKey(uid), JSON.stringify({ source, apiKeyEncrypted }));
  return barcodeSettings(uid);
}

// Called only when the user's family has no matching product.
export async function suggestBarcode(uid: string, barcode: string) {
  const settings = read(uid);
  if (settings.source === "apizero") {
    const key = settings.apiKeyEncrypted ? decryptAiSecret(settings.apiKeyEncrypted) : "";
    return { source: settings.source, ...await lookupApiZero(barcode, key) };
  }
  return { source: settings.source, suggestion: settings.source === "custom" ? await externalBarcode(barcode) : null };
}

// A test never modifies settings or forwards balance, account details or provider error text.
export async function testBarcodeConnection(uid: string, input: Record<string, unknown>) {
  const { mode, apiKey } = input;
  if (mode !== "anonymous" && mode !== "saved" && mode !== "draft")
    throw createError({ statusCode: 400, statusMessage: "请选择测试方式" });
  const draft = mode === "draft" ? validateKey(apiKey) : "";
  try {
    if (mode === "anonymous") {
      const result = await lookupApiZero("6907992512761", "");
      if (!result.suggestion && result.notice) return { success: false, message: result.notice };
      return { success: true, message: "匿名查询接口连接成功" };
    }
    const encrypted = mode === "saved" ? read(uid).apiKeyEncrypted : undefined;
    const key = encrypted ? decryptAiSecret(encrypted) : draft;
    if (!key) return { success: false, message: "没有已保存的密钥，请重新填写" };
    const response = await fetch("https://v1.apizero.cn/api/user-info", {
      redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: "Bearer " + key },
    });
    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.code === 0 && payload.data)
      return { success: true, message: "连接成功，API Key 有效" };
    if (payload?.code === 4014) return { success: false, message: "请检查密钥的 IP 白名单是否允许本机访问" };
    if (payload?.code === 4013) return { success: false, message: "密钥已暂停，请在极数本源控制台启用" };
    if ([401,403].includes(response.status) || [4011,4015].includes(payload?.code))
      return { success: false, message: "密钥验证失败，请核对 API Key" };
    if (response.status === 429 || [4029,4030].includes(payload?.code))
      return { success: false, message: "验证次数受限，请稍后重试" };
  } catch {
    return { success: false, message: "无法连接极数本源，请检查网络后重试" };
  }
  return { success: false, message: "服务返回异常，请稍后重试" };
}
