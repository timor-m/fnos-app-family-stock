<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Bot, Camera, Database, RefreshCw, ShieldCheck } from "@lucide/vue";
import type { AiStatus, OcrInstallSettings, OcrStatus, SystemStatus } from "../types/api";
import OcrInstallPanel from "./OcrInstallPanel.vue";
import FormSelect from "./form/FormSelect.vue";
import { request } from "../utils/api";

const props = defineProps<{
  ocrStatus: OcrStatus | null;
  aiStatus: AiStatus | null;
  systemStatus: SystemStatus | null;
  refreshing?: boolean;
  error?: string;
  canManage?: boolean;
}>();

const emit = defineEmits<{
  (event: "refresh"): void;
}>();

const runtimeInstalling=ref(false);
watch(()=>props.ocrStatus,value=>{runtimeInstalling.value=!!value?.installer?.running;},{immediate:true});
const mirrorSettings=ref<OcrInstallSettings|null>(null);
const mirrorLoading=ref(false),mirrorSaving=ref(false),mirrorError=ref(""),mirrorMessage=ref("");
const mirrorAddress=computed(()=>mirrorSettings.value?.pipMirror==="custom"
  ? mirrorSettings.value.customPipIndexUrl
  : mirrorSettings.value?.mirrors.find(item=>item.key===mirrorSettings.value?.pipMirror)?.indexUrl);

async function loadMirrors(){
  mirrorLoading.value=true;
  mirrorError.value="";
  try{mirrorSettings.value=await request<OcrInstallSettings>("ocr/settings");}
  catch(error){mirrorError.value=error instanceof Error?error.message:"镜像源读取失败";}
  finally{mirrorLoading.value=false;}
}

async function saveMirror(){
  if(!mirrorSettings.value||mirrorSaving.value||runtimeInstalling.value)return;
  mirrorSaving.value=true;
  mirrorError.value="";
  mirrorMessage.value="";
  try{
    mirrorSettings.value=await request<OcrInstallSettings>("ocr/settings",{
      method:"PUT",
      body:JSON.stringify({pipMirror:mirrorSettings.value.pipMirror,customPipIndexUrl:mirrorSettings.value.customPipIndexUrl})
    });
    mirrorMessage.value="镜像源已保存，下次安装 OCR 环境时生效";
  }catch(error){mirrorError.value=error instanceof Error?error.message:"镜像源保存失败";}
  finally{mirrorSaving.value=false;}
}

watch(()=>props.canManage,canManage=>{if(canManage)void loadMirrors();},{immediate:true});

const gatewayModeLabel = computed(() => {
  if (!props.systemStatus) return "等待系统状态";
  return props.systemStatus.accessMode === "gateway"
    ? `统一网关 · ${props.systemStatus.gatewayPrefix}`
    : `端口模式 · ${props.systemStatus.appPort || "未配置端口"}`;
});

const aiProviderStatusLabel = computed(() => {
  const settings = props.aiStatus?.settings || props.systemStatus?.ai;
  if (!settings) return "等待 AI 状态";
  if (!settings.enabled) return `${settings.provider || "AI"} · 未启用`;
  const configured = "apiKeyConfigured" in settings ? settings.apiKeyConfigured : settings.configured;
  return `${settings.provider} · ${settings.model || "未配置模型"} · ${configured ? "Key 已配置" : "Key 未配置"}`;
});

const aiQueueSummary = computed(() => {
  const queue = props.aiStatus?.queue;
  if (!queue) return "进度：暂无任务";
  return `进度：${queue.processing} 处理中 / ${queue.queued} 待执行（含等待与重试） / ${queue.failed} 近24小时失败`;
});

const ocrQueueSummary = computed(() => {
  const queue = props.ocrStatus?.queue;
  if (!queue) return "进度：暂无任务";
  return `进度：${queue.processing} 处理中 / ${queue.queued} 待执行（含等待与重试） / ${queue.failed} 近24小时失败`;
});

const ocrVersionSummary = computed(() => {
  const worker = props.ocrStatus?.worker;
  if (!worker) return "OCR 运行环境：等待检测";
  const python = worker.pythonVersion || "Python 未检测";
  const runtime = worker.engine==='rapidocr-onnxruntime' ? `ONNX Runtime ${worker.runtimeVersion||'未检测'}` : `OpenVINO ${worker.openvinoVersion||'未检测'}`;
  const rapidocr = worker.rapidocrVersion || "RapidOCR 未检测";
  return `${python} · ${runtime} · ${rapidocr}`;
});

const nodeRuntimeSummary = computed(() => {
  if (!props.systemStatus) return "Node：等待检测";
  return `${props.systemStatus.nodeVersion} · ${props.systemStatus.nodePlatform}/${props.systemStatus.nodeArch}`;
});
</script>

