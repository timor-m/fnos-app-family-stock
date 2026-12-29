<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue';
import { PackageOpen, X, SlidersHorizontal, History } from "@lucide/vue";
import StockCard from './StockCard.vue';
import ListPagination from './ListPagination.vue';
import ListLoadingOverlay from './ListLoadingOverlay.vue';
import SubscriptionCard from './SubscriptionCard.vue';
import StoragePlacePhoto from './StoragePlacePhoto.vue';
import AssetTypeFilter from './AssetTypeFilter.vue';
import SortControl from './SortControl.vue';
import FormSelect from './form/FormSelect.vue';
import LocationTreePicker from './form/LocationTreePicker.vue';
import type { Dashboard, AssetPage, AssetSort, AssetType, Subscription, LowStockItem, InventoryGroup,InventoryItem, Location, StoragePlace } from "../types/api";

const props=defineProps<{
  lowGroups?:Dashboard['lowStockGroups'];
  pageData:AssetPage;
  compact?:boolean;
  pagePending?:boolean;pageError?:string;
  canManageSubscriptions?:boolean;
  subscriptionBusyId?:string;
  selectedProduct?:string;
  selectedUnit?:string;
  selectedProductName?:string;
  filtered: boolean;
  locations?: Location[];
  selectedLocationId?: string;
  includeChildren?: boolean;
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
const filtersOpen = ref(false);
const deviceOptions = [{value:'',label:'全部物品'},{value:'all',label:'全部设备'},{value:'in_use',label:'在用设备'},{value:'idle',label:'闲置设备'},{value:'transferred',label:'已转出设备'},{value:'retired',label:'已报废设备'}];
const activeFilters = computed(() => [
  deviceStatus.value && deviceOptions.find(item => item.value === deviceStatus.value)?.label,
  props.selectedLocationId && props.locations?.find(item => item.id === props.selectedLocationId)?.name,
  props.selectedStoragePlaceId && props.storagePlaces?.find(item => item.id === props.selectedStoragePlaceId)?.name
].filter(Boolean));
const showFilters = computed(() => assetType.value !== 'subscription' && (!props.compact || filtersOpen.value));
watch(showFilters, visible => { if (visible) revealSelectedStorage(); }, {flush:'post'});
function selectGroup(productId:string,unit:string){view.value='batches';emit('select-product',productId,unit);}
function showSummary(){view.value='summary';emit('select-product','','');}
watch(()=>props.selectedProduct,(value,previous)=>{if(value)view.value='batches';else if(previous)view.value='summary';},{immediate:true});

const emit = defineEmits<{
  (event:"open-group", id:string):void;
  (event:"restock-stock",item:InventoryGroup|InventoryItem):void;
  (event: "history"): void;
  (event: "restock", item: LowStockItem): void;
  (event:'edit-subscription',item:Subscription):void;
  (event:'renew-subscription',item:Subscription):void;
  (event:'delete-subscription',item:Subscription):void;
  (event: "open-intake"): void;
  (event: "open-add"): void;
  (event:"select-product",productId:string,unit:string):void;
  (event: "update:page",page:number): void;
  (event: "operate", item: InventoryItem): void;
  (event: "quick-consume", item: InventoryItem, mode: "one" | "all"): void;
  (event: "select-location", locationId: string): void;
  (event: "update:includeChildren", value: boolean): void;
  (event: "select-storage-place", storagePlaceId: string): void;
  (event: "clear-stock-filter"): void;
  (event: "clear-filters"): void;
}>();
</script>

<template>
  <section class="data-section table-section full-section inventory-section">

    <div class="asset-controls">
      <div class="asset-list-toolbar">
        <AssetTypeFilter v-model="assetType" :physical="pageData.physicalCount + (lowGroups?.length || 0)" :subscriptions="pageData.subscriptionCount" />
        <div class="inventory-view-switch" :class="{'is-placeholder':assetType==='subscription'||!pageData.physicalCount}" role="group" aria-label="库存视图">
          <button type="button" :aria-pressed="view==='summary'" :class="{active:view==='summary'}" @click="showSummary">物品汇总</button>
          <button type="button" :aria-pressed="view==='batches'" :class="{active:view==='batches'}" @click="view='batches'">批次明细</button>
        </div>
        <div v-if="compact" class="inventory-tools">
          <button v-if="assetType !== 'subscription'" type="button" class="inventory-filter-toggle"
            :aria-expanded="filtersOpen" :class="{'is-active':activeFilters.length}" @click="filtersOpen=!filtersOpen">
            <SlidersHorizontal :size="14" />筛选<span v-if="activeFilters.length">{{ activeFilters.length }}</span>
          </button>
          <button type="button" aria-label="历史物品" @click="emit('history')"><History :size="15" />历史物品</button>
        </div>
        <button v-if="compact && !showFilters && assetType !== 'subscription' && activeFilters.length"
          class="inventory-applied" type="button" @click="filtersOpen=true">{{ activeFilters.join(' · ') }}</button>
        <div class="inventory-filter-group">
          <FormSelect class="inventory-location inventory-device-status" :class="{'is-placeholder':!showFilters}" v-model="deviceStatus" aria-label="物品与设备状态" :options="deviceOptions" />
          <LocationTreePicker
            v-if="locations?.length"
            class="inventory-location inventory-place-filter" :class="{'is-placeholder':!showFilters}"
            :model-value="selectedLocationId || ''"
            :locations="locations"
            empty-label="全部位置"
            aria-label="筛选位置"
            @update:model-value="emit('select-location', $event)"
          />
          <label v-if="selectedLocationId" class="filter-tree-scope" :class="{'is-placeholder':!showFilters}"><input type="checkbox" :checked="includeChildren===false" @change="emit('update:includeChildren',!($event.target as HTMLInputElement).checked)"/>仅当前位置</label>
          <SortControl v-model="sort" class="inventory-sort" label="库存排序" :fields="['name','date','created']"/>
        </div>
        <div v-if="storagePlaces?.length" class="storage-place-scroll" :class="{ 'has-more': moreStoragePlaces, 'has-previous': previousStoragePlaces, 'is-placeholder':!showFilters }">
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

      <div v-if="lowStockOnly || (view==='batches' && selectedProduct && assetType!=='subscription')" class="inventory-context selected-conditions">
        <button v-if="lowStockOnly" class="stock-filter" type="button" aria-label="清除低库存筛选" @click="emit('clear-stock-filter')">
          低库存 <X :size="13" />
        </button>
        <button v-if="view==='batches' && selectedProduct && assetType!=='subscription'" class="stock-filter"
          type="button" aria-label="返回物品汇总" :title="selectedProductName" @click="showSummary">
          <span>{{selectedProductName || '返回物品汇总'}}</span> <X :size="13" />
        </button>
      </div>
      <slot />
    </div>
    <div v-if="lowGroups?.length" class="asset-card-list">
      <article v-for="group in lowGroups" :key="group.groupId" class="depleted-stock-row asset-card">
        <PackageOpen :size="20"/><div><strong>{{group.name}}</strong><p>补货分组 · 剩余 {{group.quantity}} {{group.unit}} · 阈值 {{group.threshold}} {{group.unit}}</p></div>
        <button class="secondary-action" type="button" @click="emit('open-group',group.groupId)">查看分组</button>
      </article>
    </div>
    <div v-if="!lowGroups?.length || pageData.items.length || pagePending || pageError" class="asset-list-body" :class="{'is-empty':!pageData.items.length&&(pagePending||!pageError)}" :aria-busy="pagePending">
      <div v-if="!pageData.items.length && !pagePending && !pageError" class="empty-state" role="status">
        <span class="empty-state-icon"><PackageOpen :size="25" aria-hidden="true" /></span>
        <strong>{{ filtered?'没有匹配的物品':assetType==='subscription'?'暂无使用中的订阅':assetType==='physical'?'暂无在库物品':'暂无实物或订阅' }}</strong>
        <button v-if="filtered" type="button" class="secondary-action" @click="emit('clear-filters')">清除筛选</button>
        <div v-else class="empty-inventory-actions">
          <button type="button" class="secondary-action" @click="emit('open-intake')">手动录入</button>
          <button type="button" class="secondary-action" @click="emit('open-add')">更多录入方式</button>
        </div>
      </div>
      <div v-else-if="pageData.items.length" class="asset-card-list" :aria-busy="pagePending">
        <template v-for="entry in pageData.items" :key="entry.key">
          <article v-if="entry.kind==='depleted'" class="depleted-stock-row asset-card"><PackageOpen :size="20" aria-hidden="true"/><div><strong :title="entry.item.name">{{entry.item.name}}</strong><p>已用完 · 余量 0{{entry.item.unit}}</p></div><button class="secondary-action" type="button" :aria-label="`补货 ${entry.item.name}`" @click="emit('restock',entry.item)">补货</button></article>
          <SubscriptionCard v-else-if="entry.kind==='subscription'" :item="entry.item" :can-manage="canManageSubscriptions" :busy="subscriptionBusyId===entry.item.id" @edit="emit('edit-subscription',$event)" @renew="emit('renew-subscription',$event)" @delete="emit('delete-subscription',$event)"/>
          <StockCard v-else :item="entry.item" :busy="'batchId' in entry.item && quickActionBusyId===entry.item.batchId" @select-group="group=>selectGroup(group.productId,group.unit)" @operate="emit('operate',$event)" @restock="emit('restock-stock',$event)" @quick-consume="(item,mode)=>emit('quick-consume',item,mode)"/>
        </template>
      </div>
      <ListLoadingOverlay v-if="pagePending" :floating="pageData.items.length>0" />
    </div>

    <div class="asset-pagination"><ListPagination :error="pageError" :page="pageData.page" :total="pageData.total" :page-size="pageData.pageSize" :pending="pagePending" hide-pending-text label="库存分页" @update:page="emit('update:page',$event)"/></div>
  </section>
</template>

<style scoped>
.is-placeholder{visibility:hidden;pointer-events:none}.filter-tree-scope{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);white-space:nowrap}.filter-tree-scope input{margin:0;width:14px;height:14px}
@media(max-width:760px){.filter-tree-scope{grid-column:1/-1;grid-row:4;padding:5px 0}}
.selected-conditions{display:flex;flex-wrap:wrap;gap:6px;margin:6px 18px 0}
.selected-conditions .stock-filter{min-width:0;max-width:100%;min-height:34px;margin:0}
.selected-conditions .stock-filter span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.selected-conditions .stock-filter svg{flex:none}
@media(max-width:760px){.selected-conditions{margin-inline:0}}
.inventory-section .asset-list-toolbar{align-items:center;gap:6px 10px}
.inventory-section .asset-list-toolbar :is(.asset-type-filter,.inventory-view-switch,.inventory-location,.inventory-sort){height:var(--filter-control-height);box-sizing:border-box}
.inventory-section .asset-list-toolbar .asset-type-filter button{min-height:32px}
.inventory-section .asset-list-toolbar .inventory-view-switch button{min-height:28px}
.inventory-section .asset-list-toolbar .inventory-location :deep(.form-select-trigger){height:var(--filter-control-height);min-height:var(--filter-control-height);box-sizing:border-box}
.inventory-section .asset-list-toolbar .inventory-sort :deep(.form-select-trigger){height:calc(var(--filter-control-height) - 2px);min-height:calc(var(--filter-control-height) - 2px)}
.inventory-section .asset-list-toolbar .inventory-sort :deep(.sort-direction){height:calc(var(--filter-control-height) - 2px)}
.inventory-section .asset-controls :deep(.list-tools button){min-height:var(--filter-control-height)}
@media(min-width:761px){
  .inventory-filter-group{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-left:auto;min-width:0}
  .storage-place-scroll,.selected-conditions{order:3;flex-basis:100%;margin:0}
}
.asset-pagination{padding:0 18px 16px}.asset-list-body{position:relative}.asset-list-body.is-empty{min-height:230px}
.empty-inventory-actions{display:flex;justify-content:center;gap:8px;flex-wrap:wrap}
.empty-inventory-actions button{min-height:40px}
.depleted-stock-row > svg{flex:none;width:36px;height:36px;padding:8px;border-radius:9px;background:var(--surface-soft);color:var(--muted)}
.depleted-stock-row > div{flex:1;min-width:0}
.depleted-stock-row strong{font-size:14px;font-weight:600;line-height:1.4}
.depleted-stock-row p{font-size:var(--type-caption);color:var(--muted)}
.depleted-stock-row button{min-height:40px}
.depleted-stock-row{gap:10px;border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--surface)}
.inventory-section>.section-heading{gap:12px}
.inventory-section .asset-list-toolbar>.inventory-view-switch{display:flex;flex:0 0 auto;gap:4px;margin:0;padding:3px;border:1px solid var(--line);border-radius:8px;background:var(--surface-soft)}
.inventory-view-switch button{min-height:30px;border:0;border-radius:5px;padding:0 8px;background:transparent;color:var(--muted);font:inherit;font-size:var(--type-caption);white-space:nowrap;cursor:pointer}
.inventory-view-switch button.active{background:var(--surface);color:var(--green);box-shadow:0 1px 3px rgb(30 50 35 / 7%);font-weight:600}
.storage-place-chips{align-items:center}
.storage-filter-photo{display:inline-flex;align-items:center;flex:0 0 auto;min-width:0;max-width:100%;gap:2px;padding:2px;border:1px solid var(--line-strong);border-radius:999px;background:var(--surface)}
.storage-filter-photo.active{border-color:var(--green);background:var(--green-soft)}
.storage-filter-photo>.storage-filter-label{min-width:0;min-height:26px;border:0;padding:0 9px 0 4px;border-radius:999px;background:transparent;line-height:1.5;overflow-wrap:anywhere}
.storage-filter-photo>.storage-filter-label[aria-pressed="true"]{background:transparent}
.storage-filter-photo>.storage-filter-label:focus-visible{outline:2px solid var(--green);outline-offset:1px}
@media(max-width:760px){.storage-filter-photo{max-width:none}.storage-filter-photo>.storage-filter-label{white-space:nowrap}.storage-place-scroll::before,.storage-place-scroll::after{z-index:1}}
@media(max-width:760px){
  .inventory-view-switch.is-placeholder,.inventory-location.is-placeholder,.storage-place-scroll.is-placeholder{display:none}
  .inventory-filter-group{display:contents}
  .inventory-section .asset-list-toolbar{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 6px}
  .inventory-section .asset-list-toolbar>.asset-type-filter{grid-column:1/-1;grid-row:1;justify-self:start;max-width:calc(100% - 102px)}
  .inventory-sort{grid-column:2;grid-row:1;justify-self:end}
  .inventory-section .asset-list-toolbar>.inventory-view-switch{grid-column:1;grid-row:2;justify-self:start}
  .inventory-tools{grid-column:2;grid-row:2;display:flex;justify-self:end;gap:3px}
  .inventory-tools button,.inventory-applied{display:flex;align-items:center;gap:4px;min-height:34px;border:0;border-radius:7px;background:transparent;color:var(--muted);font-size:var(--type-caption);padding:0 5px;white-space:nowrap}
  .inventory-tools button:is([aria-expanded=true],.is-active),.inventory-applied{background:var(--green-soft);color:var(--green)}
  .inventory-applied{grid-column:1/-1;display:block;max-width:100%;justify-self:start;overflow:hidden;text-overflow:ellipsis;padding-inline:10px}
  .asset-list-toolbar:not(:has(.inventory-view-switch)) > .inventory-applied{grid-column:1;grid-row:2}
  .inventory-section .asset-list-toolbar>.storage-place-scroll{grid-column:1/-1}
  .inventory-section .asset-list-toolbar .inventory-location{grid-row:3;width:100%;min-width:0;max-width:100%}
  .inventory-section .asset-list-toolbar .inventory-device-status{grid-column:1}
  .inventory-section .asset-list-toolbar .inventory-place-filter{grid-column:2}
  .inventory-location :deep(.form-select-trigger){height:36px;min-height:36px;padding:3px 8px;border:1px solid var(--line);border-radius:7px;background:var(--surface)}
  .inventory-section>.section-heading{gap:8px;min-height:0;margin-top:6px;padding:0 0 2px}
  .inventory-section .asset-list-toolbar>.inventory-view-switch{gap:14px;padding:0;border:0;border-radius:0;background:transparent}
  .inventory-view-switch button{position:relative;min-height:30px;padding:0 1px;border-radius:0;font-size:12px}
  .inventory-view-switch button.active{background:transparent;box-shadow:none}
  .inventory-view-switch button.active::after{position:absolute;content:'';height:2px;bottom:0;left:0;right:0;border-radius:2px;background:var(--green)}

}

</style>
