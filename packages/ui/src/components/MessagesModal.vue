<script setup lang="ts">
import { ref as overlayRef, toRef } from "vue";
import { useOverlay } from "../composables/useOverlay";
import {draftNeedsAction,inventoryExpiry} from '../utils/inventory-presentation';
import {formatDate,formatQuantity} from '../utils/format';
import { computed } from "vue";
import { Camera, CheckCircle2, TriangleAlert, X } from "@lucide/vue";
import { formatDateTime } from "../utils/format";
import type { Dashboard, IntakeDraft, InventoryItem } from "../types/api";

const props = defineProps<{
  open: boolean;
  intakeDrafts: IntakeDraft[];
  dashboard?: Dashboard | null;
}>();

const pendingDrafts = computed(() =>
  props.intakeDrafts.filter((item) => !["completed", "cancelled"].includes(item.status))
);

const draftSections=computed(()=>[
  {label:'需要确认的录入',items:pendingDrafts.value.filter(draftNeedsAction)},
  {label:'后台处理中',items:pendingDrafts.value.filter(item=>!draftNeedsAction(item))}
]);
const emit = defineEmits<{
  (event: "close"): void;
  (event: "show-expiry"): void;
  (event: "show-low-stock"): void;
  (event: "open-medicine", item: InventoryItem): void;
  (event: "open-intake", intakeId: string): void;
}>();

function intakeStatus(item: IntakeDraft) {
  const stage = item.processingStage || item.status;
  const states: Record<string, { label: string; tone: string }> = {
    draft: { label: "草稿", tone: "neutral" },
    queued: { label: "排队中", tone: "notice" },
    waiting_runtime: { label: "等待 OCR 环境", tone: "warning" },
    ocr_processing: { label: "图片识别中", tone: "notice" },
    rule_parsing: { label: "规则解析中", tone: "notice" },
    ai_queued: { label: "等待整理", tone: "notice" },
    ai_processing: { label: "信息整理中", tone: "notice" },
    retry_wait: { label: "等待重试", tone: "warning" },
    needs_review: { label: "待确认", tone: "success" },
    failed: { label: "识别失败", tone: "danger" },
    completed: { label: "已入库", tone: "success" }
  };
  return states[stage] || { label: stage, tone: "neutral" };
}

function intakeName(item: IntakeDraft) {
  return typeof item.userValues.name === "string" && item.userValues.name
    ? item.userValues.name
    : `${item.categoryName || "商品"}拍照草稿`;
}

const overlayPanel = overlayRef<HTMLElement | null>(null);
useOverlay(toRef(props, "open"), overlayPanel, () => emit("close"));
</script>

<template>
  <Teleport to="body">
  <div v-if="open" class="modal-backdrop" @click.self="emit('close')">
    <section ref="overlayPanel" tabindex="-1" class="modal compact-modal message-modal" role="dialog" aria-modal="true" aria-labelledby="messages-title">
      <header class="modal-header">
        <div>
          <h2 id="messages-title">待处理</h2>
          <p>{{ pendingDrafts.length ? `${pendingDrafts.length} 条录入任务` : "暂无录入任务" }}</p>
        </div>
        <button class="icon-button" type="button" aria-label="关闭" @click="emit('close')">
          <X :size="20" />
        </button>
      </header>

      <h3>需要我处理</h3>
      <div class="message-list">
        <button v-if="dashboard && dashboard.summary.expiringCount+dashboard.summary.expiredCount" type="button" @click="emit('show-expiry')"><TriangleAlert :size="20" /><div class="task-main"><strong>核对临期与过期物品</strong><span>{{ dashboard.summary.expiredCount }} 个已过期 · {{ dashboard.summary.expiringCount }} 个临期，查看并处理</span></div></button>
        <button v-if="dashboard?.summary.lowStockCount" type="button" @click="emit('show-low-stock')"><TriangleAlert :size="20" /><div class="task-main"><strong>核对低库存</strong><span>{{ dashboard.summary.lowStockCount }} 种物品达到提醒阈值，检查是否需要补充</span></div></button>
        <button v-for="item in dashboard?.medicineReview || []" :key="item.batchId" type="button" @click="emit('open-medicine',item)"><TriangleAlert :size="20" /><div class="task-main"><strong>{{ item.name }} · {{ item.medicine?.configured?'核对包装状态或期限':'确认实际包装' }}</strong><span>{{ item.locationName }}{{ item.storagePlaceName ? ` · ${item.storagePlaceName}` : '' }} · {{ formatQuantity(item.quantity) }}{{ item.unit }} · {{ inventoryExpiry(item).label }} {{ formatDate(inventoryExpiry(item).date) }} · {{ item.medicine?.configured?'缺失信息保持待核对':'物品已入库，按实物补充包装信息' }}</span></div></button>
      </div>
      <template v-for="section in draftSections" :key="section.label">
      <h3 v-if="section.items.length">{{ section.label }}</h3>
      <div v-if="section.items.length" class="message-list">
        <button
          v-for="item in section.items"
          :key="item.id"
          type="button"
          @click="emit('open-intake', item.id)"
        >
          <div class="task-image-count"><Camera :size="18" /><span>{{ item.imageCount }}</span></div>
          <div class="task-main">
            <strong>{{ intakeName(item) }}</strong>
            <span>
              {{ item.categoryName || "未分类" }} ·
              {{ item.completedJobCount }}/{{ item.imageCount }} 张已处理 ·
              {{ formatDateTime(item.updatedAt) }}
            </span>
          </div>
          <span :class="['status-chip', intakeStatus(item).tone]">{{ intakeStatus(item).label }}</span>
        </button>
      </div>
      </template>
      <div v-if="!pendingDrafts.length && !dashboard?.medicineReview?.length && !dashboard?.summary.expiringCount && !dashboard?.summary.expiredCount && !dashboard?.summary.lowStockCount" class="empty-state compact">
        <CheckCircle2 :size="28" />
        <strong>暂无待处理事项</strong>
        <span>临期、低库存、药品核对及录入任务会显示在这里</span>
      </div>
    </section>
  </div>
  </Teleport>
</template>
