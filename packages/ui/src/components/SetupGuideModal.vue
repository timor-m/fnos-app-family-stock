<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Cpu,
  Home,
  KeyRound,
  LoaderCircle,
  PartyPopper,
  ScanText,
  X
} from "@lucide/vue";
import { request } from "../utils/api";

export type SessionInfo = {
  uid: string;
  isAdmin: boolean;
  authMode: string;
} | null;

type SetupGuideStatus = {
  ocrInstalled: boolean;
  ocrInstalling: boolean;
  aiConfigured: boolean;
  hasFamily: boolean;
  guideDismissed: boolean;
};
type OcrStatus = {
  worker?: { ready?: boolean; state?: string };
  installer?: { running?: boolean; state?: string; logTail?: string[] };
};
type AiProviderOption = { key: string; label: string; defaultBaseUrl: string; defaultModel: string };
type AiSettingsView = { providers: AiProviderOption[] };

const props = defineProps<{ session: SessionInfo; userId: string }>();
const emit = defineEmits<{ close: []; "family-created": [] }>();

const status = ref<SetupGuideStatus | null>(null);
const canManage = computed(() => Boolean(props.session?.isAdmin));

/* ---------- 步骤流 ---------- */
type StepKey = "ocr" | "ai" | "family";
const steps = computed<StepKey[]>(() => {
  const list: StepKey[] = [];
  if (!status.value?.ocrInstalled) list.push("ocr");
  if (!status.value?.aiConfigured) list.push("ai");
  if (!status.value?.hasFamily) list.push("family");
  return list;
});
const stepIndex = ref(-1);
const current = computed(() =>
  stepIndex.value < 0 ? "welcome" : stepIndex.value >= steps.value.length ? "done" : steps.value[stepIndex.value]
);
const progressLabel = computed(() => {
  if (current.value === "welcome") return `共 ${steps.value.length} 步，只需配置一次`;
  if (current.value === "done") return "配置完成";
  return `第 ${stepIndex.value + 1} / ${steps.value.length} 步`;
});
const stepMeta: Record<StepKey, { title: string; icon: typeof Cpu }> = {
  ocr: { title: "安装 OCR 识别环境", icon: ScanText },
  ai: { title: "配置 AI 提取服务", icon: Bot },
  family: { title: "创建家庭分组", icon: Home }
};
function next() {
  stepIndex.value += 1;
}

/* ---------- OCR 安装 ---------- */
const ocrError = ref("");
const ocrLogTail = ref<string[]>([]);
let ocrTimer: ReturnType<typeof setInterval> | null = null;
function stopOcrPolling() {
  if (ocrTimer) clearInterval(ocrTimer);
  ocrTimer = null;
}
function startOcrPolling() {
  if (ocrTimer) return;
  ocrTimer = setInterval(() => void refreshOcrStatus(), 3000);
}
async function refreshOcrStatus() {
  try {
    const live = await request<OcrStatus>("ocr/status");
    if (live.worker?.ready) {
      if (status.value) status.value = { ...status.value, ocrInstalled: true, ocrInstalling: false };
      ocrError.value = "";
      stopOcrPolling();
    } else {
      const running = Boolean(live.installer?.running);
      if (status.value) status.value = { ...status.value, ocrInstalling: running };
      ocrLogTail.value = live.installer?.logTail?.slice(-6) || [];
      if (!running && live.installer?.state === "failed") {
        ocrError.value = "安装失败，可在“我的 → OCR 环境”中查看日志并重试";
        stopOcrPolling();
      }
    }
  } catch { /* 轮询偶发失败不打断 */ }
}
async function installOcr() {
  ocrError.value = "";
  try {
    const live = await request<OcrStatus>("ocr/install", { method: "POST" });
    if (status.value) status.value = { ...status.value, ocrInstalling: Boolean(live.installer?.running) };
    startOcrPolling();
    await refreshOcrStatus();
  } catch (cause) {
    ocrError.value = cause instanceof Error ? cause.message : "OCR 安装启动失败";
  }
}

/* ---------- AI 配置 ---------- */
const aiBaseUrl = ref("");
const aiModel = ref("");
const apiKey = ref("");
const testing = ref(false);
const saving = ref(false);
const testPassed = ref(false);
const aiMessage = ref("");
const aiMessageOk = ref(false);

