<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue';
import { ChevronDown, LoaderCircle, PackageOpen, PackagePlus, X } from "@lucide/vue";
import StockCard from './StockCard.vue';
import SubscriptionCard from './SubscriptionCard.vue';
import AssetTypeFilter from './AssetTypeFilter.vue';
import FormSelect from './form/FormSelect.vue';
import type { AssetType, Subscription, LowStockItem, InventoryGroup, InventoryItem, Location, StoragePlace } from "../types/api";

const props=defineProps<{
  items: InventoryItem[];
  subscriptions?:Subscription[];
  canManageSubscriptions?:boolean;
  subscriptionBusyId?:string;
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

const assetType=defineModel<AssetType>('assetType',{default:'all'});
const view=defineModel<'summary'|'batches'>('view',{default:'summary'});
const locationOptions = computed(() => [
  { value: '', label: '全部地点' },
  ...(props.locations ?? []).map(location => ({ value: location.id, label: location.name }))
]);
const activeSubscriptions=computed(()=>(props.subscriptions||[]).filter(item=>item.status==='active'));
const physicalCount=computed(()=>view.value==='summary'?(props.groups?.length||0)+(props.depletedLowStock?.length||0):props.inventoryCount);
const visiblePhysicalCount=computed(()=>assetType.value==='subscription'?0:physicalCount.value);
const visibleSubscriptionCount=computed(()=>assetType.value==='physical'?0:activeSubscriptions.value.length);
const entries=computed(()=>{
 const physical=view.value==='summary'?props.groups||[]:props.items;
 return [
  ...(assetType.value==='subscription'?[]:physical.map(item=>({kind:'physical' as const,item,key:'batchId' in item?'batch-'+item.batchId:'group-'+JSON.stringify([item.productId,item.unit])}))),
  ...(assetType.value==='physical'?[]:activeSubscriptions.value.map(item=>({kind:'subscription' as const,item,key:'subscription-'+item.id})))
 ].sort((a,b)=>a.item.name.localeCompare(b.item.name,'zh-CN'));
});
const groupScroll=ref(0);
const selectedGroup=computed(()=>props.groups?.find(group=>group.productId===props.selectedProduct&&(!props.selectedUnit||group.unit===props.selectedUnit)));
function selectGroup(productId:string,unit:string){groupScroll.value=window.scrollY;view.value='batches';emit('select-product',productId,unit);}
async function showSummary(){view.value='summary';emit('select-product','','');await nextTick();window.scrollTo({top:groupScroll.value});}
watch(()=>props.selectedProduct,(value,previous)=>{if(value)view.value='batches';else if(previous)view.value='summary';},{immediate:true});

const emit = defineEmits<{
  (event: "restock", item: LowStockItem): void;
  (event:'edit-subscription',item:Subscription):void;
  (event:'renew-subscription',item:Subscription):void;
  (event:'delete-subscription',item:Subscription):void;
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
        <h2>{{ selectedGroup&&assetType==='physical'?selectedGroup.name:`共 ${visiblePhysicalCount+visibleSubscriptionCount} 项` }}</h2>
        <p class="inventory-count">
          <span v-if="assetType!=='subscription'">实物 {{visiblePhysicalCount}} {{view==='batches'?'个批次':'项'}}</span><span v-if="assetType!=='physical'">订阅 {{visibleSubscriptionCount}} 项</span>
          <span v-if="view==='batches' && inventoryCount > visibleCount">已显示 {{ visibleCount }} 个</span>
        </p>
        <button v-if="lowStockOnly" class="stock-filter" type="button" @click="emit('clear-stock-filter')">
          低库存
          <X :size="13" />
        </button>
      </div>
      <div v-if="assetType!=='subscription' && physicalCount>0" class="intake-mode-switch inventory-view-switch" role="group" aria-label="库存视图">
        <button type="button" :aria-pressed="view==='summary'" :class="{active:view==='summary'}" @click="showSummary">物品汇总</button>
        <button type="button" :aria-pressed="view==='batches'" :class="{active:view==='batches'}" @click="view='batches'">批次明细</button>
      </div>
      <button class="secondary-action" type="button" @click="emit('open-intake')">
        <PackagePlus :size="16" />
        文字录入
      </button>
    </header>

    <div class="asset-list-toolbar">
      <AssetTypeFilter v-model="assetType" :physical="physicalCount" :subscriptions="activeSubscriptions.length" />
      <FormSelect
        v-if="assetType !== 'subscription' && locations?.length"
        class="inventory-location"
        :model-value="selectedLocationId || ''"
        :options="locationOptions"
        aria-label="筛选地点"
        @update:model-value="emit('select-location', $event)"
      />
      <small v-if="assetType === 'all' && (selectedLocationId || selectedStoragePlaceId || lowStockOnly)">地点与库存筛选仅用于实物</small>
    </div>

    <div v-if="assetType!=='subscription' && storagePlaces && storagePlaces.length" class="storage-place-chips" role="tablist" aria-label="按细分存放位置筛选">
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

    <button v-if="view==='batches' && selectedProduct && assetType!=='subscription'" class="stock-filter" type="button" @click="showSummary">返回物品汇总 <X :size="13" /></button>
    <div v-if="!entries.length && !(assetType!=='subscription' && view==='summary' && depletedLowStock?.length)" class="empty-state" role="status">
      <span class="empty-state-icon"><PackageOpen :size="25" aria-hidden="true" /></span>
      <strong>{{ filtered?'没有匹配的物品':assetType==='subscription'?'暂无使用中的订阅':assetType==='physical'?'暂无在库物品':'暂无实物或订阅' }}</strong>
      <span>{{ filtered?'试试其他名称或位置，或清空筛选后查看全部。':'通过“新增”录入实物或订阅，在这里统一查看。' }}</span>
    </div>
    <div v-else class="asset-card-list">
      <template v-if="assetType!=='subscription' && view==='summary'"><article v-for="item in depletedLowStock" :key="item.productId" class="depleted-stock-row"><div><strong>{{item.name}}</strong><p>已用完 · 余量 0{{item.unit}}</p></div><button class="secondary-action" type="button" @click="emit('restock',item)">补货</button></article></template>
      <template v-for="entry in entries" :key="entry.key">
        <SubscriptionCard v-if="entry.kind==='subscription'" :item="entry.item" :can-manage="canManageSubscriptions" :busy="subscriptionBusyId===entry.item.id" @edit="emit('edit-subscription',$event)" @renew="emit('renew-subscription',$event)" @delete="emit('delete-subscription',$event)"/>
        <StockCard v-else :item="entry.item" :busy="'batchId' in entry.item && quickActionBusyId===entry.item.batchId" @select-group="group=>selectGroup(group.productId,group.unit)" @operate="emit('operate',$event)" @quick-consume="(item,mode)=>emit('quick-consume',item,mode)"/>
      </template>
    </div>

    <div v-if="view==='batches' && assetType!=='subscription' && inventoryCount" class="load-more-sentinel">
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

<style scoped>
.depleted-stock-row{border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--surface)}
.inventory-section>.section-heading{gap:12px}.inventory-section>.section-heading .inventory-view-switch button{min-height:32px;font-size:11px}
@media(max-width:760px){.inventory-section>.section-heading{gap:8px}}
</style>
