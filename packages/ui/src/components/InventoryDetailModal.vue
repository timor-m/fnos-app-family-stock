<script setup lang="ts">
import type {InventoryItem} from '../types/api';
import {formatDate,formatDateTime,formatQuantity} from '../utils/format';
import ModalFrame from './form/ModalFrame.vue';
defineProps<{open:boolean;item:InventoryItem|null}>();
const emit=defineEmits<{close:[];operate:[item:InventoryItem];edit:[item:InventoryItem];restock:[item:InventoryItem];asset:[item:InventoryItem]}>();
</script>
<template>
 <ModalFrame :open="open" :title="item?.name||'物品详情'" description="查看物品资料与当前库存" panel-class="stock-form-modal" @close="emit('close')">
  <div v-if="item" class="stock-modal-form">
   <div class="stock-modal-content">
    <div class="item-overview"><img v-if="item.coverImageUrl" :src="item.coverImageUrl" :alt="item.name" /><div><strong>{{formatQuantity(item.quantity)}}{{item.unit}}</strong><p>{{item.categoryName}} · {{[item.locationName,item.storagePlaceName].filter(Boolean).join(' / ')}}</p></div></div>
    <dl class="item-facts"><div><dt>品牌</dt><dd>{{item.brand||'未填写'}}</dd></div><div><dt>规格</dt><dd>{{item.specification||'未填写'}}</dd></div><div><dt>购买日期</dt><dd>{{formatDate(item.purchasedAt)}}</dd></div><div><dt>单价</dt><dd>{{item.unitPrice==null?'未填写':`¥${item.unitPrice.toFixed(2)}`}}</dd></div><div><dt>购买渠道</dt><dd>{{item.channel||'未填写'}}</dd></div><div><dt>到期日期</dt><dd>{{formatDate(item.expirationDate)}}</dd></div><div><dt>生产日期</dt><dd>{{formatDate(item.productionDate)}}</dd></div><div><dt>低库存提醒</dt><dd>{{item.lowStockThreshold==null?'未设置':`${formatQuantity(item.lowStockThreshold)}${item.unit}`}}</dd></div><div><dt>录入时间</dt><dd>{{formatDateTime(item.stockedAt||item.createdAt)}}</dd></div><div><dt>录入人</dt><dd>{{item.stockedByName||'未记录'}}</dd></div><div v-if="item.ingredients" class="fact-wide"><dt>配料表 / 标签信息</dt><dd>{{item.ingredients}}</dd></div><div v-if="item.asset?.model"><dt>型号</dt><dd>{{item.asset.model}}</dd></div><div v-if="item.asset?.warrantyUntil"><dt>保修截止</dt><dd>{{item.asset.warrantyUntil}} · {{item.asset.warranty.label}}</dd></div><div v-if="item.asset?.warrantyProvider"><dt>保修服务方</dt><dd>{{item.asset.warrantyProvider}}</dd></div><div v-if="item.asset?.warrantyNotes" class="fact-wide"><dt>保修说明</dt><dd>{{item.asset.warrantyNotes}}</dd></div></dl>
    <div class="item-detail-actions"><button type="button" class="secondary-action" @click="emit('edit',item)">编辑资料</button><button type="button" class="secondary-action" @click="emit('restock',item)">同款补货</button><button type="button" class="secondary-action" @click="emit('asset',item)">设备与保修</button></div>
   </div>
   <footer class="modal-footer"><button type="button" class="cancel-button" @click="emit('close')">关闭</button><button type="button" class="primary-button" @click="emit('operate',item)">库存操作</button></footer>
  </div>
 </ModalFrame>
</template>
<style scoped>
.item-overview{display:flex;align-items:center;gap:14px;margin-bottom:20px}.item-overview img{width:64px;height:64px;object-fit:cover;border-radius:6px}.item-overview p{font-size:12px;color:var(--muted);line-height:1.6}.item-facts{display:grid;grid-template-columns:1fr 1fr;gap:18px 14px;font-size:13px}.item-facts div{min-width:0}.item-facts dt{color:var(--muted);font-size:12px;margin-bottom:6px}.item-facts dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}.fact-wide{grid-column:1/-1}.item-detail-actions{display:flex;gap:8px;flex-wrap:wrap;margin:22px 0 6px}.secondary-action{min-height:40px}
</style>
