import { getDatabase } from "../database/client";
import type { RequestUser } from "../utils/request-user";
import { getPublicAiSettings } from "./ai-settings.service";
import { listFamiliesForUser } from "./catalog.service";
import { ocrProcessManager } from "./ocr-process.service";
import { ocrRuntimeInstaller } from "./ocr-runtime-installer.service";

/* 按用户分别记录，避免一位用户完成后影响其他账号的引导 */
const guideDismissedSettingKey = (uid: string) => `setup.guide_dismissed:${uid}`;
const guideAutoShownSettingKey = (uid: string) => `setup.guide_auto_shown:${uid}`;

function readSetting(uid: string, key: (uid: string) => string) {
  const row = getDatabase()
    .prepare("SELECT value_json AS valueJson FROM app_settings WHERE setting_key = ?")
    .get(key(uid)) as { valueJson: string } | undefined;
  if (!row) return undefined;
  try {
    return JSON.parse(row.valueJson) as unknown;
  } catch {
    return undefined;
  }
}

function writeSetting(uid: string, key: (uid: string) => string, value: unknown) {
  getDatabase().prepare(`
    INSERT INTO app_settings (setting_key, value_json, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(setting_key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(key(uid), JSON.stringify(value));
}

function readGuideDismissed(uid: string) {
  return readSetting(uid, guideDismissedSettingKey) === true;
}

function readAutoShown(uid: string) {
  const value = readSetting(uid, guideAutoShownSettingKey);
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export async function getSetupGuideStatus(user: RequestUser) {
  await ocrProcessManager.checkRuntime();
  return {
    ocrInstalled: Boolean(ocrProcessManager.getStatus().ready),
    ocrInstalling: Boolean(ocrRuntimeInstaller.getStatus().running),
    aiConfigured: Boolean(getPublicAiSettings().configured),
    hasFamily: listFamiliesForUser(user).length > 0,
    guideDismissed: readGuideDismissed(user.id),
    autoShown: readAutoShown(user.id)
  };
}

/* 自动弹出计数（手动打开不计），用于每用户最多自动提醒 2 次 */
export function recordGuideShown(user: RequestUser) {
  const next = readAutoShown(user.id) + 1;
  writeSetting(user.id, guideAutoShownSettingKey, next);
  return { autoShown: next };
}

export function dismissSetupGuide(user: RequestUser) {
  writeSetting(user.id, guideDismissedSettingKey, true);
  return { guideDismissed: true };
}
