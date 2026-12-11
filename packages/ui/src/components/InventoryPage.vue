<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import { PackageOpen, X } from "@lucide/vue";
import StockCard from './StockCard.vue';
import ListPagination from './ListPagination.vue';
import SubscriptionCard from './SubscriptionCard.vue';
import StoragePlacePhoto from './StoragePlacePhoto.vue';
import AssetTypeFilter from './AssetTypeFilter.vue';
import SortControl from './SortControl.vue';
import FormSelect from './form/FormSelect.vue';
import type { AssetPage, AssetSort, AssetType, Subscription, LowStockItem, InventoryItem, Location, StoragePlace } from "../types/api";

const props=defineProps<{
  pageData:AssetPage;
  pagePending?:boolean;pageError?:string;
  canManageSubscriptions?:boolean;
  subscriptionBusyId?:string;
  selectedProduct?:string;
  selectedUnit?:string;
  selectedProductName?:string;
  filtered: boolean;
  locations?: Location[];
  selectedLocationId?: string;
  storagePlaces?: StoragePlace[];
  selectedStoragePlaceId?: string;
  lowStockOnly?: boolean;
  quickActionBusyId?: string;
}>();

const storageChips=ref<HTMLElement|null>(null);
const moreStoragePlaces=ref(false);
const previousStoragePlaces=ref(false);
let storageResize:ResizeObserver|undefined;
function updateStorageOverflow(){
  const el=storageChips.value;
  previousStoragePlaces.value=Boolean(el&&el.scrollLeft>1);
  moreStoragePlaces.value=Boolean(el&&el.scrollWidth-el.clientWidth-el.scrollLeft>1);
}
function revealSelectedStorage(){
  const el=storageChips.value;
  if(el&&window.matchMedia('(max-width: 760px)').matches){
    const selected=el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(selected){
      const strip=el.getBoundingClientRect(),button=(selected.closest('.storage-filter-photo')||selected).getBoundingClientRect();
      // Keep the selected label clear of both 24px edge hints, without scrolling the page.
      if(button.left<strip.left+24)el.scrollLeft+=button.left-strip.left-24;
      else if(button.right>strip.right-24)el.scrollLeft+=button.right-strip.right+24;
    }
  }
  updateStorageOverflow();
}
watch(storageChips,el=>{
  storageResize?.disconnect();
  if(el&&typeof ResizeObserver!=='undefined'){
    storageResize=new ResizeObserver(revealSelectedStorage);storageResize.observe(el);
  }
  updateStorageOverflow();
},{flush:'post'});
watch(()=>props.selectedLocationId,()=>{
  if(storageChips.value&&window.matchMedia('(max-width: 760px)').matches)storageChips.value.scrollLeft=0;
  updateStorageOverflow();
},{flush:'post'});
watch(()=>props.selectedStoragePlaceId,revealSelectedStorage,{flush:'post'});
watch(()=>props.storagePlaces,revealSelectedStorage,{deep:true,flush:'post'});
onBeforeUnmount(()=>storageResize?.disconnect());

const deviceStatus=defineModel<string>('deviceStatus',{default:''});
const sort=defineModel<AssetSort>('sort',{default:'name-asc'});
const assetType=defineModel<AssetType>('assetType',{default:'all'});
const view=defineModel<'summary'|'batches'>('view',{default:'summary'});
const locationOptions = computed(() => [
  { value: '', label: '全部地点' },
  ...(props.locations ?? []).map(location => ({ value: location.id, label: location.name }))
]);
function selectGroup(productId:string,unit:string){view.value='batches';emit('select-product',productId,unit);}
function showSummary(){view.value='summary';emit('select-product','','');}
watch(()=>props.selectedProduct,(value,previous)=>{if(value)view.value='batches';else if(previous)view.value='summary';},{immediate:true});

const emit = defineEmits<{
  (event: "restock", item: LowStockItem): void;
  (event:'edit-subscription',item:Subscription):void;
  (event:'renew-subscription',item:Subscription):void;
  (event:'delete-subscription',item:Subscription):void;
  (event: "open-intake"): void;
  (event:"select-product",productId:string,unit:string):void;
  (event: "update:page",page:number): void;
  (event: "operate", item: InventoryItem): void;
  (event: "quick-consume", item: InventoryItem, mode: "one" | "all"): void;
  (event: "select-location", locationId: string): void;
  (event: "select-storage-place", storagePlaceId: string): void;
  (event: "clear-stock-filter"): void;
}>();
</script>

