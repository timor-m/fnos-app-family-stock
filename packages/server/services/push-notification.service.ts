import {qqSummary,readQQDestination,sendQQDigest} from "./qqbot-delivery.ts";
import {saveQQSession,testSavedQQ} from "./qqbot-probe.service.ts";
import {pushGroupRows} from "./replenishment.service";
import { isProvider, postProvider, resolveProviderKey, type ProviderInput, type ProviderKeys } from "./push-provider";
import {locationPathSql} from './location-tree.service';
import {pendingMaintenancePushes,markMaintenancePushesSent} from './maintenance.service';
import {pendingWarrantyPushes,markWarrantyPushesSent} from "./asset.service";
import {subscriptionReminders} from "./subscription.service";
import {maintenanceOperation} from "./data-maintenance";
import {getMedicineSummary,medicineAvailableStock} from "./medicine-summary.service";
import { createError } from "h3";
import { getDatabase } from "../database/client";
import { writeLog } from "../utils/logger";
import { decryptAiSecret, encryptAiSecret } from "./ai-secret.service";
import {
  buildPushPayload,
  computeSchedulePeriodKey,
  maskWebhookUrl,
  type DigestExpiringRow,
  type DigestLowStockRow,
  type PushChannel,
  type PushDigest,
  type PushSchedule
} from "./push-notification.helpers";

export { buildPushPayload, computeSchedulePeriodKey, maskWebhookUrl };
export type { PushChannel, PushDigest, PushSchedule };

export type PushSettingsView = {
  enabled: boolean;
  channel: PushChannel;
  qqbot: ReturnType<typeof qqSummary>;
  serverchanConfigured: boolean;
  pushplusConfigured: boolean;
  webhookConfigured: boolean;
  webhookUrlMask: string;
  ntfyServerUrl: string;
  ntfyTopic: string;
  ntfyTokenConfigured: boolean;
  ntfyConfigured: boolean;
  schedule: PushSchedule;
  weekday: number;
  sendHour: number;
  expiringDays: number;
  familyIds: string[];
  includeLowStock: boolean;
  onlyWhenNonEmpty: boolean;
  lastSentAt: string | null;
  lastStatus: "idle" | "sent" | "skipped" | "failed";
  lastMessage: string | null;
};

type StoredPushSettings = {
  enabled?: boolean;
  channel?: PushChannel;
  qqbotEncrypted?:string;
  providerKeys?: ProviderKeys;
  webhookUrlEncrypted?: string;
  ntfyServerUrl?: string;
  ntfyTopic?: string;
  ntfyTokenEncrypted?: string;
  schedule?: PushSchedule;
  weekday?: number;
  sendHour?: number;
  expiringDays?: number;
  familyIds?: string[];
  includeLowStock?: boolean;
  onlyWhenNonEmpty?: boolean;
  lastSentAt?: string | null;
  lastPeriodKey?: string | null;
  lastStatus?: "idle" | "sent" | "skipped" | "failed";
  lastMessage?: string | null;
};

const settingKey = "push_notification_settings";
const validChannels = new Set<PushChannel>(["wecom", "feishu", "dingtalk", "bark", "webhook", "ntfy", "serverchan", "pushplus","qqbot"]);
const validSchedules = new Set<PushSchedule>(["weekly", "daily"]);

function parseStoredSettings(): StoredPushSettings {
  const row = getDatabase().prepare(`
    SELECT value_json AS valueJson
    FROM app_settings
    WHERE setting_key = ?
  `).get(settingKey) as { valueJson: string } | undefined;
  if (!row) return {};
  try {
    return JSON.parse(row.valueJson) as StoredPushSettings;
  } catch {
    return {};
  }
}

