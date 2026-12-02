<script setup lang="ts">
import {draftNeedsAction,inventoryExpiry} from '../utils/inventory-presentation';
import { formatDate, formatDateTime, formatQuantity } from '../utils/format';
import { computed } from "vue";
import { Camera, CheckCircle2, ChevronRight, MessageSquare, TriangleAlert } from "@lucide/vue";
import { feedbackStatus, type FeedbackTicket } from '../utils/feedback-service';
import ModalFrame from "./form/ModalFrame.vue";
import type { Dashboard, IntakeDraft, InventoryItem } from "../types/api";

const props = defineProps<{
  open: boolean;
  intakeDrafts: IntakeDraft[];
  dashboard?: Dashboard | null;
  feedbackUpdates?: FeedbackTicket[];
}>();

const pendingDrafts = computed(() =>
  props.intakeDrafts.filter((item) => !["completed", "cancelled"].includes(item.status))
);

const draftSections=computed(()=>[
  {label:'录入任务',items:pendingDrafts.value.filter(draftNeedsAction)},
  {label:'后台处理中',items:pendingDrafts.value.filter(item=>!draftNeedsAction(item))}
]);
const emit = defineEmits<{
  (event: "close"): void;
  (event: "show-subscriptions"): void;
  (event: "show-expiry"): void;
  (event: "show-low-stock"): void;
  (event: "open-medicine", item: InventoryItem): void;
  (event: "open-intake", intakeId: string): void;
  (event: "open-feedback", number: string): void;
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

const inventoryReminderCount = computed(() =>
  (props.dashboard && props.dashboard.summary.expiringCount + props.dashboard.summary.expiredCount > 0 ? 1 : 0) +
  (props.dashboard?.summary.lowStockCount ? 1 : 0) +
  (props.dashboard?.medicineReview?.length || 0)
);
const hasPending = computed(() => Boolean(props.dashboard?.subscriptionReminders?.length) || pendingDrafts.value.length > 0 || inventoryReminderCount.value > 0 || Boolean(props.feedbackUpdates?.length));
const showSectionHeadings = computed(() =>
  Number(inventoryReminderCount.value > 0) + Number(Boolean(props.feedbackUpdates?.length)) +
  draftSections.value.filter(section => section.items.length).length > 1
);
const description = computed(() => [
  pendingDrafts.value.length ? `${pendingDrafts.value.length} 条录入任务` : "",
  inventoryReminderCount.value ? `${inventoryReminderCount.value} 项库存提醒` : "",
  props.feedbackUpdates?.length ? `${props.feedbackUpdates.length} 条反馈更新` : "",
  props.dashboard?.subscriptionReminders?.length ? `${props.dashboard.subscriptionReminders.length} 项待续费` : ""
].filter(Boolean).join(" · ") || "临期、库存和录入任务集中查看");
</script>

<template>
  <ModalFrame :open="open" title="待处理" :description="description" title-id="messages-title" panel-class="message-modal" @close="emit('close')">
    <div class="message-content">
      <section v-if="feedbackUpdates?.length" class="message-section">
        <h3 v-if="showSectionHeadings">反馈更新 <span>{{ feedbackUpdates.length }}</span></h3>
        <div class="message-list">
          <button v-for="item in feedbackUpdates" :key="item.number" type="button" @click="emit('open-feedback', item.number)">
            <div class="message-reminder-icon"><MessageSquare :size="18" /></div>
            <div class="task-main"><strong>{{ item.title }}</strong><span>{{ item.number }} · {{ feedbackStatus[item.status] || item.status }} · 有新回复或进展</span><time :datetime="item.updatedAt">{{ formatDateTime(item.updatedAt) }}</time></div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
        </div>
      </section>
      <section v-if="dashboard?.subscriptionReminders?.length" class="message-section">
        <h3>订阅续费 <span>{{dashboard.subscriptionReminders.length}}</span></h3><div class="message-list"><button v-for="item in dashboard.subscriptionReminders" :key="item.id" type="button" @click="emit('show-subscriptions')"><div class="message-reminder-icon"><TriangleAlert :size="18"/></div><div class="task-main"><strong>{{item.name}}</strong><span>{{item.currency}} {{(item.amountCents/100).toFixed(2)}} · {{item.nextPaymentDate}} · {{item.daysRemaining<0?'已逾期':item.daysRemaining===0?'今天付费':'即将续费'}}</span></div><ChevronRight class="message-arrow" :size="16"/></button></div>
      </section>
      <section v-if="inventoryReminderCount" class="message-section">
        <h3 v-if="showSectionHeadings">库存提醒 <span>{{ inventoryReminderCount }}</span></h3>
        <div class="message-list">
          <button v-if="dashboard && dashboard.summary.expiringCount + dashboard.summary.expiredCount" type="button" @click="emit('show-expiry')">
            <div class="message-reminder-icon"><TriangleAlert :size="18" /></div>
            <div class="task-main"><strong>核对临期与过期物品</strong><span>{{ dashboard.summary.expiredCount }} 个已过期 · {{ dashboard.summary.expiringCount }} 个临期，查看并处理</span></div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
          <button v-if="dashboard?.summary.lowStockCount" type="button" @click="emit('show-low-stock')">
            <div class="message-reminder-icon"><TriangleAlert :size="18" /></div>
            <div class="task-main"><strong>核对低库存</strong><span>{{ dashboard.summary.lowStockCount }} 种物品达到提醒阈值，检查是否需要补充</span></div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
          <button v-for="item in dashboard?.medicineReview || []" :key="item.batchId" type="button" @click="emit('open-medicine', item)">
            <div class="message-reminder-icon"><TriangleAlert :size="18" /></div>
            <div class="task-main">
              <strong>{{ item.name }} · {{ item.medicine?.configured ? '核对包装状态或期限' : '确认实际包装' }}</strong>
              <span>{{ item.locationName }}{{ item.storagePlaceName ? ` · ${item.storagePlaceName}` : '' }} · {{ formatQuantity(item.quantity) }}{{ item.unit }} · {{ inventoryExpiry(item).label }} {{ formatDate(inventoryExpiry(item).date) }}</span>
            </div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
        </div>
      </section>

      <template v-for="section in draftSections" :key="section.label">
        <section v-if="section.items.length" class="message-section">
          <h3 v-if="showSectionHeadings">{{ section.label }} <span>{{ section.items.length }}</span></h3>
          <div class="message-list">
            <button v-for="item in section.items" :key="item.id" type="button" @click="emit('open-intake', item.id)">
              <div class="task-image-count"><Camera :size="18" /><span>{{ item.imageCount }}</span></div>
              <div class="task-main">
                <strong>{{ intakeName(item) }}</strong>
                <span>{{ item.categoryName || '未分类' }} · {{ item.completedJobCount }}/{{ item.imageCount }} 张已处理</span>
                <div class="message-task-meta">
                  <span :class="['status-chip', intakeStatus(item).tone]">{{ intakeStatus(item).label }}</span>
                  <time :datetime="item.updatedAt">{{ formatDateTime(item.updatedAt) }}</time>
                </div>
              </div>
              <ChevronRight class="message-arrow" :size="16" />
            </button>
          </div>
        </section>
      </template>

      <div v-if="!hasPending" class="empty-state message-empty">
        <CheckCircle2 :size="32" />
        <strong>暂无待处理事项</strong>
        <span>反馈更新、订阅续费、临期、低库存、药品核对及录入任务会显示在这里</span>
      </div>
    </div>
  </ModalFrame>
</template>
