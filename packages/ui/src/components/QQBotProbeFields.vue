<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { request } from "../utils/api";
import { copyTextToClipboard } from "../utils/clipboard";
import { useConfirm } from "../composables/useConfirm";
import FormSelect from "./form/FormSelect.vue";

import { Bot, CheckCircle2, KeyRound, LoaderCircle, QrCode, RefreshCw, Send } from "@lucide/vue";
const props = defineProps<{
  saved?: {
    environment: "sandbox" | "production";
    scope: "group" | "c2c";
    appIdSuffix: string;
    boundAt: number;
  } | null;
  autoScan?: boolean;
  saving: boolean;
}>();
const emit = defineEmits<{ ready: [ready: boolean, id: string]; remove: [remove: boolean] }>();
const savedMode = ref(!!props.saved);
const removing = ref(false);
type Result = {
  id?: string;
  qrImage?: string;
  result?: string;
  busy?: boolean;
  verified?: boolean;
  codeText?: string;
  remainingSeconds?: number;
  immediateWaitMs?: number;
  bound?: boolean;
  reason?: string;
  http?: number;
  code?: number;
};
const { askConfirm } = useConfirm();
const mode = ref<"scan" | "manual">("scan");
const qrImage = ref("");
const appId = ref("");
const secret = ref("");
const environment = ref<string>(props.saved?.environment || "sandbox");
const scope = ref<string>(props.saved?.scope || "c2c");
const stage = ref("immediate");
const cooldown = ref(0);
const waiting = computed(() => stage.value === "immediate" && cooldown.value > 0);
let countdown: ReturnType<typeof setInterval> | undefined;
function setCooldown(ms: number) {
  clearInterval(countdown);
  const end = Date.now() + ms;
  cooldown.value = Math.ceil(ms / 1000);
  if (ms <= 0) return;
  countdown = setInterval(() => {
    cooldown.value = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (!cooldown.value) clearInterval(countdown);
  }, 1000);
}
const busy = ref(false);
const verified = ref(false);
const status = ref("");
const code = ref("");
const bound = ref(false);
const ready = computed(() => savedMode.value || (bound.value && verified.value && !code.value));
function remove(value: boolean) {
  removing.value = value;
  emit("remove", value);
}
function restore() {
  clear();
  savedMode.value = true;
  scope.value = props.saved!.scope;
  environment.value = props.saved!.environment;
  emit("ready", true, "");
}
function replaceConnection() {
  savedMode.value = false;
  mode.value = "scan";
  restartScan();
}
const remaining = ref(0);
const copyHint = ref("");
async function copyCommand() {
  copyHint.value = (await copyTextToClipboard(code.value)) ? "已复制" : "请长按指令复制";
}
let session = "";
let revision = 0;
let expiry: ReturnType<typeof setTimeout>;

function api(input: Record<string, unknown>) {
  return request<Result>("notifications/push/qqbot", { method: "POST", body: JSON.stringify(input) });
}
function clear(message = "") {
  revision++;
  emit("ready", false, "");
  clearTimeout(expiry);
  setCooldown(0);
  stage.value = "immediate";
  if (session) void api({ action: "clear", id: session }).catch(() => {});
  session = "";
  qrImage.value = code.value = secret.value = appId.value = "";
  bound.value = busy.value = verified.value = false;
  status.value = message;
}
onBeforeUnmount(() => clear());

function changeMode(next: "scan" | "manual") {
  if (mode.value === next) return;
  clear();
  mode.value = next;
  if (next === "scan") void run("scan");
}
function restartScan() {
  clear();
  void run("scan");
}
function choose(option: "environment" | "scope", value: string) {
  if (option === "environment") environment.value = value;
  else scope.value = value;
  if (mode.value === "scan") restartScan();
}
onMounted(() => {
  if (savedMode.value) emit("ready", true, "");
  else if (props.autoScan !== false) void run("scan");
});

