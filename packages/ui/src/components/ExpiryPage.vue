<script setup lang="ts">
import {computed} from 'vue';
import { CalendarCheck } from '@lucide/vue';
import StockCard from './StockCard.vue';
import SubscriptionCard from './SubscriptionCard.vue';
import AssetTypeFilter from './AssetTypeFilter.vue';
import {subscriptionDays} from '../utils/subscriptions';
import type {AssetType,InventoryItem,Subscription} from '../types/api';
const props=defineProps<{items:InventoryItem[];subscriptions?:Subscription[];filtered:boolean;quickActionBusyId?:string;canManageSubscriptions?:boolean;subscriptionBusyId?:string}>();
const assetType=defineModel<AssetType>('assetType',{default:'all'});
const emit=defineEmits<{
 (event:'operate',item:InventoryItem):void;
 (event:'quick-consume',item:InventoryItem,mode:'one'|'all'):void;
 (event:'edit-subscription',item:Subscription):void;
 (event:'renew-subscription',item:Subscription):void;
 (event:'delete-subscription',item:Subscription):void;
}>();
const dueSubscriptions=computed(()=>(props.subscriptions||[]).filter(item=>{const days=subscriptionDays(item.nextPaymentDate);return item.status==='active'&&days!==null&&days<=30;}));
const entries=computed(()=>[
 ...(assetType.value==='subscription'?[]:props.items.map(item=>({kind:'physical' as const,item,key:'batch-'+item.batchId,date:item.managementExpirationDate||item.expirationDate||''}))),
 ...(assetType.value==='physical'?[]:dueSubscriptions.value.map(item=>({kind:'subscription' as const,item,key:'subscription-'+item.id,date:item.nextPaymentDate})))
].sort((a,b)=>a.date.localeCompare(b.date)||a.item.name.localeCompare(b.item.name,'zh-CN')));
</script>
<template>
 <section class="data-section table-section full-section expiry-section">
  <header class="section-heading"><div><h2>到期与续费提醒 <small v-if="entries.length">{{entries.length}} 项</small></h2><p>未来 30 天内到期或已逾期的实物与订阅</p></div></header>
  <div class="asset-list-toolbar"><AssetTypeFilter v-model="assetType" :physical="items.length" :subscriptions="dueSubscriptions.length"/></div>
  <div v-if="!entries.length" class="empty-state" role="status"><span class="empty-state-icon"><CalendarCheck :size="25" aria-hidden="true"/></span><strong>{{filtered?'没有匹配的到期事项':assetType==='subscription'?'暂无待续费订阅':assetType==='physical'?'暂无临期或过期批次':'暂无到期或续费事项'}}</strong><span>{{filtered?'试试其他关键词，或清空搜索后查看全部。':'未来 30 天内到期或已经逾期的事项会显示在这里。'}}</span></div>
  <div v-else class="asset-card-list">
   <template v-for="entry in entries" :key="entry.key">
    <SubscriptionCard v-if="entry.kind==='subscription'" :item="entry.item" :can-manage="canManageSubscriptions" :busy="subscriptionBusyId===entry.item.id" @edit="emit('edit-subscription',$event)" @renew="emit('renew-subscription',$event)" @delete="emit('delete-subscription',$event)"/>
    <StockCard v-else :item="entry.item" :busy="quickActionBusyId===entry.item.batchId" @operate="emit('operate',$event)" @quick-consume="(item,mode)=>emit('quick-consume',item,mode)"/>
   </template>
  </div>
 </section>
</template>
<style scoped>
.expiry-section{min-width:0}.expiry-section>.section-heading p{line-height:1.6}.expiry-section h2>small{margin-left:6px;color:var(--muted);font-size:11px;font-weight:400}
@media(max-width:760px){.expiry-section>.section-heading h2{font-size:14px}}
</style>
