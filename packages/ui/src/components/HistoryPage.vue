<script setup lang="ts">
import { computed } from "vue";
import ListPagination from "./ListPagination.vue";
import { RefreshCw } from "@lucide/vue";
import InventoryHistoryList from "./InventoryHistoryList.vue";
import type { InventoryHistoryItem } from "../types/api";

const props = withDefaults(defineProps<{
  items: InventoryHistoryItem[];
  refreshing: boolean;
  filtered?: boolean;
  error?: string;
  page?: number;
  total?: number;
  pageSize?: number;
}>(), { page: 1, pageSize: 20 });
const totalCount = computed(() => props.total ?? props.items.length);

const emit = defineEmits<{
  (event: "refresh"): void;
  (event: "update:page", page: number): void;
  (event: "restock", item: InventoryHistoryItem): void;
  (event: "medicine", item: InventoryHistoryItem): void;
}>();
</script>

<template>
  <section class="data-section history-section full-section">
    <header class="section-heading">
      <div>
        <p>{{ filtered ? `匹配 ${totalCount} 个历史物品` : `共 ${totalCount} 个已离库批次` }}</p>
      </div>
      <button class="secondary-action" type="button" :disabled="refreshing" @click="emit('refresh')">
        <RefreshCw :size="16" />
        刷新
      </button>
    </header>

    <p v-if="error" class="inline-error" role="alert">{{ error }}<button type="button" @click="emit('refresh')">重试</button></p>
    <InventoryHistoryList :items="items" :filtered="filtered" @restock="emit('restock', $event)" @medicine="emit('medicine', $event)" />
    <div class="history-pagination"><ListPagination :error="error" :page="page" :total="totalCount" :page-size="pageSize" :pending="refreshing" label="历史物品分页" @update:page="emit('update:page', $event)" /></div>
  </section>
</template>

<style scoped>
.history-pagination{padding:0 18px 14px}
@media(max-width:760px){
.history-section{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;overflow:visible}
.history-section>.section-heading{align-items:center;gap:8px;min-height:30px;padding:0 0 8px}
.history-section>.section-heading p{margin:0;font-size:var(--type-caption);line-height:1.5}
.history-section>.section-heading button{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:30px;padding:4px 8px;border-radius:7px;font-size:var(--type-caption)}
.history-section>.section-heading button svg{width:13px;height:13px}
.history-pagination{padding:0 0 12px}
}
</style>