async function loadAiPreset() {
  try {
    const settings = await request<AiSettingsView>("ai/settings");
    const preset = settings.providers.find((provider) => provider.key === "deepseek") || settings.providers[0];
    if (preset) {
      aiBaseUrl.value = preset.defaultBaseUrl;
      aiModel.value = preset.defaultModel;
    }
  } catch { /* 使用内置默认 */ }
}
function aiPayload() {
  return { provider: "deepseek", baseUrl: aiBaseUrl.value.trim(), model: aiModel.value.trim(), apiKey: apiKey.value.trim() };
}
async function testConnection() {
  testing.value = true;
  aiMessage.value = "";
  try {
    const result = await request<{ model: string; elapsedMs: number }>("ai/test", { method: "POST", body: JSON.stringify(aiPayload()) });
    testPassed.value = true;
    aiMessageOk.value = true;
    aiMessage.value = `${result.model} 连接正常，耗时 ${result.elapsedMs} ms`;
  } catch (cause) {
    testPassed.value = false;
    aiMessageOk.value = false;
    aiMessage.value = cause instanceof Error ? cause.message : "连接失败，请检查 Key 是否正确";
  } finally {
    testing.value = false;
  }
}
async function saveAiConfig() {
  saving.value = true;
  aiMessage.value = "";
  try {
    await request("ai/settings", {
      method: "PUT",
      body: JSON.stringify({ enabled: true, defaultProfileId: "new-guide", profiles: [{ id: "new-guide", name: "DeepSeek", ...aiPayload() }] })
    });
    if (status.value) status.value = { ...status.value, aiConfigured: true };
  } catch (cause) {
    aiMessageOk.value = false;
    aiMessage.value = cause instanceof Error ? cause.message : "保存失败，请稍后重试";
  } finally {
    saving.value = false;
  }
}

/* ---------- 家庭创建 ---------- */
const familyName = ref("");
const creatingFamily = ref(false);
const familyMessage = ref("");
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;
async function copyUserId() {
  try {
    await navigator.clipboard.writeText(props.userId);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = props.userId;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    try { document.execCommand("copy"); } catch { /* 忽略 */ }
    textarea.remove();
  }
  copied.value = true;
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copied.value = false), 2000);
}
async function createFamily() {
  const name = familyName.value.trim();
  if (!name || creatingFamily.value) return;
  creatingFamily.value = true;
  familyMessage.value = "";
  try {
    await request("families", { method: "POST", body: JSON.stringify({ name }) });
    if (status.value) status.value = { ...status.value, hasFamily: true };
    emit("family-created");
  } catch (cause) {
    familyMessage.value = cause instanceof Error ? cause.message : "创建失败，请稍后重试";
  } finally {
    creatingFamily.value = false;
  }
}

/* ---------- 完成与关闭 ---------- */
const dismissing = ref(false);
async function finishGuide() {
  dismissing.value = true;
  try {
    await request("setup/guide-dismissed", { method: "PUT" });
  } catch { /* 标记失败不影响关闭 */ }
  dismissing.value = false;
  emit("close");
}
function closeGuide() {
  stopOcrPolling();
  emit("close");
}

