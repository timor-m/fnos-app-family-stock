<script setup lang="ts">
import { subscriptionCategoryLabel } from '../../../shared/subscriptions';
import { computed } from 'vue';
import CardActions from './CardActions.vue';
import { Check, CreditCard, ExternalLink, History, Pencil, ReceiptText, Trash2 } from '@lucide/vue';
import { apiUrl } from '../utils/api';
import { cycleLabels, formatMoney, subscriptionDays } from '../utils/subscriptions';
import type { Subscription } from '../types/api';

const props = withDefaults(defineProps<{ item: Subscription; canManage?: boolean; busy?: boolean; detailed?: boolean }>(), { canManage: false, busy: false });
const emit = defineEmits<{ edit: [item: Subscription]; renew: [item: Subscription]; delete: [item: Subscription]; record: [item: Subscription]; history: [item: Subscription] }>();
const days = computed(() => subscriptionDays(props.item.nextPaymentDate));
const lifetime = computed(() => props.item.cycle === 'lifetime');
const status = computed(() => props.item.status === 'cancelled' ? '已取消'
  : lifetime.value ? '无需续费'
  : props.item.isTrial ? (days.value !== null && days.value < 0 ? '试用已结束' : days.value === 0 ? '今天试用结束' : `${days.value} 天后试用结束`)
  : days.value === null ? '日期待补充'
  : days.value < 0 ? `逾期 ${-days.value} 天`
  : days.value === 0 ? '今天续费' : `${days.value} 天后续费`);
const logo = computed(() => apiUrl(`subscriptions/${props.item.id}/logo?v=${props.item.logoVersion}`));
const category = computed(() => props.item.categoryKey ? subscriptionCategoryLabel(props.item.categoryKey) : '订阅');
const meta = computed(() => lifetime.value
  ? `买断 / 终身 · ${category.value}`
  : props.item.isTrial ? '免费试用' : props.item.autoRenew ? '自动续费' : category.value);
const shortDate = computed(() => props.item.nextPaymentDate ? props.item.nextPaymentDate.slice(5) : '待补充');
const cycleShort = computed(() => (cycleLabels[props.item.cycle] || props.item.cycle).replace(/^每/, ''));
const hasMenu = computed(() => props.canManage || props.detailed || Boolean(props.item.platformUrl || props.item.cancelUrl));
const stateClass = computed(() => ({
  overdue: props.item.status === 'active' && !lifetime.value && days.value !== null && days.value < 0,
  soon: props.item.status === 'active' && !lifetime.value && days.value !== null && days.value >= 0 && days.value <= 7,
}));

function openEdit() {
  if (props.canManage && !props.busy) emit('edit', props.item);
}
</script>

