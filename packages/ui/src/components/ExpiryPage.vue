<script setup lang="ts">
import { CalendarCheck } from '@lucide/vue';
import StockCard from './StockCard.vue';
import ListPagination from './ListPagination.vue';
import ListLoadingOverlay from './ListLoadingOverlay.vue';
import SubscriptionCard from './SubscriptionCard.vue';
import SortControl from './SortControl.vue';
import AssetTypeFilter from './AssetTypeFilter.vue';
import type {AssetPage,AssetType,ExpirySort,InventoryGroup,InventoryItem,Subscription} from '../types/api';
defineProps<{pageData:AssetPage;pagePending?:boolean;pageError?:string;filtered:boolean;quickActionBusyId?:string;canManageSubscriptions?:boolean;subscriptionBusyId?:string}>();
const sort=defineModel<ExpirySort>('sort',{default:'date-asc'});
const assetType=defineModel<AssetType>('assetType',{default:'all'});
const emit=defineEmits<{
 (event:"restock-stock",item:InventoryGroup|InventoryItem):void;
 (event:'clear-filters'):void;
 (event:'update:page',page:number):void;
 (event:'operate',item:InventoryItem):void;
 (event:'quick-consume',item:InventoryItem,mode:'one'|'all'):void;
 (event:'edit-subscription',item:Subscription):void;
 (event:'renew-subscription',item:Subscription):void;
 (event:'delete-subscription',item:Subscription):void;
}>();
</script>
<template>
 <section class="data-section table-section full-section expiry-section">
  <div class="asset-controls">
    <div class="asset-list-toolbar"><AssetTypeFilter v-model="assetType" :physical="pageData.physicalCount" :subscriptions="pageData.subscriptionCount"/><SortControl v-model="sort" class="expiry-sort" label="临期排序"/></div>
    <slot />
  </div>
  <div class="asset-list-body" :class="{'is-empty':!pageData.items.length&&(pagePending||!pageError)}" :aria-busy="pagePending">
   <div v-if="!pageData.items.length && !pagePending && !pageError" class="empty-state" role="status"><span class="empty-state-icon"><CalendarCheck :size="25" aria-hidden="true"/></span><strong>{{filtered?'没有匹配的到期事项':assetType==='subscription'?'暂无待续费订阅':assetType==='physical'?'暂无临期或过期批次':'暂无到期或续费事项'}}</strong><button v-if="filtered" type="button" class="secondary-action" @click="emit('clear-filters')">清除筛选</button><span v-else>未来 30 天内到期或已经逾期的事项会显示在这里。</span></div>
   <div v-else-if="pageData.items.length" class="asset-card-list" :aria-busy="pagePending">
    <template v-for="entry in pageData.items" :key="entry.key">
     <SubscriptionCard v-if="entry.kind==='subscription'" :item="entry.item" :can-manage="canManageSubscriptions" :busy="subscriptionBusyId===entry.item.id" @edit="emit('edit-subscription',$event)" @renew="emit('renew-subscription',$event)" @delete="emit('delete-subscription',$event)"/>
     <StockCard v-else-if="entry.kind==='physical'" :item="entry.item" :busy="'batchId' in entry.item && quickActionBusyId===entry.item.batchId" @operate="emit('operate',$event)" @restock="emit('restock-stock',$event)" @quick-consume="(item,mode)=>emit('quick-consume',item,mode)"/>
    </template>
   </div>
   <ListLoadingOverlay v-if="pagePending" :floating="pageData.items.length>0" />
  </div>
  <div class="asset-pagination"><ListPagination :error="pageError" :page="pageData.page" :total="pageData.total" :page-size="pageData.pageSize" :pending="pagePending" hide-pending-text label="临期分页" @update:page="emit('update:page',$event)"/></div>
 </section>
</template>
<style scoped>
.asset-pagination{padding:0 18px 16px}.asset-list-body{position:relative}.asset-list-body.is-empty{min-height:230px}
.expiry-section{min-width:0}.expiry-section .asset-list-toolbar{gap:6px 10px}.expiry-sort{margin-left:auto}
.expiry-section .asset-list-toolbar :is(.asset-type-filter,.expiry-sort){height:var(--filter-control-height);box-sizing:border-box}
.expiry-section .asset-list-toolbar .asset-type-filter button{min-height:32px}
.expiry-section .asset-list-toolbar .expiry-sort :deep(.form-select-trigger){height:calc(var(--filter-control-height) - 2px);min-height:calc(var(--filter-control-height) - 2px)}
.expiry-section .asset-list-toolbar .expiry-sort :deep(.sort-direction){height:calc(var(--filter-control-height) - 2px)}
@media(max-width:760px){.expiry-section .asset-list-toolbar{gap:4px 6px}}
</style>
