<script setup lang="ts">
import {deviceStatusLabels} from '../../../shared/assets';
import ItemPhoto from './ItemPhoto.vue';
import CardActions from './CardActions.vue';
import { computed } from 'vue';
import { CalendarDays, CheckCheck, ChevronRight, MapPin, Minus, Eye, PackageOpen } from '@lucide/vue';
import { compactName, expiryLabel, formatQuantity } from '../utils/format';
import { subscriptionDays as daysUntil } from '../utils/subscriptions';
import { inventoryExpiry } from '../utils/inventory-presentation';
import type { InventoryGroup, InventoryItem } from '../types/api';

const props = withDefaults(defineProps<{ item: InventoryItem | InventoryGroup; busy?: boolean }>(), { busy: false });
const emit = defineEmits<{
  'select-group': [item: InventoryGroup];
  operate: [item: InventoryItem];
  restock: [item: InventoryGroup | InventoryItem];
  'quick-consume': [item: InventoryItem, mode: 'one' | 'all'];
}>();
const batch = computed(() => 'batchId' in props.item ? props.item : null);
const group = computed(() => 'batchId' in props.item ? null : props.item);
const recordOnly=computed(()=>props.item.trackingMode==='record');
const device=computed(()=>Boolean(batch.value?.asset?.managed));
const medicine = computed(() => batch.value ? batch.value.categoryKey === 'medicine' : Boolean(group.value?.medicine));
const expiry = computed(() => batch.value ? inventoryExpiry(batch.value) : group.value?.deviceCount ? {date:group.value.earliestWarranty||null,label:'最早保修截止'} : { date: group.value?.earliestExpiry || null, label: '最早已知期限' });
const days = computed(() => {
  if (batch.value) return batch.value.asset?.managed ? batch.value.asset.warranty.daysRemaining : batch.value.daysRemaining;
  if (group.value?.deviceCount || !expiry.value.date) return null;
  return daysUntil(expiry.value.date);
});
const state = computed(() => {
  const remaining = days.value;
  if (remaining == null) return '';
  if (device.value) return batch.value?.asset?.warranty.label;
  if (!group.value) return expiryLabel(remaining);
  if (remaining > 30) return '';
  if (group.value.batchCount === 1) return expiryLabel(remaining);
  return remaining < 0 ? '含过期批次' : remaining === 0 ? '含今天到期批次' : `最早 ${remaining} 天后到期`;
});
const multiple = computed(() => !medicine.value && !device.value && props.item.quantity > 1);
const subtitle = computed(() => [props.item.medicineGenericName ? `通用名：${props.item.medicineGenericName}` : '', props.item.brand, props.item.specification].filter(Boolean).join(' · '));
const location = computed(() => batch.value
  ? [batch.value.locationName, batch.value.storagePlaceName].filter(Boolean).join(' · ') || '未设置位置'
  : group.value?.locations.join('、') || '未记录位置');
const amount = computed(() => batch.value?.medicine?.configured ? batch.value.medicine.quantity : props.item.quantity);
const unit = computed(() => batch.value?.medicine?.configured ? batch.value.medicine.unit : props.item.unit);
const packaging = computed(() => {
  if (!batch.value || !medicine.value) return '';
  const value = batch.value.medicine;
  if (!value?.configured) return '待确认实际包装';
  return [`${value.openedCount} 个已开封`, `${value.sealedCount} 个确认未开封`, value.unknownCount ? `${value.unknownCount} 个未记录开封` : '', value.unknownExpiryCount ? '部分期限待核对' : ''].filter(Boolean).join(' · ');
});
function open() {
  if(props.busy)return;
  if ('batchId' in props.item) emit('operate', props.item);
  else emit('select-group', props.item);
}
function consume(mode: 'one' | 'all') {
  if ('batchId' in props.item && props.item.categoryKey !== 'medicine') emit('quick-consume', props.item, mode);
}
</script>

