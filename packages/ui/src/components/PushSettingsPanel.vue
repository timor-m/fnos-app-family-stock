<script setup lang="ts">
import QQBotProbeFields from "./QQBotProbeFields.vue";
import PageSkeleton from "./PageSkeleton.vue";
import { useUnsavedChanges } from "../composables/useUnsavedChanges";
import { computed, onMounted, ref } from "vue";
import { BellRing, CheckCircle2, LoaderCircle, Save, Send, Shield, TriangleAlert } from "@lucide/vue";
import FormSelect from "./form/FormSelect.vue";
import { request } from "../utils/api";
import type { Family } from "../types/api";

const props = defineProps<{
  families?: Family[];
}>();

type PushChannel = "wecom" | "feishu" | "dingtalk" | "bark" | "webhook" | "ntfy" | "serverchan" | "pushplus" | "qqbot";
type PushSchedule = "weekly" | "daily";

type PushSettings = {
  enabled: boolean;
  channel: PushChannel;
  qqbot?: {environment:"sandbox"|"production";scope:"group"|"c2c";appIdSuffix:string;boundAt:number}|null;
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

const qqSession=ref("");
const qqReady=ref(false);
const qqRemove=ref(false);
const qqKey=ref(0);
const qqSelected=computed(()=>settings.value.channel==="qqbot");
const qqPending=computed(()=>qqSelected.value && !qqReady.value && !qqRemove.value);
function updateQQ(ready:boolean,id:string){
  qqReady.value=ready;
  qqSession.value=id;
}
function removeQQ(value:boolean){
  qqRemove.value=value;

}
const channels: Array<{ value: PushChannel; label: string; hint: string }> = [
  { value: "wecom", label: "企业微信机器人", hint: "粘贴企业微信群机器人的 Webhook 地址" },
  { value: "feishu", label: "飞书机器人", hint: "粘贴飞书自定义机器人的 Webhook 地址" },
  { value: "dingtalk", label: "钉钉机器人", hint: "粘贴钉钉群机器人的 Webhook 地址" },
  { value: "qqbot", label: "QQ 官方机器人", hint: "私聊接收明细，群聊仅显示数量" },
  { value: "serverchan", label: "Server酱", hint: "填写 Server酱 SendKey" },
  { value: "pushplus", label: "PushPlus", hint: "填写 PushPlus Token" },
  { value: "bark", label: "Bark（iOS 推送）", hint: "粘贴 Bark 推送地址（含设备路径）" },
  { value: "webhook", label: "通用 JSON Webhook", hint: "粘贴接收 POST JSON 摘要的回调地址" },
  { value: "ntfy", label: "ntfy", hint: "填写 ntfy 服务地址和 Topic" }
];

const weekdays = [
  { value: 1, label: "每周一" },
  { value: 2, label: "每周二" },
  { value: 3, label: "每周三" },
  { value: 4, label: "每周四" },
  { value: 5, label: "每周五" },
  { value: 6, label: "每周六" },
  { value: 0, label: "每周日" }
];

const loading = ref(true);
const loaded = ref(false);
const saving = ref(false);
const testing = ref(false);
const sendingNow = ref(false);
const error = ref("");
const notice = ref("");
const webhookInput = ref("");
const ntfyTokenInput = ref('');
const clearNtfyToken = ref(false);

const settings = ref<PushSettings>({
  enabled: false,
  channel: "wecom",
  serverchanConfigured: false,
  pushplusConfigured: false,
  webhookConfigured: false,
  webhookUrlMask: "",
  ntfyServerUrl: 'https://ntfy.sh/',
  ntfyTopic: '',
  ntfyTokenConfigured: false,
  ntfyConfigured: false,
  schedule: "weekly",
  weekday: 1,
  sendHour: 9,
  expiringDays: 14,
  familyIds: [],
  includeLowStock: true,
  onlyWhenNonEmpty: true,
  lastSentAt: null,
  lastStatus: "idle",
  lastMessage: null
});
const savedChannel = ref<PushChannel>();
const providerInput = ref("");
const clearProviderKey = ref(false);
const providerLabel = computed(() => settings.value.channel === "serverchan" ? "Server酱 SendKey"
  : settings.value.channel === "pushplus" ? "PushPlus Token" : "");
function selectChannel(channel: PushChannel) {
  if (channel === settings.value.channel) return;
  qqReady.value=qqRemove.value=false;
  qqSession.value="";
  notice.value=error.value="";
  providerInput.value = "";
  clearProviderKey.value = false;
  settings.value.channel = channel;
}
const pushConfigured = computed(() => qqSelected.value ? !!settings.value.qqbot && !qqPending.value && !qqSession.value && !qqRemove.value : settings.value.channel === "serverchan" ? settings.value.serverchanConfigured
  : settings.value.channel === "pushplus" ? settings.value.pushplusConfigured
  : settings.value.channel === 'ntfy' ? settings.value.ntfyConfigured : settings.value.webhookConfigured);

function destinationInput() {
  if (qqSelected.value) return {qqSession:qqSession.value || undefined,clearQQ:qqRemove.value};
  if (providerLabel.value) return {
    providerKey: clearProviderKey.value ? undefined : providerInput.value.trim() || undefined,
    clearProviderKey: clearProviderKey.value
  };
  return settings.value.channel === 'ntfy'
    ? { ntfyServerUrl: settings.value.ntfyServerUrl.trim(), ntfyTopic: settings.value.ntfyTopic.trim(), ntfyToken: ntfyTokenInput.value.trim() || undefined, clearNtfyToken: clearNtfyToken.value }
    : { webhookUrl: webhookInput.value.trim() || undefined };
}

function currentPlaceholder() {
  return channels.find((item) => item.value === settings.value.channel)?.hint || "请输入推送地址";
}

function statusLabel(status: PushSettings["lastStatus"]) {
  if (status === "sent") return qqSelected.value ? "上次推送已受理" : "上次发送成功";
  if (status === "skipped") return "上次无待处理项已跳过";
  if (status === "failed") return "上次发送失败";
  return "尚未发送";
}

function formatSentAt(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

const { markSaved } = useUnsavedChanges(() => ({
  qqSession:qqSession.value,clearQQ:qqRemove.value,
  enabled: settings.value.enabled, channel: settings.value.channel, schedule: settings.value.schedule,
  weekday: settings.value.weekday, sendHour: settings.value.sendHour, expiringDays: settings.value.expiringDays,
  familyIds: settings.value.familyIds, includeLowStock: settings.value.includeLowStock,
  providerKey: providerInput.value, clearProviderKey: clearProviderKey.value,
  onlyWhenNonEmpty: settings.value.onlyWhenNonEmpty, webhook: webhookInput.value,
  ntfyServerUrl: settings.value.ntfyServerUrl, ntfyTopic: settings.value.ntfyTopic,
  ntfyToken: ntfyTokenInput.value, clearNtfyToken: clearNtfyToken.value
}), saving);

async function loadSettings() {
  loading.value = true;
  error.value = "";
  try {
    settings.value = await request<PushSettings>("notifications/push/settings");
    loaded.value = true;
    savedChannel.value = settings.value.channel;
    markSaved();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "推送配置加载失败";
  } finally {
    loading.value = false;
  }
}

function toggleFamilyScope(familyId: string) {
  if (!familyId) {
    settings.value.familyIds = [];
    return;
  }
  const current = new Set(settings.value.familyIds || []);
  if (current.has(familyId)) {
    current.delete(familyId);
  } else {
    current.add(familyId);
  }
  settings.value.familyIds = [...current];
}

async function saveSettings() {
  if (qqPending.value) return;
  if (saving.value || testing.value || sendingNow.value || loading.value || !loaded.value) return;
  saving.value = true;
  error.value = "";
  notice.value = "";
  try {
    settings.value = await request<PushSettings>("notifications/push/settings", {
      method: "PUT",
      body: JSON.stringify({
        enabled: qqRemove.value ? false : settings.value.enabled,
        channel: settings.value.channel,
        ...destinationInput(),
        schedule: settings.value.schedule,
        weekday: settings.value.weekday,
        sendHour: settings.value.sendHour,
        expiringDays: settings.value.expiringDays,
        familyIds: settings.value.familyIds,
        includeLowStock: settings.value.includeLowStock,
        onlyWhenNonEmpty: settings.value.onlyWhenNonEmpty
      })
    });
    if (qqSelected.value) {
      qqSession.value="";
      qqRemove.value=false;
      qqReady.value=!!settings.value.qqbot;
      qqKey.value++;
    }
    providerInput.value = "";
    clearProviderKey.value = false;
    webhookInput.value = "";
    ntfyTokenInput.value = '';
    clearNtfyToken.value = false;
    loaded.value = true;
    savedChannel.value = settings.value.channel;
    markSaved();
    notice.value = "外部推送配置已保存";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "保存失败";
  } finally {
    saving.value = false;
  }
}

async function testPush() {
  if (saving.value || testing.value || sendingNow.value || loading.value || !loaded.value) return;
  testing.value = true;
  error.value = "";
  notice.value = "";
  try {
    const result = await request<{ title: string }>("notifications/push/test", {
      method: "POST",
      body: JSON.stringify({
        channel: settings.value.channel,
        ...destinationInput(),
        expiringDays: settings.value.expiringDays,
        familyIds: settings.value.familyIds,
        includeLowStock: settings.value.includeLowStock
      })
    });
    notice.value = `测试推送已发送：${result.title}`;
  } catch (err) {
    error.value = err instanceof Error ? err.message : "测试推送失败";
  } finally {
    testing.value = false;
  }
}

async function sendNow() {
  if (saving.value || testing.value || sendingNow.value || loading.value || !loaded.value) return;
  if (savedChannel.value !== settings.value.channel) return;
  sendingNow.value = true;
  error.value = "";
  notice.value = "";
  try {
    const result = await request<{ digest: { title: string } }>("notifications/push/send-now", {
      method: "POST",
      body: "{}"
    });
    notice.value = qqSelected.value ? "QQ 已受理摘要，请核对收件情况" : `摘要已推送：${result.digest.title}`;
    await loadSettings();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "立即推送失败";
    await loadSettings();
  } finally {
    sendingNow.value = false;
  }
}

onMounted(() => {
  void loadSettings();
});
</script>

<template>
  <section class="push-settings">
    <header class="push-header">
      <div>
        <h2>外部推送提醒</h2>
        <p>按设定时间发送临期、低库存与订阅续费摘要</p>
      </div>
      <label class="push-switch">
        <input v-model="settings.enabled" type="checkbox" :disabled="!loaded || loading || saving || qqRemove" />
        <span>{{ settings.enabled ? "已开启" : "未开启" }}</span>
      </label>
    </header>

    <PageSkeleton v-if="loading" />

    <p v-else-if="!loaded" class="inline-error" role="alert">{{ error || "配置加载失败" }}<button type="button" @click="loadSettings">重试</button></p>
    <form v-else class="push-form" @submit.prevent="saveSettings">
      <div class="form-grid">
        <label class="field">
          <span>推送渠道</span>
          <FormSelect
            :model-value="settings.channel"
            :disabled="testing || saving || sendingNow"
            :options="channels"
            aria-label="推送渠道"
            @update:model-value="selectChannel($event as PushChannel)"
          />
        </label>

        <label class="field">
          <span>提前提醒天数</span>
          <input v-model.number="settings.expiringDays" type="number" min="1" max="90" step="1" />
        </label>

        <QQBotProbeFields v-if="qqSelected" :key="qqKey" :auto-scan="!qqKey || !!settings.qqbot" :saved="settings.qqbot" :saving="saving || sendingNow"
          @ready="updateQQ" @remove="removeQQ" />
        <template v-else-if="providerLabel">
          <label class="field span-2">
            <span>{{ providerLabel }}</span>
            <input v-model="providerInput" :aria-label="providerLabel" type="password" autocomplete="new-password"
              :disabled="clearProviderKey" maxlength="512"
              :placeholder="pushConfigured ? '已加密保存，留空保持不变' : currentPlaceholder()" />
          </label>
          <div class="span-2">
            <label v-if="pushConfigured" class="push-checkbox">
              <input v-model="clearProviderKey" type="checkbox" /><span>清除已保存的密钥</span>
            </label>
            <small>发送测试会将所选家庭的摘要发给该服务。立即推送使用已保存的配置。</small>
          </div>
        </template>
        <template v-else-if="settings.channel === 'ntfy'">
          <label class="field span-2">
            <span>ntfy 服务地址</span>
            <input v-model.trim="settings.ntfyServerUrl" aria-label="ntfy 服务地址" type="url" required placeholder="https://ntfy.sh/ 或自建服务地址" autocomplete="off" />
          </label>
          <label class="field span-2">
            <span>Topic</span>
            <input v-model.trim="settings.ntfyTopic" aria-label="ntfy Topic" required maxlength="64" pattern="[A-Za-z0-9_-]{1,64}" placeholder="请输入手机端订阅的 Topic" autocomplete="off" />
            <small>支持字母、数字、下划线和连字符，最多 64 位。</small>
          </label>
          <label class="field span-2">
            <span>Token（选填）</span>
            <input v-model="ntfyTokenInput" aria-label="ntfy Token" type="password" :disabled="clearNtfyToken" autocomplete="new-password" :placeholder="settings.ntfyTokenConfigured ? '已加密保存，留空保持不变' : '服务需要鉴权时填写 Access Token'" />
          </label>
          <div v-if="settings.ntfyTokenConfigured" class="span-2">
            <label class="push-checkbox"><input v-model="clearNtfyToken" type="checkbox" /><span>清除已保存的 Token</span></label>
          </div>
        </template>
        <label v-else class="field span-2">
          <span>Webhook / 推送地址</span>
          <input
            v-model.trim="webhookInput"
            type="url"
            autocomplete="off"
            :placeholder="settings.webhookConfigured ? `已加密保存（${settings.webhookUrlMask}），留空则保持不变` : currentPlaceholder()"
          />
        </label>

        <label class="field">
          <span>推送频率</span>
          <FormSelect
            :model-value="settings.schedule"
            :options="[{ value: 'weekly', label: '每周摘要' }, { value: 'daily', label: '每日摘要' }]"
            aria-label="推送频率"
            @update:model-value="settings.schedule = $event as PushSchedule"
          />
        </label>

        <label v-if="settings.schedule === 'weekly'" class="field">
          <span>推送星期</span>
          <FormSelect
            :model-value="String(settings.weekday)"
            :options="weekdays.map((day) => ({ value: String(day.value), label: day.label }))"
            aria-label="推送星期"
            @update:model-value="settings.weekday = Number($event)"
          />
        </label>

        <label class="field">
          <span>推送时间（小时）</span>
          <FormSelect
            :model-value="String(settings.sendHour)"
            :options="Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: `${String(hour).padStart(2, '0')}:00 后` }))"
            aria-label="推送时间"
            @update:model-value="settings.sendHour = Number($event)"
          />
        </label>
      </div>

      <div v-if="props.families && props.families.length > 1" class="push-family-scope">
        <span>推送家庭范围（留空则汇总全部家庭）</span>
        <div class="push-family-chips">
          <button
            type="button"
            :class="{ active: !settings.familyIds.length }"
            @click="toggleFamilyScope('')"
          >
            全部家庭
          </button>
          <button
            v-for="family in props.families"
            :key="family.id"
            type="button"
            :class="{ active: settings.familyIds.includes(family.id) }"
            @click="toggleFamilyScope(family.id)"
          >
            {{ family.name }}
          </button>
        </div>
      </div>

      <div class="push-toggles">
        <label class="push-checkbox">
          <input v-model="settings.includeLowStock" type="checkbox" />
          <span>摘要包含低库存待补货商品</span>
        </label>
        <label class="push-checkbox">
          <input v-model="settings.onlyWhenNonEmpty" type="checkbox" />
          <span>无过期、临期、低库存和订阅续费商品时自动静默不打扰</span>
        </label>
      </div>

      <div class="push-meta">
        <span><Shield :size="14" />{{ qqSelected ? '保存后，机器人密钥与接收目标将加密存储在本机' : providerLabel ? '密钥加密保存，不回传明文' : settings.channel === 'ntfy' ? 'Token 使用本机密钥加密保存，不回传明文' : '推送地址使用本机密钥加密保存，不回传明文' }}</span>
        <span v-if="savedChannel === settings.channel && !qqSession && !qqRemove">
          <BellRing :size="14" />
          {{ statusLabel(settings.lastStatus) }} · {{ formatSentAt(settings.lastSentAt) }}
          <template v-if="settings.lastMessage"> · {{ settings.lastMessage }}</template>
        </span>
      </div>

      <p v-if="error" class="form-error"><TriangleAlert :size="16" />{{ error }}</p>
      <p v-if="notice" class="push-notice"><CheckCircle2 :size="16" />{{ notice }}</p>

      <footer class="push-actions">
        <button v-if="!qqSelected" class="secondary-action" type="button" :disabled="testing || saving || sendingNow" @click="testPush">
          <LoaderCircle v-if="testing" class="spin" :size="15" />
          <Send v-else :size="15" />
          {{ testing ? "测试中" : "发送测试" }}
        </button>
        <button
          v-if="!qqSelected || pushConfigured"
          class="secondary-action"
          type="button"
          :disabled="!pushConfigured || savedChannel !== settings.channel || sendingNow || saving || testing"
          @click="sendNow"
        >
          <LoaderCircle v-if="sendingNow" class="spin" :size="15" />
          <BellRing v-else :size="15" />
          {{ sendingNow ? "推送中" : "立即推送摘要" }}
        </button>
        <button class="primary-button" type="submit" :disabled="saving || qqPending || sendingNow">
          <LoaderCircle v-if="saving" class="spin" :size="16" />
          <Save v-else :size="16" />
          {{ saving ? "正在保存" : "保存推送配置" }}
        </button>
      </footer>
    </form>
  </section>
</template>

<style scoped>
.push-settings {
  padding: 0;
}
.push-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}
.push-header h2,
.push-header p {
  margin: 0;
}
.push-header h2 {
  font-size: 15px;
}
.push-header p {
  margin-top: 4px;
  color: var(--muted);
  font-size: 12px;
}
.push-switch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.push-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
  padding: 16px 0;
}
.push-family-scope {
  margin-top: 14px;
}
.push-family-scope > span {
  display: block;
  margin-bottom: 7px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}
.push-family-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.push-family-chips button {
  min-height: 28px;
  border: 1px solid var(--line-strong);
  border-radius: 999px;
  background: var(--surface);
  color: var(--muted);
  padding: 0 11px;
  font-size: 12px;
  font-weight: 600;
}
.push-family-chips button.active {
  border-color: var(--green);
  background: var(--green-soft);
  color: var(--green);
  font-weight: 700;
}
.push-toggles {
  display: grid;
  gap: 8px;
  margin-top: 12px;
}
.push-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text);
  cursor: pointer;
}
.push-meta {
  display: grid;
  gap: 6px;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-soft);
  color: var(--muted);
  font-size:var(--type-caption);
}
.push-meta span {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-wrap: anywhere;
}
.push-notice {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 12px 0 0;
  border-radius: 6px;
  background: var(--green-soft);
  color: var(--green);
  padding: 9px 11px;
  font-size: 12px;
  font-weight: 600;
}
.push-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
@media (max-width: 560px) {
  .push-actions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
  .push-actions .primary-button, .push-actions button:first-child:nth-last-child(2) { grid-column: 1 / -1; }
}
</style>