<template>
  <section class="data-section table-section full-section inventory-section">

    <div class="asset-list-toolbar">
      <FormSelect v-if="assetType!=='subscription'" class="inventory-location inventory-device-status" v-model="deviceStatus" aria-label="物品与设备状态" :options="[{value:'',label:'全部物品'},{value:'all',label:'全部设备'},{value:'in_use',label:'在用设备'},{value:'idle',label:'闲置设备'},{value:'transferred',label:'已转出设备'},{value:'retired',label:'已报废设备'}]" />
      <AssetTypeFilter v-model="assetType" :physical="pageData.physicalCount" :subscriptions="pageData.subscriptionCount" />
      <FormSelect
        v-if="assetType !== 'subscription' && locations?.length"
        class="inventory-location inventory-place-filter"
        :model-value="selectedLocationId || ''"
        :options="locationOptions"
        aria-label="筛选地点"
        @update:model-value="emit('select-location', $event)"
      />
      <SortControl v-model="sort" class="inventory-sort" label="库存排序" :fields="['name','date','created']"/>
      <div v-if="assetType!=='subscription' && pageData.physicalCount>0" class="inventory-view-switch" role="group" aria-label="库存视图">
        <button type="button" :aria-pressed="view==='summary'" :class="{active:view==='summary'}" @click="showSummary">物品汇总</button>
        <button type="button" :aria-pressed="view==='batches'" :class="{active:view==='batches'}" @click="view='batches'">批次明细</button>
      </div>
      <div v-if="assetType !== 'subscription' && storagePlaces?.length" class="storage-place-scroll" :class="{ 'has-more': moreStoragePlaces, 'has-previous': previousStoragePlaces }">
      <div ref="storageChips" class="storage-place-chips" role="group" aria-label="按细分存放位置筛选" @scroll.passive="updateStorageOverflow">
        <button
          type="button"
          :aria-pressed="!selectedStoragePlaceId"
          @click="emit('select-storage-place', '')"
        >
          全部位置
        </button>
        <template v-for="place in storagePlaces" :key="place.id">
        <span v-if="place.hasPhoto" class="storage-filter-photo" :class="{active:selectedStoragePlaceId===place.id}">
          <StoragePlacePhoto :place="place" :description="locations?.find(location=>location.id===selectedLocationId)?.name" :size="26"/>
          <button type="button" class="storage-filter-label" :aria-pressed="selectedStoragePlaceId===place.id" @click="emit('select-storage-place',place.id)">{{place.name}}</button>
        </span>
        <button v-else
          type="button"
          :aria-pressed="selectedStoragePlaceId === place.id"
          @click="emit('select-storage-place', place.id)"
        >
          {{ place.name }}
        </button>
        </template>
      </div>
      </div>
    </div>

    <header v-if="lowStockOnly||(selectedProduct&&selectedProductName&&assetType==='physical')" class="section-heading">
      <div v-if="lowStockOnly||(selectedProduct&&selectedProductName&&assetType==='physical')" class="inventory-context">
        <h2 v-if="selectedProduct&&selectedProductName&&assetType==='physical'">{{selectedProductName}}</h2>
        <button v-if="lowStockOnly" class="stock-filter" type="button" @click="emit('clear-stock-filter')">
          低库存
          <X :size="13" />
        </button>
      </div>
    </header>

    <button v-if="view==='batches' && selectedProduct && assetType!=='subscription'" class="stock-filter" type="button" @click="showSummary">返回物品汇总 <X :size="13" /></button>
    <div v-if="pagePending && !pageData.items.length" class="list-loading" role="status">正在加载…</div>
    <div v-else-if="!pageData.items.length" class="empty-state" role="status">
      <span class="empty-state-icon"><PackageOpen :size="25" aria-hidden="true" /></span>
      <strong>{{ filtered?'没有匹配的物品':assetType==='subscription'?'暂无使用中的订阅':assetType==='physical'?'暂无在库物品':'暂无实物或订阅' }}</strong>
      <span>{{ filtered?'试试其他名称或位置，或清空筛选后查看全部。':'通过“新增”录入实物或订阅，在这里统一查看。' }}</span>
    </div>
    <div v-else class="asset-card-list">
      <template v-for="entry in pageData.items" :key="entry.key">
        <article v-if="entry.kind==='depleted'" class="depleted-stock-row"><div><strong>{{entry.item.name}}</strong><p>已用完 · 余量 0{{entry.item.unit}}</p></div><button class="secondary-action" type="button" @click="emit('restock',entry.item)">补货</button></article>
        <SubscriptionCard v-else-if="entry.kind==='subscription'" :item="entry.item" :can-manage="canManageSubscriptions" :busy="subscriptionBusyId===entry.item.id" @edit="emit('edit-subscription',$event)" @renew="emit('renew-subscription',$event)" @delete="emit('delete-subscription',$event)"/>
        <StockCard v-else :item="entry.item" :busy="'batchId' in entry.item && quickActionBusyId===entry.item.batchId" @select-group="group=>selectGroup(group.productId,group.unit)" @operate="emit('operate',$event)" @quick-consume="(item,mode)=>emit('quick-consume',item,mode)"/>
      </template>
    </div>

    <div class="asset-pagination"><ListPagination :error="pageError" :page="pageData.page" :total="pageData.total" :page-size="pageData.pageSize" :pending="pagePending" label="库存分页" @update:page="emit('update:page',$event)"/></div>
  </section>
