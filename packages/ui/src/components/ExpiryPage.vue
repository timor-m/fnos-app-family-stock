<script setup lang="ts">
import { CalendarCheck } from '@lucide/vue';
import StockCard from './StockCard.vue';
import ListPagination from './ListPagination.vue';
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
    <div v-if="pagePending && !pageData.items.length" class="list-loading" role="status">正在加载…</div>
  <div v-else-if="!pageData.items.length && !pageError" class="empty-state" role="status"><span class="empty-state-icon"><CalendarCheck :size="25" aria-hidden="true"/></span><strong>{{filtered?'没有匹配的到期事项':assetType==='subscription'?'暂无待续费订阅':assetType==='physical'?'暂无临期或过期批次':'暂无到期或续费事项'}}</strong><button v-if="filtered" type="button" class="secondary-action" @click="emit('clear-filters')">清除筛选</button><span v-else>未来 30 天内到期或已经逾期的事项会显示在这里。</span></div>
  <div v-else class="asset-card-list">
   <template v-for="entry in pageData.items" :key="entry.key">
    <SubscriptionCard v-if="entry.kind==='subscription'" :item="entry.item" :can-manage="canManageSubscriptions" :busy="subscriptionBusyId===entry.item.id" @edit="emit('edit-subscription',$event)" @renew="emit('renew-subscription',$event)" @delete="emit('delete-subscription',$event)"/>
    <StockCard v-else-if="entry.kind==='physical'" :item="entry.item" :busy="'batchId' in entry.item && quickActionBusyId===entry.item.batchId" @operate="emit('operate',$event)" @restock="emit('restock-stock',$event)" @quick-consume="(item,mode)=>emit('quick-consume',item,mode)"/>
   </template>
  </div>
  <div class="asset-pagination"><ListPagination :error="pageError" :page="pageData.page" :total="pageData.total" :page-size="pageData.pageSize" :pending="pagePending" label="临期分页" @update:page="emit('update:page',$event)"/></div>
 </section>
</template>
<style scoped>
.asset-pagination{padding:0 18px 16px}.list-loading{padding:30px;text-align:center;color:var(--muted);font-size:12px}
.expiry-section{min-width:0}.expiry-section .asset-list-toolbar{gap:6px 10px}.expiry-sort{margin-left:auto}
@media(max-width:760px){.expiry-section .asset-list-toolbar{gap:4px 6px}}
</style>