async function run(action: "connect" | "bind" | "push" | "scan") {
  if (busy.value || (action === "push" && waiting.value)) return;
  if (action === "connect" && (!/^\d{1,24}$/.test(appId.value) || !secret.value)) {
    status.value = "请填写数字 AppID 和 AppSecret";
    return;
  }
  const rev = ++revision;
  if (action === "push") {
    const target = scope.value === "group" ? "QQ 群聊" : "QQ 私聊";
    if (
      !(await askConfirm({
        title: "发送 QQ 测试消息？",
        message: "将向当前环境上次绑定的" + target + "发送一条固定测试消息，可能消耗主动消息额度。",
        confirmText: "发送测试",
      })) ||
      rev !== revision
    )
      return;
  }
  if (action === "bind") {
    bound.value = false;
    emit("ready", false, "");
  }
  busy.value = true;
  status.value = action === "scan" ? "正在获取 QQ 授权二维码…" : "正在连接 QQ 开放平台…";
  code.value = "";
  copyHint.value = "";
  try {
    if (savedMode.value && action === "push") {
      const response = await api({ action: "savedPush", stage: stage.value });
      if (rev !== revision) return;
      setCooldown(response.immediateWaitMs || 0);
      status.value = [response.result, response.reason, response.code].filter(Boolean).join(" · ");
      busy.value = false;
      return;
    }
    const started = api(
      action === "scan"
        ? { action, environment: environment.value, scope: scope.value }
        : action === "connect"
          ? {
              action,
              appId: appId.value,
              appSecret: secret.value,
              environment: environment.value,
              scope: scope.value,
            }
          : { action, id: session, stage: stage.value },
    );
    secret.value = "";
    const response = await started;
    if (rev !== revision) {
      if (response.id) void api({ action: "clear", id: response.id }).catch(() => {});
      return;
    }
    if (action === "connect" || action === "scan") {
      session = response.id!;
      expiry = setTimeout(() => clear("凭据已过期，请重新验证"), 20 * 60000);
    }
    let retries = 0;
    while (rev === revision) {
      let state: Result;
      try {
        state = await api({ action: "status", id: session });
        retries = 0;
      } catch (err) {
        if (rev !== revision) return;
        if (++retries > 3 || (err instanceof Error && err.message.includes("已失效"))) throw err;
        status.value = "暂时无法获取验证状态，正在重试…";
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      if (rev !== revision) return;
      qrImage.value = state.qrImage || "";
      code.value = state.codeText || "";
      remaining.value = state.remainingSeconds ?? 0;
      bound.value = !!state.bound;
      status.value = [state.result, state.reason, state.http && "HTTP " + state.http, state.code]
        .filter(Boolean)
        .join(" · ");
      if (!state.busy) {
        setCooldown(state.immediateWaitMs || 0);
        busy.value = false;
        verified.value = !!state.verified;
        if (!verified.value) clear(status.value);
        else emit("ready", bound.value, bound.value ? session : "");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  } catch (err) {
    if (rev !== revision) return;
    const message = err instanceof Error ? err.message : "验证失败，请重试";
    if (savedMode.value) {
      busy.value = false;
      status.value = message;
    } else clear(message);
  }
}
</script>

<template>
  <section class="qq-card span-2" aria-label="QQ 机器人连接">
    <header class="qq-head">
      <span class="qq-icon"><Bot :size="21" /></span>
      <div class="qq-heading">
        <strong>{{ ready ? (scope === "group" ? "QQ 群聊" : "QQ 私聊") : "连接 QQ 机器人" }}</strong>
        <small v-if="ready"
          >{{ environment === "sandbox" ? "沙箱环境" : "正式环境"
          }}{{ savedMode && saved ? " · 应用尾号 " + saved.appIdSuffix : "" }}</small
        >
      </div>
      <span class="qq-badge" :class="{ active: ready && !removing }">
        <CheckCircle2 v-if="ready && !removing" :size="13" />
        {{
          removing
            ? "待移除"
            : savedMode
              ? "已保存"
              : ready
                ? "已绑定 · 待保存"
                : code
                  ? "等待绑定"
                  : qrImage
                    ? "等待扫码"
                    : busy
                      ? "连接中"
                      : "待连接"
        }}
      </span>
    </header>
    <div v-if="removing" class="qq-row">
      <span>保存后将移除 QQ 推送配置并关闭推送。</span>
      <button class="qq-link" type="button" @click="remove(false)">撤销移除</button>
    </div>
    <template v-else>
      <template v-if="!ready">
        <div class="qq-modes" role="group" aria-label="机器人连接方式">
          <button type="button" :aria-pressed="mode === 'scan'" @click="changeMode('scan')">
            <QrCode :size="15" />扫码连接
          </button>
          <button type="button" :aria-pressed="mode === 'manual'" @click="changeMode('manual')">
            <KeyRound :size="15" />手动配置
          </button>
        </div>
        <div class="qq-grid">
          <label class="field"
            ><span>接收目标</span>
            <FormSelect
              :model-value="scope"
              @update:model-value="choose('scope', $event)"
              aria-label="接收目标"
              :disabled="verified || (busy && !qrImage)"
              :options="[
                { value: 'c2c', label: 'QQ 私聊' },
                { value: 'group', label: 'QQ 群聊' },
              ]"
            />
          </label>
          <label class="field"
            ><span>运行环境</span>
            <FormSelect
              :model-value="environment"
              @update:model-value="choose('environment', $event)"
              aria-label="运行环境"
              :disabled="verified || (busy && !qrImage)"
              :options="[
                { value: 'sandbox', label: '沙箱环境' },
                { value: 'production', label: '正式环境' },
              ]"
            />
          </label>
          <template v-if="mode === 'manual' && !verified">
            <label class="field"
              ><span>AppID</span>
              <input
                v-model.trim="appId"
                aria-label="QQ AppID"
                inputmode="numeric"
                maxlength="24"
                autocomplete="off"
                placeholder="机器人应用 ID"
                :disabled="busy"
              />
            </label>
            <label class="field"
              ><span>AppSecret</span>
              <input
                v-model.trim="secret"
                aria-label="QQ AppSecret"
                type="password"
                maxlength="512"
                autocomplete="new-password"
                placeholder="机器人密钥"
                :disabled="busy"
              />
            </label>
          </template>
        </div>
        <div v-if="qrImage" class="qq-scan">
          <img :src="qrImage" width="180" height="180" alt="QQ 机器人授权二维码" />
          <div>
            <strong>用手机 QQ 扫一扫</strong>
            <p>
              确认授权后，{{ scope === "c2c" ? "家藏会尝试自动绑定扫码账号。" : "按下方提示在目标群中绑定。" }}
            </p>
            <small>授权页可能显示「第三方机器人」。请勿转发二维码。</small>
            <button type="button" class="qq-link" @click="restartScan"><RefreshCw :size="14" />刷新二维码</button>
          </div>
        </div>
        <div class="qq-row">
          <button
            v-if="!verified && mode === 'manual'"
            type="button"
            class="primary-button"
            :disabled="busy"
            @click="run('connect')"
          >
            验证并连接
          </button>
          <button v-else-if="verified && !busy" type="button" class="primary-button" @click="run('bind')">
            生成绑定码
          </button>
          <button v-else-if="!busy" type="button" class="secondary-action" @click="restartScan">
            获取授权二维码
          </button>
          <button v-if="saved" type="button" class="qq-link" @click="restore">取消更换</button>
          <button
            v-else-if="busy || verified || mode === 'manual'"
            type="button"
            class="qq-link"
            @click="clear('已取消连接')"
          >
            {{ qrImage ? "取消扫码" : "清除凭据" }}
          </button>
        </div>
      </template>
      <template v-else>
        <small>{{
          scope === "group"
            ? "群内仅发送提醒数量，不含物品名称、位置或价格。"
            : "私聊摘要包含物品、位置和订阅等提醒明细。"
        }}</small>
        <div class="qq-row qq-actions">
          <button class="primary-button" type="button" :disabled="saving || busy || waiting" @click="run('push')">
            <Send :size="14" />{{ waiting ? cooldown + " 秒后可重试" : "发送测试消息" }}
          </button>
          <button class="secondary-action" type="button" :disabled="saving || busy" @click="replaceConnection">
            更换连接
          </button>
          <button
            v-if="savedMode"
            type="button"
            class="qq-link danger"
            :disabled="saving || busy"
            @click="remove(true)"
          >
            移除配置
          </button>
          <button v-else type="button" class="qq-link" :disabled="saving || busy" @click="run('bind')">
            重新绑定
          </button>
          <button
            v-if="saved && !savedMode"
            type="button"
            class="qq-link"
            :disabled="saving || busy"
            @click="restore"
          >
            取消更换
          </button>
        </div>
        <details class="qq-advanced" :open="stage !== 'immediate' || undefined">
          <summary>推送测试选项</summary>
          <FormSelect
            v-model="stage"
            aria-label="主动推送测试时间"
            :disabled="busy || saving"
            :options="[
              { value: 'immediate', label: '即时测试 · 每 60 秒一次' },
              { value: 'late', label: '延时测试 · 绑定满 65 分钟至 24 小时' },
              { value: 'daily', label: '跨日测试 · 绑定满 24 小时后每日一次' },
            ]"
          />
          <small>仅发送测试文字，不含家庭数据。实际投递受 QQ 权限和额度限制。</small>
        </details>
      </template>
      <div v-if="status && !qrImage" class="qq-status" role="status">
        <LoaderCircle v-if="busy && !code" :size="14" class="spin" />
        {{ status }}
        <template v-if="code">
          <p>{{ scope === "group" ? "在目标群里 @机器人 并发送以下指令" : "私聊机器人发送以下指令" }}</p>
          <div class="qq-row">
            <code>{{ code }}</code
            ><button type="button" class="secondary-action" @click="copyCommand">
              {{ copyHint || "复制指令" }}
            </button>
          </div>
          <small
            >剩余 {{ remaining }} 秒。{{
              environment === "sandbox" ? "请确认接收目标已加入沙箱使用范围。" : ""
            }}</small
          >
        </template>
      </div>
      <small v-if="!savedMode && !qrImage && !code">临时连接保留 20 分钟。保存推送配置后生效。</small>
    </template>
  </section>