<template>
  <article class="stock-card asset-card" tabindex="0" role="group" :aria-label="`${item.name}，${group ? '查看批次' : '查看详情'}`" @click="open" @keydown.enter.self.prevent="open" @keydown.space.self.prevent="open">
    <div class="stock-main">
      <ItemPhoto v-if="item.coverImageId||item.coverImageUrl" class="stock-symbol" :size="36" :media-id="item.coverImageId" :thumbnail="item.coverImageUrl" :name="item.name" />
      <span v-else class="stock-symbol placeholder"><PackageOpen :size="20" aria-hidden="true" /></span>
      <div class="stock-name"><strong :title="item.name">{{ compactName(item.name, 21) }}</strong><span v-if="subtitle">{{ subtitle }}</span></div>
      <span class="stock-kind">{{recordOnly?'仅记录':device?'设备':'实物'}}</span>
    </div>
    <div class="stock-body">
    <div v-if="!recordOnly||expiry.date" class="stock-date"><span><CalendarDays :size="13" aria-hidden="true" />{{ expiry.label }} <time v-if="expiry.date" :datetime="expiry.date">{{ expiry.date }}</time><span v-else>未记录</span></span><small v-if="state && days != null" class="stock-state" :class="{ overdue: days < 0, soon: days >= 0 && days <= 7 }">{{state}}</small></div>
    <div class="stock-location"><MapPin :size="12" aria-hidden="true" /><span :title="location">{{ location }}</span><span v-if="batch" class="stock-category">{{ batch.categoryName || '未设置品类' }}</span></div>
    <p v-if="packaging" class="stock-package-state">{{ packaging }}</p>
    <p v-if="device && batch?.asset" class="stock-note">{{batch.asset.deviceNumber}} · {{deviceStatusLabels[batch.asset.deviceStatus]}} · {{batch.asset.warranty.label}}</p>
    <p v-else-if="group?.deviceCount" class="stock-note">{{group.deviceCount}} 件设备 · {{group.inUseCount || 0}} 在用 · {{group.idleCount || 0}} 闲置</p>
    <p v-else-if="group?.medicine" class="stock-note">包含待核对及过期余量，使用前请查看包装。</p>
    <p v-if="device&&batch?.asset?.nextMaintenance" class="stock-note" :class="{'maintenance-overdue':batch.asset.nextMaintenance.daysRemaining<0}">{{batch.asset.nextMaintenance.name}} · {{batch.asset.nextMaintenance.nextDue}}{{batch.asset.nextMaintenance.daysRemaining<0?' 已逾期':batch.asset.nextMaintenance.daysRemaining===0?' 今天维护':' 待维护'}}</p>
    </div>
    <footer class="stock-footer">
      <div class="stock-amount"><small>{{ recordOnly?'数量':group ? '合计' : '余量' }}</small><strong>{{ formatQuantity(amount) }}<span>{{ unit }}</span></strong><span v-if="group" class="stock-batches">{{ group.batchCount }} 个批次</span></div>
      <div class="stock-actions">
        <button v-if="group" class="secondary-action" type="button" :disabled="busy" :aria-label="`${item.name}，在库合计 ${formatQuantity(item.quantity)}${item.unit}，${group.batchCount} 个批次，查看批次明细`" @click.stop="open">查看批次<ChevronRight :size="12" /></button>
        <button v-if="group?.categoryId&&!recordOnly" class="secondary-action stock-restock" type="button" :disabled="busy"
          :aria-label="`补货 ${item.name}`" @click.stop="emit('restock',group)">补货</button>
        <template v-if="batch">
          <button v-if="multiple&&!recordOnly" class="secondary-action quick-action-btn" type="button" :disabled="busy" :aria-label="`快捷消耗 1 ${item.unit} ${item.name}`" :title="`快捷消耗 1 ${item.unit}`" @click.stop="consume('one')"><Minus :size="12" />1</button>
          <button v-if="!recordOnly && !medicine && !device && !multiple" class="secondary-action quick-action-btn finish" type="button" :disabled="busy" :aria-label="`标记 ${item.name} 已用完`" :title="`标记 ${item.name} 已用完`" @click.stop="consume('all')"><CheckCheck :size="13" />用完</button>
          <CardActions v-if="multiple&&!recordOnly" :busy="busy" :label="`更多库存操作 ${item.name}`">
            <button type="button" :disabled="busy" :aria-label="`物品详情 ${item.name}`" @click="open"><Eye :size="15"/>查看详情</button>
            <button type="button" :disabled="busy" :aria-label="`补货 ${item.name}`" @click="emit('restock',batch)"><PackageOpen :size="15"/>同款补货</button>
            <button type="button" class="quick-action-btn" :disabled="busy" :aria-label="`标记 ${item.name} 已用完`" @click="consume('all')"><CheckCheck :size="15"/>全部用完</button>
          </CardActions>
          <button v-else class="secondary-action row-action" type="button" :disabled="busy" :aria-label="`${medicine ? '药品详情' : device ? '设备详情' : '物品详情'} ${item.name}`" :title="`查看 ${item.name} 详情`" @click.stop="open"><template v-if="medicine">{{ days !== null && days < 0 ? '核对 / 清理' : '记录使用' }}</template><template v-else>详情</template></button>
        </template>
      </div>
    </footer>
  </article>