<template>
  <section class="profile-panel runtime-panel">
    <header class="section-heading">
      <div>
        <h2>服务与环境</h2>
        <p>查看连接状态、识别队列与运行版本</p>
      </div>
      <button class="secondary-action" type="button" :disabled="refreshing" @click="emit('refresh')">
        <RefreshCw :size="16" />
        刷新
      </button>
    </header>

    <p v-if="error" class="inline-error" role="alert">{{ error }}<button type="button" @click="emit('refresh')">重试</button></p>
    <div class="runtime-status-grid">
      <article>
        <div class="runtime-status-icon green"><ShieldCheck :size="18" /></div>
        <div>
          <strong>应用访问</strong>
          <span>{{ gatewayModeLabel }}</span>
        </div>
      </article>

      <article>
        <div class="runtime-status-icon blue"><Bot :size="18" /></div>
        <div>
          <strong>AI 整理</strong>
          <span>{{ aiProviderStatusLabel }}</span>
          <code>{{ aiQueueSummary }}</code>
        </div>
      </article>

      <article>
        <div class="runtime-status-icon amber"><Camera :size="18" /></div>
        <div>
          <strong>OCR 状态</strong>
          <span>{{ ocrStatus?.worker.ready ? "RapidOCR 已就绪" : (ocrStatus?.worker.errorMessage ? "识别环境尚未就绪" : "等待 OCR 状态") }}</span>
          <code>{{ ocrQueueSummary }}</code>
          <details v-if="ocrStatus?.worker.errorMessage" class="runtime-error-details"><summary>查看环境详情</summary><p>{{ocrStatus.worker.errorMessage}}</p></details>
        </div>
      </article>

      <article>
        <div class="runtime-status-icon neutral"><Database :size="18" /></div>
        <div>
          <strong>运行版本</strong>
          <span>{{ nodeRuntimeSummary }}</span>
          <code>{{ ocrVersionSummary }}</code>
        </div>
      </article>
    </div>
    <OcrInstallPanel v-if="canManage&&mirrorSettings?.editable" :status="ocrStatus" :can-manage="canManage" @status="value=>runtimeInstalling=!!value.installer?.running" />
    <section v-if="canManage" class="ocr-mirror-settings">
      <header class="mirror-heading"><span class="runtime-status-icon green"><Camera :size="18" aria-hidden="true"/></span><div><h3>OCR 安装设置</h3><p>选择 Python 依赖镜像源</p></div></header>
      <p v-if="mirrorLoading" role="status">正在读取镜像源</p>
      <p v-if="mirrorError" class="inline-error" role="alert">{{ mirrorError }}<button v-if="!mirrorSettings" type="button" @click="loadMirrors">重试</button></p>
      <p v-if="mirrorSettings && !mirrorSettings.editable">Docker 已内置 OCR 环境，依赖随镜像构建。</p>
      <form v-else-if="mirrorSettings" @submit.prevent="saveMirror">
        <p>保存后，下次安装时使用所选镜像源。安装失败可换源后重试。</p>
        <fieldset :disabled="mirrorSaving || runtimeInstalling">
          <label class="field"><span>镜像源</span><FormSelect v-model="mirrorSettings.pipMirror" :options="mirrorSettings.mirrors.map(item=>({value:item.key,label:item.label}))" aria-label="OCR 镜像源" /></label>
          <label v-if="mirrorSettings.pipMirror === 'custom'" class="field"><span>自定义地址</span><input v-model.trim="mirrorSettings.customPipIndexUrl" type="url" maxlength="2048" required placeholder="https://example.com/simple" /></label>
          <p class="mirror-address">{{ mirrorAddress }}</p>
          <button class="primary-button" type="submit">{{ mirrorSaving ? "正在保存" : "保存镜像源" }}</button>
        </fieldset>
        <p v-if="mirrorMessage" role="status">{{ mirrorMessage }}</p>
      </form>
    </section>
  </section>
</template>

<style scoped>
.runtime-panel{display:grid;gap:14px}
.runtime-panel .section-heading{margin-bottom:0}
.runtime-status-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.runtime-status-grid article{display:grid;grid-template-columns:34px minmax(0,1fr);align-items:start;min-width:0;min-height:0;gap:10px;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.runtime-status-grid article>div{min-width:0;overflow-wrap:anywhere}
.runtime-status-grid strong{font-size:13px;line-height:1.5;font-weight:600}
.runtime-status-grid :is(span,code){font:inherit;font-size:var(--type-caption);line-height:1.8;margin-top:4px;color:var(--muted);white-space:normal;overflow-wrap:anywhere}
.runtime-status-grid code{padding:0;background:transparent}
.runtime-error-details{margin-top:7px;color:var(--muted);font-size:var(--type-caption);line-height:1.7}.runtime-error-details summary{cursor:pointer;color:var(--green)}.runtime-error-details p{margin:6px 0 0;overflow-wrap:anywhere}
.runtime-status-icon{width:34px;height:34px;border-radius:9px}
.mirror-heading{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.mirror-heading h3{margin:0;font-size:14px;line-height:1.6}.mirror-heading p{margin:3px 0 0;font-size:var(--type-caption);color:var(--muted)}
.ocr-mirror-settings{margin:0;min-width:0}
.ocr-mirror-settings>p,.ocr-mirror-settings form>p{font-size:12px;line-height:1.8;color:var(--muted);margin:0}
.ocr-mirror-settings form{display:grid;gap:12px;max-width:640px}
.ocr-mirror-settings fieldset{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;margin:0;padding:0;border:0;min-width:0;align-items:end}
.ocr-mirror-settings fieldset .field{grid-column:1/-1}
.mirror-address{overflow-wrap:anywhere;min-width:0;align-self:center;color:var(--muted);font-size:var(--type-caption);line-height:1.7;margin:0}
.ocr-mirror-settings fieldset button{justify-self:end;white-space:nowrap}
@media(max-width:760px){
 .runtime-panel{gap:12px}.runtime-status-grid{grid-template-columns:minmax(0,1fr);gap:8px}
 .runtime-status-grid article{padding:13px;border-radius:10px;gap:9px;grid-template-columns:30px minmax(0,1fr)}
 .runtime-status-grid strong{font-size:12px}.runtime-status-icon{width:30px;height:30px;border-radius:8px}
 .runtime-status-grid :is(span,code){font-size:var(--type-caption);line-height:1.7}
 .ocr-mirror-settings fieldset{grid-template-columns:minmax(0,1fr)}
 .ocr-mirror-settings fieldset button{justify-self:start}
}
</style>