<template>
  <article class="subscription-card asset-card" :class="{ 'is-manageable': canManage }"
    :tabindex="canManage ? 0 : undefined" :role="canManage ? 'button' : undefined"
    :aria-label="canManage ? `编辑订阅 ${item.name}` : undefined" :title="item.notes || undefined"
    @click="openEdit" @keydown.enter.prevent="openEdit" @keydown.space.prevent="openEdit">
    <img v-if="item.hasLogo" class="subscription-logo" :src="logo" :alt="`${item.name} Logo`" loading="lazy" />
    <span v-else class="subscription-logo placeholder"><CreditCard :size="19" aria-hidden="true" /></span>

    <div class="subscription-copy">
      <strong class="subscription-title">{{ item.name }}</strong>
      <span class="subscription-meta">
        <template v-if="!lifetime">{{ item.isTrial ? '试用结束' : '下次续费' }}
          <time :datetime="item.nextPaymentDate || undefined" :title="item.nextPaymentDate || undefined">{{ shortDate }}</time> · </template>{{ meta }}
      </span>
    </div>

    <div class="subscription-amount">
      <strong>{{ formatMoney(item.currency, item.amountCents) }}<small>/{{ cycleShort }}</small></strong>
      <span class="subscription-state" :class="stateClass">{{ status }}</span>
    </div>

    <CardActions v-if="hasMenu" compact :label="`更多订阅操作 ${item.name}`" :busy="busy">
      <button v-if="canManage && item.status === 'active' && !lifetime" type="button" :disabled="busy"
        :aria-label="`确认续费 ${item.name}`" @click="emit('renew', item)">
        <Check :size="15" aria-hidden="true" />{{ item.isTrial ? '已付费，结束试用' : '已续费' }}
      </button>
      <button v-if="detailed" type="button" :disabled="busy" :aria-label="`付款记录 ${item.name}`" @click="emit('history', item)">
        <History :size="15" aria-hidden="true" />付款记录
      </button>
      <button v-if="canManage && detailed" type="button" :disabled="busy" :aria-label="`记录付款 ${item.name}`" @click="emit('record', item)">
        <ReceiptText :size="15" aria-hidden="true" />记录 / 补录付款
      </button>
      <a v-if="item.platformUrl" :href="item.platformUrl" target="_blank" rel="noopener noreferrer">
        <ExternalLink :size="15" aria-hidden="true" />使用平台
      </a>
      <a v-if="item.cancelUrl" :href="item.cancelUrl" target="_blank" rel="noopener noreferrer">
        <ExternalLink :size="15" aria-hidden="true" />平台退订
      </a>
      <button v-if="canManage" type="button" :disabled="busy" :aria-label="`编辑订阅 ${item.name}`" @click="emit('edit', item)">
        <Pencil :size="15" aria-hidden="true" />编辑
      </button>
      <button v-if="canManage" class="remove-record" type="button" :disabled="busy" :aria-label="`删除订阅 ${item.name}`" @click="emit('delete', item)">
        <Trash2 :size="15" aria-hidden="true" />删除记录
      </button>
    </CardActions>
  </article>
</template>

<style scoped>
/* Compact row: one subscription per ~68px line, actions converged into the
   trailing … menu. No badge boxes, no footer button row. */
.subscription-card {
  display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 68px;
  padding: 12px 8px 12px 16px; border: 0; border-radius: 0;
  background: transparent; box-sizing: border-box;
}
.subscription-card.is-manageable { cursor: pointer; }
.subscription-card.is-manageable:hover { background: color-mix(in srgb, var(--text) 2.5%, transparent); }
.subscription-card:focus-visible { outline: 2px solid color-mix(in srgb, var(--green) 55%, transparent); outline-offset: 2px; }
.subscription-logo { flex: 0 0 40px; width: 40px; height: 40px; object-fit: contain; border-radius: 10px; }
.placeholder { display: grid; place-items: center; color: var(--muted); background: var(--surface-soft); }
.subscription-copy { display: grid; flex: 1; min-width: 0; gap: 2px; }
.subscription-title {
  color: var(--text); font-size: 15px; font-weight: 650; line-height: 1.35;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.subscription-meta {
  color: var(--muted); font-size: 12px; line-height: 1.4;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.subscription-amount { display: grid; flex: none; justify-items: end; gap: 2px; text-align: right; }
.subscription-amount strong { color: var(--text); font-size: 15px; font-weight: 650; line-height: 1.35; white-space: nowrap; font-variant-numeric: tabular-nums; }
.subscription-amount small { color: var(--muted); font-size: 11px; font-weight: 400; }
.subscription-state { color: var(--muted); font-size: 11.5px; line-height: 1.4; white-space: nowrap; }
.subscription-state.overdue { color: var(--red); font-weight: 600; }
.subscription-state.soon { color: var(--amber); font-weight: 600; }
@media (max-width: 420px) {
  .subscription-card { gap: 9px; padding: 12px 4px 12px 14px; }
  .subscription-logo { flex-basis: 36px; width: 36px; height: 36px; }
  .subscription-meta { font-size: 11.5px; }
  .subscription-amount strong { font-size: 13.5px; }
}
</style>