onMounted(async () => {
  void loadAiPreset();
  try {
    status.value = await request<SetupGuideStatus>("setup/status");
    if (status.value.ocrInstalling) startOcrPolling();
  } catch {
    status.value = { ocrInstalled: true, ocrInstalling: false, aiConfigured: true, hasFamily: true, guideDismissed: true };
  }
});
onBeforeUnmount(stopOcrPolling);
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop setup-guide-backdrop" @click.self="closeGuide">
      <section class="modal setup-guide-panel" role="dialog" aria-modal="true" aria-label="欢迎使用家藏">
        <header class="setup-guide-header">
          <div class="setup-guide-title">
            <span class="setup-guide-title-icon" aria-hidden="true"><PartyPopper :size="18" /></span>
            <h3>欢迎使用家藏</h3>
          </div>
          <button class="setup-guide-close" type="button" aria-label="稍后再说" title="稍后再说" @click="closeGuide"><X :size="18" /></button>
        </header>

        <div class="setup-guide-body">
          <p class="setup-guide-lead">
            <template v-if="current === 'welcome'">拍照录入物品、自动识别保质期，需要几步简单准备，全程约 5 分钟，只需配置一次。</template>
            <template v-else-if="current === 'ocr'">OCR 负责把拍到的商品图片在本地转成文字，照片不上传云端。</template>
            <template v-else-if="current === 'ai'">AI 负责把识别结果整理成名称、品牌与日期，推荐使用 DeepSeek。</template>
            <template v-else-if="current === 'family'">物品按家庭分组管理，成员各自加入、共享库存与临期提醒。</template>
            <template v-else>准备工作已完成，可以开始录入第一件物品了。</template>
          </p>
          <div class="setup-guide-progress" aria-hidden="true">
            <span
              v-for="(step, index) in steps"
              :key="step"
              :class="{ active: current === step, done: stepIndex > index || current === 'done' }"
            ></span>
            <small>{{ progressLabel }}</small>
          </div>

          <template v-if="current === 'welcome'">
            <div class="setup-guide-intro">
              <article><ScanText :size="20" /><div><strong>安装 OCR 识别环境</strong><span>在本机识别商品图片文字，无需联网</span></div></article>
              <article><Bot :size="20" /><div><strong>配置 AI 提取服务</strong><span>把文字整理成名称、品牌、日期，可跳过稍后再配</span></div></article>
              <article><Home :size="20" /><div><strong>创建家庭分组</strong><span>管理员创建，普通成员由管理员邀请加入</span></div></article>
            </div>
            <div class="setup-guide-actions">
              <button class="primary-button" type="button" @click="next">开始设置<ChevronRight :size="16" /></button>
              <button class="secondary-action" type="button" @click="closeGuide">稍后再说</button>
            </div>
          </template>

          <template v-else-if="current === 'ocr'">
            <h4 class="setup-guide-step-title"><Cpu :size="18" />{{ stepMeta.ocr.title }}</h4>
            <div v-if="status?.ocrInstalled" class="setup-guide-status ok"><CheckCircle2 :size="18" /><span>OCR 环境已就绪</span></div>
            <div v-else-if="status?.ocrInstalling" class="setup-guide-status busy"><LoaderCircle :size="18" class="spin" /><span>正在安装 OCR 环境，请稍候…</span></div>
            <template v-else-if="canManage">
              <p class="setup-guide-hint">安装在本机运行，需要几分钟下载组件；安装期间可以离开，完成后自动识别新照片。</p>
              <pre v-if="ocrLogTail.length" class="setup-guide-log">{{ ocrLogTail.join("\n") }}</pre>
              <p v-if="ocrError" class="setup-guide-error" role="alert"><CircleAlert :size="15" />{{ ocrError }}</p>
              <div class="setup-guide-actions">
                <button class="primary-button" type="button" @click="installOcr"><ScanText :size="16" />一键安装 OCR</button>
              </div>
            </template>
            <p v-else class="setup-guide-hint">OCR 环境需要应用管理员安装，请联系管理员在“我的 → OCR 环境”中完成。</p>
            <div class="setup-guide-actions">
              <button v-if="status?.ocrInstalled" class="primary-button" type="button" @click="next">下一步<ChevronRight :size="16" /></button>
              <button v-else class="secondary-action" type="button" @click="next">跳过此步</button>
            </div>
          </template>

          <template v-else-if="current === 'ai'">
            <h4 class="setup-guide-step-title"><KeyRound :size="18" />{{ stepMeta.ai.title }}</h4>
            <template v-if="status?.aiConfigured">
              <div class="setup-guide-status ok"><CheckCircle2 :size="18" /><span>AI 服务已配置</span></div>
            </template>
            <template v-else-if="canManage">
              <ol class="setup-guide-tutorial">
                <li>打开 DeepSeek 开放平台（platform.deepseek.com），注册并登录</li>
                <li>进入「API Keys」页面，创建一个新的 API Key 并复制</li>
                <li>把 Key 粘贴到下方输入框，测试通过后保存</li>
              </ol>
              <label class="setup-guide-field">
                <span>DeepSeek API Key</span>
                <input v-model="apiKey" type="password" placeholder="sk-..." autocomplete="off" @input="testPassed = false" />
              </label>
              <p class="setup-guide-hint">服务地址 {{ aiBaseUrl || "读取中…" }} · 模型 {{ aiModel || "读取中…" }}，Key 加密保存在本机。</p>
              <p v-if="aiMessage" class="setup-guide-error" :class="{ ok: aiMessageOk }" role="status"><CircleAlert :size="15" />{{ aiMessage }}</p>
              <div class="setup-guide-actions">
                <button class="secondary-action" type="button" :disabled="testing || saving || !apiKey.trim()" @click="testConnection">
                  <LoaderCircle v-if="testing" class="spin" :size="15" />{{ testing ? "测试中" : "测试连接" }}
                </button>
                <button class="primary-button" type="button" :disabled="saving || testing || !apiKey.trim() || !testPassed" @click="saveAiConfig">
                  <LoaderCircle v-if="saving" class="spin" :size="15" />{{ saving ? "保存中" : "保存" }}
                </button>
              </div>
            </template>
            <p v-else class="setup-guide-hint">AI 服务需要应用管理员配置，请联系管理员在“我的 → AI 解析”中完成；不配置也能手动录入。</p>
            <div class="setup-guide-actions">
              <button v-if="status?.aiConfigured" class="primary-button" type="button" @click="next">下一步<ChevronRight :size="16" /></button>
              <button v-else class="secondary-action" type="button" @click="next">跳过此步</button>
            </div>
          </template>

          <template v-else-if="current === 'family'">
            <h4 class="setup-guide-step-title"><Home :size="18" />{{ stepMeta.family.title }}</h4>
            <template v-if="canManage">
              <p class="setup-guide-hint">创建后你就是家庭管理员，可以在“我的 → 家庭分组”中添加成员、地点和存放位置。</p>
              <label class="setup-guide-field">
                <span>家庭名称</span>
                <input v-model="familyName" type="text" placeholder="例如：三口之家" maxlength="30" @keydown.enter.prevent="createFamily" />
              </label>
              <p v-if="familyMessage" class="setup-guide-error" role="alert"><CircleAlert :size="15" />{{ familyMessage }}</p>
              <div class="setup-guide-actions">
                <button class="primary-button" type="button" :disabled="creatingFamily || !familyName.trim()" @click="createFamily">
                  <LoaderCircle v-if="creatingFamily" class="spin" :size="15" />创建家庭
                </button>
              </div>
            </template>
            <template v-else>
              <p class="setup-guide-hint">家庭由应用管理员创建。请把下面的用户 ID 提供给管理员，由管理员在“我的 → 家庭分组”中添加你。</p>
              <div class="setup-guide-uid">
                <code>{{ userId }}</code>
                <button class="secondary-action" type="button" @click="copyUserId"><Copy :size="14" />{{ copied ? "已复制" : "复制" }}</button>
              </div>
            </template>
            <div class="setup-guide-actions">
              <button class="primary-button" type="button" @click="next">下一步<ChevronRight :size="16" /></button>
            </div>
          </template>

          <template v-else>
            <h4 class="setup-guide-step-title ok"><CheckCircle2 :size="18" />准备就绪</h4>
            <div class="setup-guide-intro">
              <article><ScanText :size="20" /><div><strong>OCR 识别环境</strong><span>{{ status?.ocrInstalled ? "已安装" : "未安装，稍后可到“我的 → OCR 环境”处理" }}</span></div></article>
              <article><Bot :size="20" /><div><strong>AI 提取服务</strong><span>{{ status?.aiConfigured ? "已配置" : "未配置，稍后可到“我的 → AI 解析”处理" }}</span></div></article>
              <article><Home :size="20" /><div><strong>家庭分组</strong><span>{{ status?.hasFamily ? "已创建" : "待管理员创建或邀请后加入" }}</span></div></article>
            </div>
            <div class="setup-guide-actions">
              <button class="primary-button" type="button" :disabled="dismissing" @click="finishGuide">
                <LoaderCircle v-if="dismissing" class="spin" :size="15" />开始使用家藏
              </button>
              <button class="secondary-action" type="button" :disabled="dismissing" @click="closeGuide">下次再说</button>
            </div>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script lang="ts">
