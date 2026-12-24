<script setup lang="ts">
import { computed } from "vue";
import { Camera, CheckCircle2, ChevronDown } from "@lucide/vue";
import ListPagination from "./ListPagination.vue";
import { formatDateTime } from "../utils/format";
import type { IntakeDraft, OcrStatus, SessionUser } from "../types/api";

const props = withDefaults(defineProps<{
  intakeDrafts: IntakeDraft[];
  ocrStatus: OcrStatus | null;
  session: SessionUser | null;
  refreshing: boolean;
  page?: number;
  total?: number;
  pageSize?: number;
  status?: string;
  intakeError?: string;
}>(), { page: 1, pageSize: 20, status: 'all', intakeError: '' });
const totalCount = computed(() => props.total ?? props.intakeDrafts.length);
const statuses = [{value:'all',label:'全部'},{value:'review',label:'待处理'},{value:'processing',label:'处理中'},{value:'completed',label:'已入库'}];

const emit = defineEmits<{
  (event: "open-runtime"): void;
  (event: "open-manual"): void;
  (event: "update:page", page: number): void;
  (event: "update:status", status: string): void;
  (event: "retry-intakes"): void;
  (event: "open-photo-intake", intakeId?: string): void;
}>();

const ocrQueueSummary = computed(() => {
  const queue = props.ocrStatus?.queue;
  if (!queue) return "进度：暂无任务";
  return `进度：${queue.processing} 处理中 / ${queue.queued} 待执行（含等待与重试） / ${queue.failed} 近24小时失败`;
});

const ocrReadySummary = computed(() => {
  const worker = props.ocrStatus?.worker;
  if (!worker) return "等待 OCR 状态";
  return `${worker.modelVersion || "PP-OCRv4 mobile"} · ${ocrQueueSummary.value}`;
});

const canManageRuntime = computed(() => props.session?.isAdmin ||
  (props.session?.authenticated === false && props.session.uid === 'local-owner'));

const ocrInstalling = computed(() => {
  return props.ocrStatus?.installer?.running || props.ocrStatus?.installer?.state === "installing";
});

function intakeStatus(item: IntakeDraft) {
  const stage = item.processingStage || item.status;
  const states: Record<string, { label: string; tone: string }> = {
    draft: { label: "草稿", tone: "neutral" },
    queued: { label: "等待识别", tone: "notice" },
    waiting_runtime: { label: "未装 OCR · 可手动入库", tone: "warning" },
    ocr_processing: { label: "正在识别照片文字", tone: "notice" },
    rule_parsing: { label: "正在整理识别结果", tone: "notice" },
    ai_queued: { label: "等待 AI 帮忙填表", tone: "notice" },
    ai_processing: { label: "AI 正在帮忙填表", tone: "notice" },
    retry_wait: { label: "等待重试", tone: "warning" },
    needs_review: { label: "待核对", tone: "success" },
    failed: { label: "识别失败 · 可手动填写", tone: "danger" },
    completed: { label: "已入库", tone: "success" }
  };
  return states[stage] || { label: stage, tone: "neutral" };
}

function intakeName(item: IntakeDraft) {
  return typeof item.userValues.name === "string" && item.userValues.name
    ? item.userValues.name
    : `${item.categoryName || "商品"}拍照草稿`;
}
</script>

