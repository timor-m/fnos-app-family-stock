<script setup lang="ts">
import { History, PackageOpen, PackagePlus } from "@lucide/vue";
import { formatDate, formatDateTime, formatQuantity } from "../utils/format";
import type { InventoryHistoryItem } from "../types/api";

defineProps<{
  items: InventoryHistoryItem[];
  filtered?: boolean;
}>();

const emit = defineEmits<{
  (event: "restock", item: InventoryHistoryItem): void;
  (event: "medicine", item: InventoryHistoryItem): void;
}>();

const operationMap: Record<InventoryHistoryItem["transactionType"], { label: string; tone: string }> = {
  consume: { label: "已耗尽", tone: "neutral" },
  discard: { label: "已丢弃", tone: "danger" },
  transfer_out: { label: "已转移", tone: "warning" },
  adjust: { label: "盘点清零", tone: "neutral" }
};

function operationInfo(type: InventoryHistoryItem["transactionType"]) {
  return operationMap[type] || { label: type, tone: "neutral" };
}

function quantityText(item: InventoryHistoryItem) {
  return `${formatQuantity(item.initialQuantity)} ${item.unit}`;
}

function operationLabel(item: InventoryHistoryItem) {
  return operationInfo(item.transactionType).label;
}

function locationText(item: InventoryHistoryItem) {
  if (item.fromLocationName && item.toLocationName) {
    return `${item.fromLocationName} → ${item.toLocationName}`;
  }
  return item.toLocationName || item.fromLocationName || "未记录地点";
}
</script>

<template>
  <div v-if="!items.length" class="empty-state">
    <PackageOpen :size="32" />
    <strong>{{ filtered ? "没有匹配的历史物品" : "暂无历史物品" }}</strong>
    <span v-if="filtered">换个词，或清掉搜索</span>
    <span v-else>已耗尽、已丢弃或已完全转移的物品会显示在这里</span>
  </div>

  <div v-else class="history-list">
    <article v-for="item in items" :key="item.transactionId" class="history-card">
      <div class="history-symbol">
        <History :size="18" />
      </div>
      <div class="history-main">
        <div class="history-title-row">
          <div>
            <strong>{{ item.name }}</strong>
            <span>
              {{ item.categoryName }}
              <template v-if="item.brand"> · {{ item.brand }}</template>
            </span>
          </div>

        </div>

        <div class="history-meta">
          <span :class="['status-chip', operationInfo(item.transactionType).tone]">
            {{ operationLabel(item) }}
          </span>
          <span>{{ locationText(item) }}</span>
          <span>操作人：{{ item.operatorName || item.operatorUserId }}</span>
          <span>离库：{{ formatDateTime(item.finalizedAt) }}</span>
        </div>

        <div class="history-detail">
          <span>当前剩余 {{ formatQuantity(item.currentQuantity) }} {{ item.unit }}</span>
          <span>到期：{{ formatDate(item.expirationDate) }}</span>
          <span v-if="item.channel">渠道：{{ item.channel }}</span>
          <span v-if="item.unitPrice !== null">单价：¥{{ formatQuantity(item.unitPrice) }}</span>
        </div>
        <p v-if="item.reason" class="history-reason">原因：{{ item.reason }}</p>
          <div class="history-right-actions">
            <div class="history-quantity">原数量 {{ quantityText(item) }}</div>
            <button v-if="item.categoryKey === 'medicine'" type="button" class="secondary-action" @click="emit('medicine',item)">查看药品记录</button>
            <button class="quick-action-btn finish" type="button" @click="emit('restock', item)">
              <PackagePlus :size="13" />补货
            </button>
          </div>
      </div>
    </article>
  </div>
</template>

<style scoped>
.history-main{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px}
.history-title-row{grid-column:1;grid-row:1;min-width:0}
.history-title-row>div{min-width:0;overflow-wrap:anywhere}
.history-right-actions{grid-column:2;grid-row:1}
.history-meta,.history-detail,.history-reason{grid-column:1/-1;min-width:0;overflow-wrap:anywhere}
@media(max-width:760px){
.history-list{gap:8px}
.history-list>.history-card{grid-template-columns:32px minmax(0,1fr);gap:7px 8px;border:1px solid var(--line);border-radius:10px;background:var(--surface);padding:10px}
.history-symbol{width:32px;height:32px;border-radius:8px;grid-column:1;grid-row:1}
.history-main{display:contents}
.history-title-row{grid-column:2;grid-row:1;display:block}
.history-title-row strong{font-size:14px;font-weight:600;line-height:1.4}
.history-title-row span{font-size:var(--type-caption);line-height:1.5;margin-top:2px}
.history-meta,.history-detail{grid-column:1/-1;margin-top:0;gap:4px 8px;font-size:var(--type-caption);line-height:1.6}
.history-meta .status-chip{padding:2px 5px;font-size:var(--type-caption);line-height:1.5}
.history-reason{margin:0;padding:6px 8px;font-size:var(--type-caption);line-height:1.6}
.history-right-actions{grid-column:1/-1;grid-row:auto;gap:8px;margin-top:1px;padding-top:8px;border-top:1px solid var(--line)}
.history-quantity{flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere;font-size:var(--type-caption);font-weight:500;color:var(--muted)}
.history-right-actions button{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:32px;padding:4px 8px;border-radius:7px;font-size:var(--type-caption);line-height:1.5;max-width:100%;white-space:normal}
}
</style>