export default { name: "SetupGuideModal" };
</script>

<style scoped>
.setup-guide-backdrop { display: flex; align-items: center; justify-content: center; padding: 20px; }
.setup-guide-panel { width: min(520px, 100%); max-height: calc(100vh - 40px); max-height: calc(100dvh - 40px); overflow-y: auto; padding: 20px 22px 22px; }
.setup-guide-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.setup-guide-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
.setup-guide-title-icon { flex: 0 0 auto; width: 34px; height: 34px; border-radius: 10px; display: flex; align-items: center; justify-content: center; background: var(--green-soft); color: var(--green); }
.setup-guide-header h3 { margin: 0; font-size: 17px; }
.setup-guide-close { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid var(--line); border-radius: 9px; background: var(--surface); color: var(--text); cursor: pointer; }
.setup-guide-body { display: grid; gap: 14px; }
.setup-guide-body h4 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; }
.setup-guide-step-title svg { color: var(--green); flex-shrink: 0; }
.setup-guide-step-title.ok svg { color: var(--green); }
.setup-guide-lead { margin: 0; color: var(--muted); font-size: 13.5px; line-height: 1.7; }
.setup-guide-progress { display: flex; align-items: center; gap: 6px; }
.setup-guide-progress span { width: 26px; height: 4px; border-radius: 999px; background: var(--line); transition: background .2s; }
.setup-guide-progress span.active { background: var(--green); }
.setup-guide-progress span.done { background: var(--green); opacity: .45; }
.setup-guide-progress small { margin-left: 4px; color: var(--muted); font-size: 12px; white-space: nowrap; flex-shrink: 0; }
.setup-guide-intro { display: grid; gap: 8px; }
.setup-guide-intro article { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-radius: 12px; background: var(--surface-soft); color: var(--green); }
.setup-guide-intro article div { display: grid; gap: 2px; min-width: 0; }
.setup-guide-intro article strong { color: var(--text); font-size: 14px; }
.setup-guide-intro article span { color: var(--muted); font-size: 12px; line-height: 1.5; }
.setup-guide-status { display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-radius: 12px; font-size: 14px; font-weight: 600; }
.setup-guide-status.ok { background: #e6f4ec; color: var(--green); }
.setup-guide-status.busy { background: var(--green-soft); color: var(--green); }
.setup-guide-log { margin: 0; padding: 10px 12px; border-radius: 10px; background: var(--surface-soft); color: var(--muted); font-size: 12px; line-height: 1.6; max-height: 120px; overflow-y: auto; white-space: pre-wrap; word-break: break-all; }
.setup-guide-tutorial { margin: 0; padding-left: 20px; display: grid; gap: 6px; color: var(--text); font-size: 13.5px; line-height: 1.7; }
.setup-guide-field { display: grid; gap: 6px; }
.setup-guide-field span { color: var(--muted); font-size: 12px; font-weight: 600; }
.setup-guide-field input { width: 100%; min-height: 42px; padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; }
.setup-guide-field input:focus { border-color: var(--green); outline: 0; box-shadow: 0 0 0 3px var(--green-soft); }
.setup-guide-hint { margin: 0; color: var(--muted); font-size: 12.5px; line-height: 1.7; }
.setup-guide-error { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--red); font-size: 12.5px; }
.setup-guide-error.ok { color: var(--green); }
.setup-guide-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.setup-guide-actions button { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.setup-guide-actions button svg { flex-shrink: 0; }
.setup-guide-panel .primary-button { background: var(--green-button, var(--green)); color: #fff; border-color: var(--green); }
.setup-guide-panel .secondary-action { background: var(--surface); color: var(--text); border-color: var(--line-strong); }
.setup-guide-uid { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.setup-guide-uid code { padding: 8px 12px; border-radius: 8px; background: var(--surface-soft); border: 1px solid var(--line); font-size: 13px; overflow-wrap: anywhere; }
.spin { animation: setup-guide-spin 1s linear infinite; }
@keyframes setup-guide-spin { to { transform: rotate(360deg); } }
@media (max-width: 760px), (pointer: coarse) {
  .setup-guide-backdrop { padding: 0; align-items: flex-end; }
  .setup-guide-panel { width: 100%; max-height: 94vh; max-height: 94dvh; border-radius: 18px 18px 0 0; padding-bottom: calc(22px + env(safe-area-inset-bottom)); }
  .setup-guide-actions button { flex: 1 1 auto; justify-content: center; }
}
</style>