<template>
  <section class="intake-task-view">
    <section class="data-section intake-task-section">
      <header class="section-heading">
        <div>
          <h2>录入草稿 <small>共 {{ totalCount }} 条</small></h2>
          <p>上传成功后可以关闭页面，后台任务不会丢失</p>
        </div>
        <button class="secondary-action" type="button" @click="emit('open-photo-intake')">
          <Camera :size="16" />新建拍照录入
        </button>
      </header>

      <div v-if="ocrStatus && !ocrStatus.worker.ready" class="ocr-hint">
        <span>{{ocrInstalling ? '识别环境安装中' : '图片识别未就绪'}}</span>
        <button type="button" @click="emit('open-manual')">文字录入</button>
        <button v-if="canManageRuntime" type="button" @click="emit('open-runtime')">运行状态</button>
        <span v-else>请联系管理员</span>
      </div>
      <div class="intake-task-filters" role="group" aria-label="录入任务筛选">
        <button v-for="option in statuses" :key="option.value" type="button" :aria-pressed="status===option.value" :disabled="refreshing" @click="emit('update:status', option.value)">{{ option.label }}</button>
      </div>
      <p v-if="intakeError" class="intake-task-error" role="alert"><span>{{ intakeError }}</span><button type="button" :disabled="refreshing" @click="emit('retry-intakes')">重试</button></p>
      <div v-if="intakeDrafts.length" class="intake-task-list">
        <button
          v-for="item in intakeDrafts"
          :key="item.id"
          type="button"
          @click="emit('open-photo-intake', item.id)"
        >
          <div class="task-image-count"><Camera :size="19" /><span>{{ item.imageCount }}</span></div>
          <div class="task-main">
            <strong>{{ intakeName(item) }}</strong>
            <span>
              {{ item.categoryName || "未分类" }} ·
              {{ item.completedJobCount }}/{{ item.imageCount }} 张已处理 ·
              {{ formatDateTime(item.updatedAt) }}
            </span>
          </div>
          <span :class="['status-chip', intakeStatus(item).tone]">{{ intakeStatus(item).label }}</span>
          <ChevronDown class="task-arrow" :size="17" />
        </button>
      </div>
      <div v-else-if="!intakeError" class="empty-state">
        <Camera :size="30" />
        <strong>{{ refreshing ? '正在加载录入任务' : status==='all' ? '还没有拍照录入任务' : '暂无这类录入任务' }}</strong>
        <span>{{ status==='all' ? (ocrStatus && !ocrStatus.worker.ready ? '可先用文字录入，或上传图片后手动填写' : '拍摄包装、标签和日期后，识别会在后台运行') : '切换筛选可查看其他任务' }}</span>
      </div>
      <div class="intake-task-pagination"><ListPagination :error="intakeError" :page="page" :total="totalCount" :page-size="pageSize" :pending="refreshing" label="录入任务分页" @update:page="emit('update:page', $event)" /></div>
    </section>
    <div v-if="ocrStatus?.worker.ready" class="ocr-runtime-banner ready">
      <CheckCircle2 :size="20" />
      <div>
        <strong>{{ ocrStatus.worker.engine || "RapidOCR" }} 已就绪</strong>
        <span>{{ ocrReadySummary }}</span>
      </div>
    </div>

  </section>
</template>

<style scoped>
.intake-task-filters{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:0 18px 12px}
.intake-task-filters button{position:relative;border:1px solid var(--line);border-radius:7px;padding:0 10px;height:var(--filter-control-height);background:var(--surface);color:var(--muted);font:inherit;font-size:var(--type-caption);cursor:pointer}
.intake-task-filters button[aria-pressed=true]{background:var(--green-soft);color:var(--green);border-color:var(--green);font-weight:600}
.intake-task-filters button:focus-visible{outline:2px solid var(--green);outline-offset:3px}.intake-task-filters button:disabled{opacity:.5;cursor:default}.intake-task-section h2 small{font-weight:400;color:var(--muted);font-size:var(--type-caption);white-space:nowrap}
.intake-task-pagination{padding:0 18px 14px}
.intake-task-error{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0;padding:4px 18px 12px;color:var(--red);font-size:12px;line-height:1.6}.intake-task-error>span{min-width:0;overflow-wrap:anywhere}.intake-task-error button{position:relative;flex-shrink:0;border:1px solid var(--line);border-radius:7px;background:var(--surface);color:var(--text);height:30px;padding:0 10px;font:inherit;cursor:pointer}.intake-task-error button:disabled{opacity:.45;cursor:default}.intake-task-error button:focus-visible{outline:2px solid var(--green);outline-offset:3px}
@media(max-width:760px){.intake-task-filters{padding:0 12px 10px;gap:6px}.intake-task-filters button::before{content:'';position:absolute;inset:-5px 0}.intake-task-pagination{padding:0 12px 12px}.intake-task-error{padding:4px 12px 12px}.intake-task-error button::before{content:'';position:absolute;inset:-5px 0}}

.ocr-hint{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin:0 12px 10px;padding:2px 8px;border-radius:8px;background:var(--amber-soft);color:var(--amber);font-size:var(--type-caption)}
.ocr-hint span{margin-right:auto}
.ocr-hint button{min-height:36px;border:0;padding:0 4px;background:transparent;color:var(--green);font:inherit;cursor:pointer}
@media(max-width:760px){
 .intake-task-section>.section-heading{display:flex;align-items:center;justify-content:space-between;padding:12px;gap:6px}
 .intake-task-section>.section-heading p{display:none}
 .intake-task-section>.section-heading .secondary-action{flex:none;padding-inline:8px}
 .intake-task-filters{gap:4px}
 .intake-task-filters button{height:34px;padding-inline:7px}
 .intake-task-filters button::before{inset:0}
}
</style>