</template>

<style scoped>
@media(min-width:761px){.inventory-section>.asset-list-toolbar>.inventory-view-switch{grid-column:1/3;grid-row:2;justify-self:start}.inventory-section>.asset-list-toolbar>.storage-place-scroll{grid-column:1/-1;grid-row:3}.inventory-section>.asset-list-toolbar>.asset-type-filter{justify-self:start;width:fit-content;max-width:100%}}
.inventory-section>.asset-list-toolbar{grid-template-columns:max-content minmax(0,1fr) max-content;align-items:center;gap:6px 10px}.inventory-sort{grid-column:3;grid-row:2}
.asset-pagination{padding:0 18px 16px}.list-loading{padding:30px;text-align:center;color:var(--muted);font-size:12px;min-height:180px;display:grid;place-items:center;margin:0;box-sizing:border-box}
.depleted-stock-row{border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--surface)}
.inventory-section>.section-heading{gap:12px}
.inventory-section>.asset-list-toolbar>.inventory-view-switch{display:flex;flex:0 0 auto;gap:4px;margin:0;padding:3px;border:1px solid var(--line);border-radius:8px;background:var(--surface-soft)}
.inventory-view-switch button{min-height:30px;border:0;border-radius:5px;padding:0 10px;background:transparent;color:var(--muted);font:inherit;font-size:11px;white-space:nowrap;cursor:pointer}
.inventory-view-switch button.active{background:var(--surface);color:var(--green);box-shadow:0 1px 3px rgb(30 50 35 / 7%);font-weight:600}
.storage-place-chips{align-items:center}
.storage-filter-photo{display:inline-flex;align-items:center;flex:0 0 auto;min-width:0;max-width:100%;gap:2px;padding:2px;border:1px solid var(--line-strong);border-radius:999px;background:var(--surface)}
.storage-filter-photo.active{border-color:var(--green);background:var(--green-soft)}
.storage-filter-photo>.storage-filter-label{min-width:0;min-height:26px;border:0;padding:0 9px 0 4px;border-radius:999px;background:transparent;line-height:1.5;overflow-wrap:anywhere}
.storage-filter-photo>.storage-filter-label[aria-pressed="true"]{background:transparent}
.storage-filter-photo>.storage-filter-label:focus-visible{outline:2px solid var(--green);outline-offset:1px}
@media(max-width:760px){.storage-filter-photo{max-width:none}.storage-filter-photo>.storage-filter-label{white-space:nowrap}.storage-place-scroll::before,.storage-place-scroll::after{z-index:1}}
@media(max-width:760px){
  .inventory-section>.asset-list-toolbar{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 84px;gap:6px 8px}
  .inventory-section>.asset-list-toolbar>.asset-type-filter{grid-column:1/3;grid-row:1;flex-wrap:nowrap;justify-self:start}
  .inventory-section>.asset-list-toolbar :deep(.asset-type-filter button){padding-inline:4px}
  .inventory-sort{grid-column:3;grid-row:1;width:84px}
  .inventory-section>.asset-list-toolbar>.inventory-view-switch{grid-column:1/-1;grid-row:3;justify-self:start}
  .inventory-section>.asset-list-toolbar>.storage-place-scroll{grid-column:1/-1;grid-row:4}
  .inventory-section>.asset-list-toolbar>.inventory-location{grid-row:2;width:max-content;max-width:100%;min-width:0}
  .inventory-section>.asset-list-toolbar>.inventory-device-status{grid-column:1;justify-self:start}
  .inventory-section>.asset-list-toolbar>.inventory-place-filter{grid-column:2/4;justify-self:end}
  .inventory-location :deep(.form-select-trigger){gap:2px}.inventory-location :deep(.form-select-trigger>svg){width:12px;flex-shrink:0}

  .inventory-section>.section-heading{gap:8px;min-height:0;margin-top:6px;padding:0 0 2px}
  .inventory-section>.asset-list-toolbar>.inventory-view-switch{gap:14px;padding:0;border:0;border-radius:0;background:transparent}
  .inventory-view-switch button{position:relative;min-height:30px;padding:0 1px;border-radius:0;font-size:12px}
  .inventory-view-switch button.active{background:transparent;box-shadow:none}
  .inventory-view-switch button.active::after{position:absolute;content:'';height:2px;bottom:0;left:0;right:0;border-radius:2px;background:var(--green)}
  .inventory-location :deep(.form-select-trigger){height:30px;min-height:30px;padding:3px 4px;border-radius:7px}
}
@media(max-width:360px){.inventory-section :deep(.asset-type-filter small){display:none}}
</style>