function saveStoredSettings(next: StoredPushSettings) {
  getDatabase().prepare(`
    INSERT INTO app_settings (setting_key, value_json, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(setting_key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(settingKey, JSON.stringify(next));
}

function normalizeChannel(value: unknown): PushChannel {
  return typeof value === "string" && validChannels.has(value as PushChannel)
    ? (value as PushChannel)
    : "wecom";
}

function normalizeSchedule(value: unknown): PushSchedule {
  return typeof value === "string" && validSchedules.has(value as PushSchedule)
    ? (value as PushSchedule)
    : "weekly";
}

function clampInteger(value: unknown, fallback: number, min: number, max: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function normalizeFamilyIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()))];
}

function decryptWebhookUrl(encrypted: string | undefined) {
  if (!encrypted) return "";
  try {
    return decryptAiSecret(encrypted);
  } catch {
    return "";
  }
}

function validateWebhookUrl(raw: string) {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw createError({ statusCode: 400, statusMessage: "推送地址格式无效，请输入完整的 http/https URL" });
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw createError({ statusCode: 400, statusMessage: "推送地址仅支持 http 或 https 协议" });
  }
  return parsed.toString();
}

function resolveNtfySettings(stored: StoredPushSettings, input: Record<string, unknown> = {}) {
  const serverUrl = input.ntfyServerUrl ?? stored.ntfyServerUrl ?? 'https://ntfy.sh/';
  const topic = input.ntfyTopic ?? stored.ntfyTopic ?? '';
  if (typeof serverUrl !== 'string' || typeof topic !== 'string') throw createError({ statusCode: 400, statusMessage: '请填写有效的 ntfy 服务地址和 Topic' });
  const url = new URL(validateWebhookUrl(serverUrl.trim()));
  if (url.username || url.password || url.search || url.hash) throw createError({ statusCode: 400, statusMessage: 'ntfy 服务地址不能包含账号、密码、查询参数或片段' });
  url.pathname = url.pathname.replace(/\/*$/, '/');
  const normalizedTopic = topic.trim();
  if (normalizedTopic && !/^[A-Za-z0-9_-]{1,64}$/.test(normalizedTopic)) throw createError({ statusCode: 400, statusMessage: 'ntfy Topic 只能包含 1–64 位字母、数字、下划线或连字符' });
  if (input.ntfyToken !== undefined && typeof input.ntfyToken !== 'string') throw createError({ statusCode: 400, statusMessage: 'ntfy Token 格式无效' });
  const newToken = typeof input.ntfyToken === 'string' ? input.ntfyToken.trim() : '';
  if (newToken && !/^[\x21-\x7e]{1,4096}$/.test(newToken)) throw createError({ statusCode: 400, statusMessage: 'ntfy Token 格式无效' });
  // Reusing a saved token for a different server would disclose it to that server.
  if (stored.ntfyTokenEncrypted && stored.ntfyServerUrl !== url.toString() && !newToken && input.clearNtfyToken !== true) {
    throw createError({ statusCode: 400, statusMessage: '更换 ntfy 服务地址后，请重新填写 Token 或勾选清除 Token' });
  }
  const token = input.clearNtfyToken === true ? '' : newToken || (stored.ntfyTokenEncrypted ? decryptAiSecret(stored.ntfyTokenEncrypted) : '');
  return { serverUrl: url.toString(), topic: normalizedTopic, token };
}

export function getPushSettings(): PushSettingsView {
  const stored = parseStoredSettings();
  const decryptedUrl = decryptWebhookUrl(stored.webhookUrlEncrypted);
  return {
    enabled: Boolean(stored.enabled),
    channel: normalizeChannel(stored.channel),
    qqbot:qqSummary(stored.qqbotEncrypted),
    serverchanConfigured: Boolean(stored.providerKeys?.serverchan),
    pushplusConfigured: Boolean(stored.providerKeys?.pushplus),
    webhookConfigured: Boolean(decryptedUrl),
    webhookUrlMask: maskWebhookUrl(decryptedUrl),
    ntfyServerUrl: stored.ntfyServerUrl || 'https://ntfy.sh/',
    ntfyTopic: stored.ntfyTopic || '',
    ntfyTokenConfigured: Boolean(stored.ntfyTokenEncrypted),
    ntfyConfigured: Boolean(stored.ntfyServerUrl && stored.ntfyTopic),
    schedule: normalizeSchedule(stored.schedule),
    weekday: clampInteger(stored.weekday, 1, 0, 6),
    sendHour: clampInteger(stored.sendHour, 9, 0, 23),
    expiringDays: clampInteger(stored.expiringDays, 14, 1, 90),
    familyIds: normalizeFamilyIds(stored.familyIds),
    includeLowStock: stored.includeLowStock !== false,
    onlyWhenNonEmpty: stored.onlyWhenNonEmpty !== false,
    lastSentAt: stored.lastSentAt || null,
    lastStatus: stored.lastStatus || "idle",
    lastMessage: stored.lastMessage || null
  };
}

export function testStoredQQ(owner:string,stage:unknown) {
  return testSavedQQ(owner,readQQDestination(parseStoredSettings().qqbotEncrypted),stage);
}

export function updatePushSettings(body: Record<string, unknown>,owner=""): PushSettingsView {
  if (digestSending) throw createError({statusCode:409,statusMessage:"正在推送，请稍后再保存"});
  const current = parseStoredSettings();
  const next: StoredPushSettings = {
    ...current,
    enabled: Boolean(body.enabled),
    channel: normalizeChannel(body.channel ?? current.channel),
    schedule: normalizeSchedule(body.schedule ?? current.schedule),
    weekday: clampInteger(body.weekday ?? current.weekday, 1, 0, 6),
    sendHour: clampInteger(body.sendHour ?? current.sendHour, 9, 0, 23),
    expiringDays: clampInteger(body.expiringDays ?? current.expiringDays, 14, 1, 90),
    familyIds: body.familyIds !== undefined ? normalizeFamilyIds(body.familyIds) : normalizeFamilyIds(current.familyIds),
    includeLowStock: body.includeLowStock !== undefined ? Boolean(body.includeLowStock) : current.includeLowStock !== false,
    onlyWhenNonEmpty: body.onlyWhenNonEmpty !== undefined ? Boolean(body.onlyWhenNonEmpty) : current.onlyWhenNonEmpty !== false
  };

  if (body.clearWebhookUrl === true) {
    next.webhookUrlEncrypted = "";
  } else if (typeof body.webhookUrl === "string" && body.webhookUrl.trim()) {
    const validated = validateWebhookUrl(body.webhookUrl.trim());
    next.webhookUrlEncrypted = encryptAiSecret(validated);
  }

  if (next.channel==="qqbot") {
    if(body.clearQQ===true) {
      next.qqbotEncrypted="";
      next.enabled=false;
    } else {
      if(body.qqSession!==undefined) next.qqbotEncrypted=saveQQSession(owner,body.qqSession);
      readQQDestination(next.qqbotEncrypted);
    }
    if(current.channel!=="qqbot" || current.qqbotEncrypted!==next.qqbotEncrypted){
      // Keep the delivery period across reauthorization to avoid a second scheduled digest.
      next.lastStatus="idle";
      next.lastSentAt=null;
      next.lastMessage=null;
    }
  } else if (next.channel && isProvider(next.channel)) {
    const key = resolveProviderKey(next.channel, current.providerKeys, body);
    if (next.enabled && !key) throw createError({statusCode:400,statusMessage:"启用推送前请填写渠道密钥"});
    if (body.clearProviderKey === true || (typeof body.providerKey === "string" && body.providerKey.trim())) {
      next.providerKeys = {...current.providerKeys, [next.channel]: key ? encryptAiSecret(key) : ""};
    }
  } else if (next.channel === 'ntfy') {
    const ntfy = resolveNtfySettings(current, body);
    next.ntfyServerUrl = ntfy.serverUrl;
    next.ntfyTopic = ntfy.topic;
    if (body.clearNtfyToken === true) next.ntfyTokenEncrypted = '';
    else if (typeof body.ntfyToken === 'string' && body.ntfyToken.trim()) next.ntfyTokenEncrypted = encryptAiSecret(ntfy.token);
    if (next.enabled && !ntfy.topic) throw createError({ statusCode: 400, statusMessage: '启用 ntfy 推送前请先填写 Topic' });
  } else if (next.enabled && !next.webhookUrlEncrypted) {
    throw createError({
      statusCode: 400,
      statusMessage: "启用推送前请先填写 Webhook 地址"
    });
  }

  saveStoredSettings(next);
  return getPushSettings();
}

function formatQty(value: number) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(9)));
}

function formatPlace(locationName: string, storagePlaceName: string | null) {
  return storagePlaceName ? `${locationName}·${storagePlaceName}` : locationName;
}

export function buildPushDigest(expiringDays = 14, includeLowStock = true, familyIds: string[] = []): PushDigest {
  const db = getDatabase();
  const days = clampInteger(expiringDays, 14, 1, 90);
  const scopedFamilyIds = normalizeFamilyIds(familyIds);
  const familyFilterSql = scopedFamilyIds.length
    ? `AND p.family_id IN (${scopedFamilyIds.map(() => "?").join(", ")})`
    : "";
  const expiringRows = (db.prepare(`
    SELECT
      b.id AS batchId, c.system_key AS categoryKey,
      f.name AS familyName,
      ${locationPathSql('l')} AS locationName,
      NULL AS storagePlaceName,
      p.name AS name,
      b.current_quantity AS quantity,
      b.unit AS unit,
      b.expiration_date AS expirationDate,
      CAST(julianday(date(b.expiration_date)) - julianday(date('now', 'localtime')) AS INTEGER) AS daysRemaining
    FROM inventory_batches b
    JOIN products p ON p.id = b.product_id
    JOIN families f ON f.id = p.family_id
    JOIN category_templates c ON c.id=p.category_id
    JOIN locations l ON l.id = b.location_id

    WHERE p.deleted_at IS NULL
      AND b.status = 'active'
      AND b.current_quantity > 0
      AND (b.expiration_date IS NOT NULL OR c.system_key='medicine')
      ${familyFilterSql}
      AND (c.system_key='medicine' OR CAST(julianday(date(b.expiration_date)) - julianday(date('now', 'localtime')) AS INTEGER) <= ?)
    ORDER BY daysRemaining ASC, b.expiration_date ASC
  `).all(...scopedFamilyIds, days) as Array<DigestExpiringRow & {batchId:string;categoryKey:string}>).flatMap(row=>{
    const {batchId,categoryKey,...result}=row;
    if(categoryKey!=='medicine')return [result];
    const summary=getMedicineSummary(batchId,row.expirationDate);
    const expiry=summary.configured?summary.earliestExpiry:row.expirationDate;
    if(!expiry)return [];
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
    const remaining=Math.round((Date.parse(expiry)-Date.parse(today))/86400000);
    return remaining<=days?[{...result,expirationDate:expiry,daysRemaining:remaining}]:[];
  }).sort((a,b)=>a.daysRemaining-b.daysRemaining).slice(0,30);

  const expired = expiringRows.filter((row) => Number(row.daysRemaining) < 0);
  const expiring = expiringRows.filter((row) => Number(row.daysRemaining) >= 0);

  const lowStock = includeLowStock
    ? (db.prepare(`
        SELECT
          p.id AS productId,p.category_id AS categoryId,
          f.name AS familyName,
          p.name AS name,
          COALESCE(SUM(CASE WHEN b.status = 'active' THEN b.current_quantity ELSE 0 END), 0) AS quantity,
          p.low_stock_threshold AS threshold,
          p.default_unit AS unit
        FROM products p
        JOIN families f ON f.id = p.family_id
        LEFT JOIN inventory_batches b ON b.product_id = p.id
        WHERE p.deleted_at IS NULL
          AND p.low_stock_threshold IS NOT NULL
          ${familyFilterSql}
        GROUP BY p.id
        ORDER BY quantity ASC, p.name
      `).all(...scopedFamilyIds) as Array<DigestLowStockRow & {productId:string;categoryId:string}>).map(row=>{
      const {productId,categoryId,...result}=row;
      return {...result,quantity:categoryId==='category-medicine'?medicineAvailableStock(productId):row.quantity};
    }).filter(row=>row.quantity<=row.threshold).concat(pushGroupRows(scopedFamilyIds)).sort((a,b)=>a.quantity-b.quantity).slice(0,20)
    : [];

  const subscriptions=subscriptionReminders(scopedFamilyIds,days);
  const warranties=pendingWarrantyPushes(scopedFamilyIds);
  const maintenance=pendingMaintenancePushes(scopedFamilyIds);
  const totalCount = expired.length + expiring.length + lowStock.length + subscriptions.length + warranties.length + maintenance.length;
  const title = totalCount
    ? `家藏提醒：${expired.length} 已过期 / ${expiring.length} 临期 / ${lowStock.length} 低库存${subscriptions.length?` / ${subscriptions.length} 待续费`:""}${warranties.length?` / ${warranties.length} 保修到期`:""}${maintenance.length?` / ${maintenance.length} 待维护`:""}`
    : "家藏提醒：当前库存状态良好";

  const lines: string[] = [];
  if (expired.length) {
    lines.push(`【已过期（${expired.length}）】`);
    for (const item of expired.slice(0, 8)) {
      lines.push(
        `- ${item.name}（${formatQty(Number(item.quantity))}${item.unit}，${item.familyName}/${formatPlace(item.locationName, item.storagePlaceName)}）已过期 ${Math.abs(Number(item.daysRemaining))} 天`
      );
    }
  }
  if (expiring.length) {
    lines.push(`【${days} 天内临期（${expiring.length}）】`);
    for (const item of expiring.slice(0, 8)) {
      const remaining = Number(item.daysRemaining) === 0 ? "今天到期" : `剩 ${item.daysRemaining} 天`;
      lines.push(
        `- ${item.name}（${formatQty(Number(item.quantity))}${item.unit}，${item.familyName}/${formatPlace(item.locationName, item.storagePlaceName)}）${remaining}（${item.expirationDate}）`
      );
    }
  }
  if (lowStock.length) {
    lines.push(`【低库存待补货（${lowStock.length}）】`);
    for (const item of lowStock.slice(0, 8)) {
      lines.push(
        `- ${item.name}（${item.familyName}）：当前 ${formatQty(Number(item.quantity))}${item.unit} / 阈值 ${formatQty(Number(item.threshold))}${item.unit}`
      );
    }
  }
  if(subscriptions.length){
    lines.push(`【订阅 / 会员续费（${subscriptions.length}）】`);
    for(const item of subscriptions.slice(0,8))lines.push(`- ${item.name}（${item.familyName}）：${item.isTrial?'试用后每期 ':''}${item.currency} ${(item.amountCents/100).toFixed(2)}，${item.nextPaymentDate}${item.isTrial?' 试用结束':''}${item.autoRenew?' · 自动续费':''} ${item.daysRemaining<0?`已逾期 ${Math.abs(item.daysRemaining)} 天`:item.daysRemaining===0?'今天付费':`剩 ${item.daysRemaining} 天`}`);
  }
  if(warranties.length){lines.push(`【30天内保修到期（${warranties.length}）】`);for(const item of warranties)lines.push(`- ${item.name}${item.deviceNumber?' '+item.deviceNumber:''}（${item.familyName}/${item.locationName}）：${item.warrantyUntil} 保修截止`);}
  if(maintenance.length){lines.push(`【设备维护（${maintenance.length}）】`);for(const item of maintenance)lines.push(`- ${item.productName} ${item.deviceNumber}（${item.familyName}/${item.locationName}）：${item.name}，${item.nextDue}${item.daysRemaining<0?' 已逾期':' 到期'}`);}
  if (!lines.length) {
    lines.push(`未来 ${days} 天内暂无临期物品、待续费订阅或低库存商品。`);
  }

  const text = `${title}\n${lines.join("\n")}`;
  const markdown = `### ${title}\n${lines.join("\n")}`;

  return {
    generatedAt: new Date().toISOString(),
    expiringDays: days,
    expiredCount: expired.length,
    expiringCount: expiring.length,
    lowStockCount: lowStock.length,
    totalCount,
    subscriptionCount:subscriptions.length,
    subscriptions,
    warranties,warrantyCount:warranties.length,maintenance,maintenanceCount:maintenance.length,
    title,
    markdown,
    text,
    expired,
    expiring,
    lowStock
  };
}

async function postPushMessage(channel: PushChannel, destination: string, digest: PushDigest, ntfy?: ReturnType<typeof resolveNtfySettings>) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    if(channel==="qqbot")return await sendQQDigest(destination,digest);
    if (isProvider(channel)) return await postProvider(channel, destination, digest, controller.signal);
    const response = await fetch(destination, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", ...(ntfy?.token ? { Authorization: `Bearer ${ntfy.token}` } : {}) },
      body: JSON.stringify(buildPushPayload(channel, digest, ntfy?.topic)),
      ...(ntfy ? { redirect: 'error' as const } : {}),
      signal: controller.signal
    });
    if (!response.ok) {
      if (ntfy) { await response.body?.cancel(); throw new Error(`ntfy 服务返回 HTTP ${response.status}`); }
      const bodyText = await response.text().catch(() => "");
      throw new Error(`HTTP ${response.status}${bodyText ? `: ${bodyText.slice(0, 120)}` : ""}`);
    }
    return { statusCode: response.status };
  } catch (error) {
    if (ntfy) throw new Error(error instanceof Error && /^ntfy 服务返回 HTTP \d{3}$/.test(error.message) ? error.message : '无法连接 ntfy 服务或请求超时');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function testPushNotification(override?: ProviderInput & {
  channel?: unknown;
  webhookUrl?: unknown;
  ntfyServerUrl?: unknown;
  ntfyTopic?: unknown;
  ntfyToken?: unknown;
  clearNtfyToken?: unknown;
  expiringDays?: unknown;
  includeLowStock?: unknown;
  familyIds?: unknown;
}) {
  const stored = parseStoredSettings();
  const channel = normalizeChannel(override?.channel ?? stored.channel);
  if(channel==="qqbot"){
    const result=await testStoredQQ("saved","immediate");
    if(result.reason)throw createError({statusCode:400,statusMessage:result.reason});
    return {ok:true,channel,title:result.result};
  }
  const ntfy = channel === 'ntfy' ? resolveNtfySettings(stored, override) : undefined;
  const destination = isProvider(channel) ? resolveProviderKey(channel, stored.providerKeys, override) :
    ntfy ? ntfy.serverUrl : typeof override?.webhookUrl === "string" && override.webhookUrl.trim()
      ? validateWebhookUrl(override.webhookUrl.trim())
      : decryptWebhookUrl(stored.webhookUrlEncrypted);

  if (!destination) {
    if (isProvider(channel)) throw createError({statusCode:400,statusMessage:"请先填写渠道密钥"});
    throw createError({ statusCode: 400, statusMessage: "请先填写并保存推送 Webhook 地址" });
  }
  if (ntfy && !ntfy.topic) throw createError({ statusCode: 400, statusMessage: '请先填写 ntfy Topic' });

  const expiringDays = clampInteger(override?.expiringDays ?? stored.expiringDays, 14, 1, 90);
  const includeLowStock = override?.includeLowStock !== undefined
    ? Boolean(override.includeLowStock)
    : stored.includeLowStock !== false;
  const familyIds = override?.familyIds !== undefined
    ? normalizeFamilyIds(override.familyIds)
    : normalizeFamilyIds(stored.familyIds);
  const digest = buildPushDigest(expiringDays, includeLowStock, familyIds);
  const testDigest: PushDigest = {
    ...digest,
    title: `【测试】${digest.title}`,
    text: `【测试推送】${digest.text}`,
    markdown: `### 【测试】${digest.title}\n${digest.text.split("\n").slice(1).join("\n")}`
  };

  await postPushMessage(channel, destination, testDigest, ntfy);
  return {
    ok: true,
    channel,
    title: testDigest.title,
    summary: {
      expiredCount: digest.expiredCount,
      expiringCount: digest.expiringCount,
      subscriptionCount: digest.subscriptionCount,
      lowStockCount: digest.lowStockCount
    }
  };
}

async function sendPushDigest(options: { scheduled?: boolean; periodKey?: string } = {}) {
  const stored = parseStoredSettings();
  const channel = normalizeChannel(stored.channel);
  const ntfy = channel === 'ntfy' ? resolveNtfySettings(stored) : undefined;
  const destination = channel==="qqbot" ? stored.qqbotEncrypted : isProvider(channel) ? resolveProviderKey(channel, stored.providerKeys)
    : ntfy ? ntfy.serverUrl : decryptWebhookUrl(stored.webhookUrlEncrypted);
  if (!destination) {
    if(channel==="qqbot")throw createError({statusCode:400,statusMessage:"请先保存 QQ 机器人配置"});
    if (isProvider(channel)) throw createError({statusCode:400,statusMessage:"请先保存渠道密钥"});
    throw createError({ statusCode: 400, statusMessage: "尚未配置推送 Webhook 地址" });
  }
  if (ntfy && !ntfy.topic) throw createError({ statusCode: 400, statusMessage: '尚未配置 ntfy Topic' });

  const expiringDays = clampInteger(stored.expiringDays, 14, 1, 90);
  const includeLowStock = stored.includeLowStock !== false;
  const onlyWhenNonEmpty = stored.onlyWhenNonEmpty !== false;
  const familyIds = normalizeFamilyIds(stored.familyIds);
  const digest = buildPushDigest(expiringDays, includeLowStock, familyIds);

  if (options.scheduled && onlyWhenNonEmpty && digest.totalCount === 0) {
    saveStoredSettings({
      ...stored,
      lastSentAt: new Date().toISOString(),
      lastPeriodKey: options.periodKey ?? stored.lastPeriodKey ?? null,
      lastStatus: "skipped",
      lastMessage: "当前无临期或低库存商品，已跳过推送"
    });
    return { sent: false, skipped: true, digest };
  }

  try {
    await postPushMessage(channel, destination, digest, ntfy);
    markWarrantyPushesSent(digest.warranties||[]);
    markMaintenancePushesSent(digest.maintenance||[]);
    saveStoredSettings({
      ...stored,
      lastSentAt: new Date().toISOString(),
      lastPeriodKey: options.periodKey ?? stored.lastPeriodKey ?? null,
      lastStatus: "sent",
      lastMessage: digest.title
    });
    return { sent: true, skipped: false, digest };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    saveStoredSettings({
      ...stored,
      lastSentAt: new Date().toISOString(),
      ...(channel==="qqbot" && options.periodKey ? {lastPeriodKey:options.periodKey}:{}),
      lastStatus: "failed",
      lastMessage: message.slice(0, 200)
    });
    throw createError({ statusCode: 502, statusMessage: `推送发送失败：${message}` });
  }
}

let digestSending=false;
export async function sendPushDigestNow(options:{scheduled?:boolean;periodKey?:string}={}) {
 if(digestSending)throw createError({statusCode:409,statusMessage:'推送正在发送，请稍后重试'});
 digestSending=true;
 try{return await sendPushDigest(options);}finally{digestSending=false;}
}

class PushNotificationRunner {
  private started = false;
  private stopped = false;
  private working = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  start() {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    this.schedule(60_000);
  }

  private schedule(delay = 15 * 60 * 1000) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), delay);
    this.timer.unref?.();
  }

  private async tick() {
    if (this.working || this.stopped || maintenanceOperation()) return this.schedule();
    this.working = true;
    try {
      const stored = parseStoredSettings();
      const channel = normalizeChannel(stored.channel);
      const configured = channel==="qqbot" ? stored.qqbotEncrypted : isProvider(channel) ? stored.providerKeys?.[channel]
        : channel === 'ntfy' ? stored.ntfyServerUrl && stored.ntfyTopic : stored.webhookUrlEncrypted;
      if (!stored.enabled || !configured) return;
      const schedule = normalizeSchedule(stored.schedule);
      const weekday = clampInteger(stored.weekday, 1, 0, 6);
      const sendHour = clampInteger(stored.sendHour, 9, 0, 23);
      const periodKey = computeSchedulePeriodKey(new Date(), schedule, weekday, sendHour);
      if (!periodKey || stored.lastPeriodKey === periodKey) return;
      await sendPushDigestNow({ scheduled: true, periodKey });
    } catch (error) {
      await writeLog("warn", "Scheduled push digest failed", {
        error: error instanceof Error ? error.message : String(error)
      });
    } finally {
      this.working = false;
      this.schedule();
    }
  }

  isWorking(){return this.working;}

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

export const pushNotificationRunner = new PushNotificationRunner();