</template>
<style scoped>
.qq-card {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-soft);
  container-type: inline-size;
  line-height: 1.55;
  font-size: 13px;
}
.qq-card small,
.qq-card p {
  font-size: 12px;
  color: var(--muted);
  margin: 0;
}
.qq-card button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
}
.qq-card button:disabled {
  cursor: default;
  opacity: 0.6;
}
.qq-head,
.qq-row,
.qq-badge,
.qq-icon {
  display: flex;
  align-items: center;
  gap: 10px;
}
.qq-row {
  flex-wrap: wrap;
}
.qq-heading {
  display: grid;
  gap: 1px;
  min-width: 0;
}
.qq-heading strong,
.qq-scan strong {
  font-size: 14px;
}
.qq-icon {
  color: var(--green);
  background: var(--green-soft);
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  flex: none;
}
.qq-badge {
  margin-left: auto;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
  padding: 4px 9px;
  background: var(--surface);
  border-radius: 20px;
  white-space: nowrap;
}
.qq-badge.active {
  background: var(--green-soft);
  color: var(--green);
}
.qq-modes,
.qq-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.qq-modes {
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  gap: 3px;
}
.qq-modes button,
.qq-link {
  background: none;
  border: 0;
  font: inherit;
  min-height: 34px;
  color: var(--muted);
  padding: 4px;
}
.qq-modes button[aria-pressed="true"] {
  color: var(--green);
  background: var(--green-soft);
  border-radius: 7px;
  font-weight: 600;
}
.qq-link {
  color: var(--green);
  font-weight: 500;
}
.qq-link.danger {
  color: var(--red);
  margin-left: auto;
}
.qq-scan {
  display: grid;
  align-items: center;
  grid-template-columns: auto 1fr;
  gap: 20px;
  background: var(--surface);
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
}
.qq-scan > div {
  display: grid;
  gap: 8px;
  justify-items: start;
}
.qq-scan img {
  image-rendering: pixelated;
  max-width: 100%;
  height: auto;
  border-radius: 8px;
  background: white;
}
.qq-status {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--surface);
  overflow-wrap: anywhere;
}
.qq-status p,
.qq-status .qq-row {
  margin: 6px 0;
}
code {
  user-select: all;
  font-size: 16px;
}
.qq-advanced {
  border-top: 1px solid var(--line);
  padding-top: 10px;
}
.qq-advanced summary {
  cursor: pointer;
  color: var(--muted);
  font-size: 12px;
}
.qq-advanced[open] summary {
  margin-bottom: 8px;
}
.qq-advanced small {
  display: block;
  margin-top: 6px;
}
@container (max-width:440px) {
  .qq-scan {
    grid-template-columns: 1fr;
    text-align: center;
    justify-items: center;
    gap: 10px;
  }
  .qq-scan > div {
    justify-items: center;
    gap: 5px;
  }
  .qq-row {
    gap: 8px;
  }
  .qq-actions .primary-button {
    flex: 1;
  }
  .qq-link.danger {
    margin-left: 0;
  }
}
@container (max-width:320px) {
  .qq-grid {
    grid-template-columns: 1fr;
  }
  .qq-icon {
    display: none;
  }
  .qq-modes button {
    font-size: 12px;
  }
}
</style>
