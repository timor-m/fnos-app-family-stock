<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue';
import {formatQuantity} from '../utils/format';
import { ChevronDown, ChevronRight, LoaderCircle, MapPin, PackagePlus, X } from "@lucide/vue";
import InventoryTable from "./InventoryTable.vue";
import type { LowStockItem, InventoryGroup, InventoryItem, Location, StoragePlace } from "../types/api";

const props=defineProps<{
  items: InventoryItem[];
  depletedLowStock?: LowStockItem[];
  groups?:InventoryGroup[];
  selectedProduct?:string;
  selectedUnit?:string;
  filtered: boolean;
  inventoryCount: number;
  visibleCount: number;
  hasMore: boolean;
  loadingMore: boolean;
  locations?: Location[];
  selectedLocationId?: string;
  storagePlaces?: StoragePlace[];
  selectedStoragePlaceId?: string;
  lowStockOnly?: boolean;
  quickActionBusyId?: string;
}>();

const view=defineModel<'summary'|'batches'>('view',{default:'summary'});
const groupScroll=ref(0);
const selectedGroup=computed(()=>props.groups?.find(group=>group.productId===props.selectedProduct&&(!props.selectedUnit||group.unit===props.selectedUnit)));
function selectGroup(productId:string,unit:string){groupScroll.value=window.scrollY;view.value='batches';emit('select-product',productId,unit);}
async function showSummary(){view.value='summary';emit('select-product','','');await nextTick();window.scrollTo({top:groupScroll.value});}
watch(()=>props.selectedProduct,(value,previous)=>{if(value)view.value='batches';else if(previous)view.value='summary';},{immediate:true});

const emit = defineEmits<{
  (event: "restock", item: LowStockItem): void;
  (event: "open-intake"): void;
  (event:"select-product",productId:string,unit:string):void;
  (event: "load-more"): void;
  (event: "operate", item: InventoryItem): void;
  (event: "quick-consume", item: InventoryItem, mode: "one" | "all"): void;
  (event: "select-location", locationId: string): void;
  (event: "select-storage-place", storagePlaceId: string): void;
  (event: "clear-stock-filter"): void;
}>();
</script>

<template>
  <section class="data-section table-section full-section inventory-section">
    <header class="section-heading">
      <div>
        <h2>{{ view==='summary'?`共 ${(groups?.length || 0) + (depletedLowStock?.length || 0)} 项`:selectedGroup?.name || '批次明细' }}</h2>
        <p class="inventory-count">
          <span>共 {{ inventoryCount }} 个在库批次</span>
          <span v-if="view==='batches' && inventoryCount > visibleCount">已显示 {{ visibleCount }} 个</span>
        </p>
        <button v-if="lowStockOnly" class="stock-filter" type="button" @click="emit('clear-stock-filter')">
          低库存
          <X :size="13" />
        </button>
      </div>
      <div class="intake-mode-switch inventory-view-switch" role="group" aria-label="库存视图">
        <button type="button" :aria-pressed="view==='summary'" :class="{active:view==='summary'}" @click="showSummary">物品汇总</button>
        <button type="button" :aria-pressed="view==='batches'" :class="{active:view==='batches'}" @click="view='batches'">批次明细</button>
      </div>
      <button class="secondary-action" type="button" @click="emit('open-intake')">
        <PackagePlus :size="16" />
        文字录入
      </button>
    </header>

    <div v-if="locations && locations.length > 1" class="mobile-location-chips" role="tablist" aria-label="按房屋地点筛选">
      <MapPin :size="14" class="chip-prefix-icon" />
      <button
        type="button"
        :class="{ active: !selectedLocationId }"
        @click="emit('select-location', '')"
      >
        全部地点
      </button>
      <button
        v-for="loc in locations"
        :key="loc.id"
        type="button"
        :class="{ active: selectedLocationId === loc.id }"
        @click="emit('select-location', loc.id)"
      >
        {{ loc.name }}
      </button>
    </div>

    <div v-if="storagePlaces && storagePlaces.length" class="storage-place-chips" role="tablist" aria-label="按细分存放位置筛选">
      <button
        type="button"
        :class="{ active: !selectedStoragePlaceId }"
        @click="emit('select-storage-place', '')"
      >
        全部位置
      </button>
      <button
        v-for="place in storagePlaces"
        :key="place.id"
        type="button"
        :class="{ active: selectedStoragePlaceId === place.id }"
        @click="emit('select-storage-place', place.id)"
      >
        {{ place.name }}
      </button>
    </div>

    <div v-if="view==='summary'" class="inventory-group-summary">
      <p v-if="!groups?.length && !depletedLowStock?.length" class="empty-state">{{ filtered?'没有匹配的物品，试试其他名称或位置':'暂无在库物品' }}</p>
      <article v-for="item in depletedLowStock" :key="item.productId" class="depleted-stock-row">
        <div><strong>{{ item.name }}</strong><p>已用完 · 余量 0{{ item.unit }}</p></div>
        <button class="secondary-action" type="button" @click="emit('restock',item)">补货</button>
      </article>
      <button v-for="group in groups" :key="JSON.stringify([group.productId,group.unit])" class="inventory-group-row" type="button" :aria-label="`${group.name}，在库合计 ${formatQuantity(group.quantity)}${group.unit}，${group.batchCount} 个批次，查看批次明细`" :aria-pressed="selectedProduct===group.productId && selectedUnit===group.unit" @click="selectGroup(group.productId,group.unit)">
        <span class="inventory-group-main">
          <strong>{{ group.name }}</strong>
          <span v-if="group.medicineGenericName || group.brand || group.specification" class="inventory-group-detail">{{ [group.medicineGenericName?`通用名：${group.medicineGenericName}`:'',group.brand,group.specification].filter(Boolean).join(' · ') }}</span>
          <span class="inventory-group-meta"><span :title="group.locations.join('、')">{{ group.locations.join('、') || '未记录位置' }}</span><span>{{ group.batchCount }} 个批次</span></span>
          <span class="inventory-group-expiry">最早已知期限 {{ group.earliestExpiry || '未记录' }}</span>
        </span>
        <span class="inventory-group-amount"><small>在库合计</small><strong>{{ formatQuantity(group.quantity) }}<span>{{ group.unit }}</span></strong></span>
        <ChevronRight class="inventory-group-arrow" :size="16" aria-hidden="true" />
        <small v-if="group.medicine" class="inventory-group-note">包含待核对及过期余量，使用前请查看包装。</small>
      </button>
    </div>
    <button v-if="view==='batches' && selectedProduct" class="stock-filter" type="button" @click="showSummary">返回物品汇总 <X :size="13" /></button>
    <InventoryTable v-if="view==='batches'"
      :items="items"
      :filtered="filtered"
      :quick-action-busy-id="quickActionBusyId"
      show-actions
      @operate="emit('operate', $event)"
      @quick-consume="(item, mode) => emit('quick-consume', item, mode)"
    />

    <div v-if="view==='batches' && inventoryCount" class="load-more-sentinel">
      <button
        v-if="hasMore"
        type="button"
        :disabled="loadingMore"
        @click="emit('load-more')"
      >
        <LoaderCircle v-if="loadingMore" class="spin" :size="15" />
        <ChevronDown v-else :size="15" />
        {{ loadingMore ? "正在加载更多" : "加载更多" }}
      </button>
      <span v-else>已经到底啦</span>
    </div>
  </section>
</template>