</template>

<style scoped>
.stock-card{cursor:pointer}.stock-card:focus-visible{outline:2px solid var(--green);outline-offset:3px}.stock-note.maintenance-overdue{color:var(--red)}
.stock-card { min-width:0; border:1px solid var(--line); border-radius:10px; background:var(--surface); padding:12px; }
.stock-main { display:flex; align-items:center; gap:10px; }
.stock-symbol { flex:0 0 36px; width:36px; height:36px; object-fit:cover; border-radius:9px; }
.placeholder { display:grid; place-items:center; color:var(--green); background:var(--green-soft); }
.stock-name { display:grid; flex:1; min-width:0; gap:4px; }
.stock-name strong { display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden; color:var(--text); font-size:14px; font-weight:600; overflow-wrap:anywhere; line-height:1.4; }
.stock-name > span { color:var(--muted); font-size:12px; overflow-wrap:anywhere; line-height:1.5; }
.stock-kind { flex-shrink:0; border-radius:5px; background:var(--surface-soft); color:var(--muted); padding:3px 6px; font-size:var(--type-caption); line-height:1.3; }
.stock-date { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; margin-top:12px; font-size:12px; color:var(--text); }
.stock-date > span { display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px; }
.stock-date svg,.stock-location svg { flex-shrink:0; color:var(--muted); }
.stock-state { font-size:var(--type-caption); color:var(--muted); white-space:nowrap; }
.stock-state.overdue { color:var(--red); }
.stock-state.soon { color:var(--amber); }
.stock-location { display:flex; align-items:flex-start; flex-wrap:wrap; gap:4px; margin-top:8px; font-size:var(--type-caption); line-height:1.5; color:var(--muted); }
.stock-location svg { margin-top:2px; }
.stock-location > span { min-width:0; overflow-wrap:anywhere; }
.stock-location .stock-category { margin-left:auto; }
.stock-note,.stock-package-state { margin:8px 0 0; font-size:var(--type-caption); line-height:1.6; color:var(--muted); overflow-wrap:anywhere; }
.stock-footer { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:5px 8px; margin-top:10px; padding-top:7px; border-top:1px solid var(--line); }
.stock-amount { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 7px; min-width:0; white-space:normal; }
.stock-amount > small { font-size:var(--type-caption); color:var(--muted); }
.stock-amount > strong { color:var(--text); font-size:15px; font-weight:600; overflow-wrap:anywhere; }
.stock-amount > strong > span { margin-left:3px; font-size:var(--type-caption); font-weight:400; color:var(--muted); }
.stock-batches { font-size:var(--type-caption); color:var(--muted); }
.stock-actions { display:flex; flex-wrap:wrap; align-items:center; gap:5px; margin-left:auto; }
.stock-actions > button { position:relative; display:inline-flex; align-items:center; justify-content:center; gap:4px; width:auto; min-height:40px; min-width:44px; border-radius:7px; padding:0 8px; font-size:var(--type-caption); }
.stock-actions > .stock-restock,.stock-actions > .finish {background:var(--green-soft);border-color:transparent;color:var(--green)}
.stock-amount strong {font-variant-numeric:tabular-nums}
.stock-state:is(.soon,.overdue) {padding:2px 6px;border-radius:5px;background:color-mix(in srgb,currentColor 10%,transparent)}
.stock-name > span {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@media(min-width:761px) {
  .stock-card { display:flex; flex-direction:column; }
  .stock-main,.stock-footer { flex:0 0 auto; }
  .stock-body { flex:1 0 auto; min-width:0; padding-bottom:10px; }
  .stock-footer { margin-top:0; min-height:40px; }
}
</style>
