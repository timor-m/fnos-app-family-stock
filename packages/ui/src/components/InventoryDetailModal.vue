<script setup lang="ts">
import {ref,watch} from 'vue';
import GroupPicker from './GroupPicker.vue';
import ItemPhoto from './ItemPhoto.vue';
import type {InventoryItem} from '../types/api';
import {formatDate,formatDateTime,formatQuantity} from '../utils/format';
import ModalFrame from './form/ModalFrame.vue';
const props=defineProps<{open:boolean;item:InventoryItem|null;familyId?:string}>();
const picking=ref(false);
watch(()=>[props.open,props.item?.batchId,props.familyId],()=>picking.value=false);
const emit=defineEmits<{changed:[];close:[];operate:[item:InventoryItem];edit:[item:InventoryItem];restock:[item:InventoryItem];asset:[item:InventoryItem]}>();
</script>
<template>
 <ModalFrame expandable-title :open="open" :title="item?.name||'物品详情'" description="查看物品资料与当前库存" panel-class="stock-form-modal" @close="emit('close')">
  <div v-if="item" class="stock-modal-form">
   <div class="stock-modal-content">
    <div class="item-overview"><ItemPhoto v-if="item.coverImageId||item.coverImageUrl" :media-id="item.coverImageId" :thumbnail="item.coverImageUrl" :name="item.name" /><div><strong>{{formatQuantity(item.quantity)}}{{item.unit}}</strong><p>{{item.categoryName}} · {{[item.locationName,item.storagePlaceName].filter(Boolean).join(' / ')}}</p></div></div>
    <p v-if="item.daysRemaining!=null && item.daysRemaining<=30" class="status-chip" :class="item.daysRemaining<0?'danger':'warning'">{{item.daysRemaining<0?'已过期 '+Math.abs(item.daysRemaining)+' 天':item.daysRemaining===0?'今天到期':item.daysRemaining+' 天后到期'}}</p>
    <dl class="item-facts">
      <div v-if="item.expirationDate || ['medicine','food'].includes(item.categoryKey)"><dt>到期日期</dt><dd>{{formatDate(item.expirationDate)}}</dd></div>
      <div v-if="item.lowStockThreshold!=null"><dt>低库存提醒</dt><dd>{{formatQuantity(item.lowStockThreshold)}}{{item.unit}}</dd></div>
      <div v-if="item.brand"><dt>品牌</dt><dd>{{item.brand}}</dd></div>
      <div v-if="item.specification"><dt>规格</dt><dd>{{item.specification}}</dd></div>
      <div v-if="item.productionDate"><dt>生产日期</dt><dd>{{formatDate(item.productionDate)}}</dd></div>
      <div v-if="item.purchasedAt"><dt>购买日期</dt><dd>{{formatDate(item.purchasedAt)}}</dd></div>
      <div v-if="item.unitPrice!=null"><dt>单价</dt><dd>¥{{item.unitPrice.toFixed(2)}}</dd></div>
      <div v-if="item.channel"><dt>购买渠道</dt><dd>{{item.channel}}</dd></div>
      <div v-if="item.stockedAt || item.createdAt"><dt>录入时间</dt><dd>{{formatDateTime(item.stockedAt||item.createdAt)}}</dd></div>
      <div v-if="item.stockedByName"><dt>录入人</dt><dd>{{item.stockedByName}}</dd></div>
      <div v-if="item.ingredients" class="fact-wide"><dt>配料表 / 标签信息</dt><dd>{{item.ingredients}}</dd></div><div v-if="item.asset?.model"><dt>型号</dt><dd>{{item.asset.model}}</dd></div><div v-if="item.asset?.warrantyUntil"><dt>保修截止</dt><dd>{{item.asset.warrantyUntil}} · {{item.asset.warranty.label}}</dd></div><div v-if="item.asset?.warrantyProvider"><dt>保修服务方</dt><dd>{{item.asset.warrantyProvider}}</dd></div><div v-if="item.asset?.warrantyNotes" class="fact-wide"><dt>保修说明</dt><dd>{{item.asset.warrantyNotes}}</dd></div></dl>
    <div class="item-detail-actions">
      <button type="button" class="secondary-action" @click="emit('edit',item)">编辑资料</button>
      <button v-if="item.trackingMode!=='record'" type="button" class="secondary-action" @click="emit('restock',item)">补货</button>
      <button v-if="item.asset?.managed || ['digital','tool'].includes(item.categoryKey)" type="button" class="secondary-action" @click="emit('asset',item)">设备与保修</button>
      <details v-if="item.categoryKey!=='medicine' && (item.trackingMode!=='record'||!['digital','tool'].includes(item.categoryKey))">
        <summary class="secondary-action">更多操作</summary>
        <button v-if="familyId && item.trackingMode!=='record'" type="button" class="secondary-action" @click="picking=true">补货分组</button>
        <button v-if="!item.asset?.managed && !['digital','tool'].includes(item.categoryKey)" type="button" class="secondary-action" @click="emit('asset',item)">设备与保修</button>
      </details>
    </div>
    <GroupPicker v-if="picking&&familyId" mode="detail" :family-id="familyId" :items="[item]" @close="picking=false" @changed="picking=false;emit('changed')"/>
   </div>
   <footer class="modal-footer"><button type="button" class="cancel-button" @click="emit('close')">关闭</button><button type="button" class="primary-button" @click="emit('operate',item)">{{item.trackingMode==='record'?'移动位置':'库存操作'}}</button></footer>
  </div>
 </ModalFrame>
</template>
<style scoped>
.item-detail-actions details[open]{flex-basis:100%}
.item-detail-actions details[open] summary{margin-right:6px}
.item-detail-actions details[open] button+button{margin-left:6px}
.item-overview{display:flex;align-items:center;gap:14px;margin-bottom:12px}.item-overview img{width:64px;height:64px;object-fit:cover;border-radius:6px}.item-overview p{font-size:12px;color:var(--muted);line-height:1.6}.item-facts{display:grid;grid-template-columns:1fr 1fr;gap:12px 14px;font-size:13px}.item-facts div{min-width:0}.item-facts dt{color:var(--muted);font-size:12px;margin-bottom:6px}.item-facts dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}.fact-wide{grid-column:1/-1}.item-detail-actions{display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap;margin:22px 0 6px}.secondary-action{min-height:40px}
</style>
