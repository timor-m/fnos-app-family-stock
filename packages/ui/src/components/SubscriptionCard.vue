<script setup lang="ts">
import { computed } from 'vue';
import { CalendarClock, Check, CreditCard, ExternalLink, Pencil, Trash2 } from '@lucide/vue';
import { apiUrl } from '../utils/api';
import { cycleLabels, subscriptionDays } from '../utils/subscriptions';
import type { Subscription } from '../types/api';

const props = withDefaults(defineProps<{ item: Subscription; canManage?: boolean; busy?: boolean }>(), { canManage: false, busy: false });
const emit = defineEmits<{ edit: [item: Subscription]; renew: [item: Subscription]; delete: [item: Subscription] }>();
const days = computed(() => subscriptionDays(props.item.nextPaymentDate));
const status = computed(() => props.item.status === 'cancelled' ? '已取消'
  : days.value === null ? '日期待补充'
  : days.value < 0 ? `逾期 ${-days.value} 天`
  : days.value === 0 ? '今天续费' : `${days.value} 天后续费`);
const logo = computed(() => apiUrl(`subscriptions/${props.item.id}/logo?v=${props.item.logoVersion}`));
</script>

<template>
  <article class="subscription-card asset-card">
    <div class="subscription-main">
      <img v-if="item.hasLogo" class="subscription-logo" :src="logo" :alt="`${item.name} Logo`" loading="lazy" />
      <span v-else class="subscription-logo placeholder"><CreditCard :size="20" aria-hidden="true" /></span>
      <div class="subscription-name"><strong>{{ item.name }}</strong><span>{{ item.currency }} {{ (item.amountCents / 100).toFixed(2) }} / {{ cycleLabels[item.cycle] || item.cycle }}</span></div>
      <span class="subscription-kind">订阅</span>
    </div>
    <div class="subscription-body">
    <div class="subscription-date"><span><CalendarClock :size="13" aria-hidden="true" />下次续费 <time :datetime="item.nextPaymentDate">{{ item.nextPaymentDate }}</time></span><small class="subscription-state" :class="{ overdue: item.status === 'active' && days !== null && days < 0, soon: item.status === 'active' && days !== null && days >= 0 && days <= 7 }">{{ status }}</small></div>
    <p v-if="item.notes" class="subscription-notes">{{ item.notes }}</p>
    </div>
    <footer v-if="item.platformUrl || item.cancelUrl || canManage" class="subscription-footer">
      <div class="subscription-links"><a v-if="item.platformUrl" :href="item.platformUrl" target="_blank" rel="noopener noreferrer">使用平台<ExternalLink :size="11" /></a><a v-if="item.cancelUrl" :href="item.cancelUrl" target="_blank" rel="noopener noreferrer">退订网址<ExternalLink :size="11" /></a></div>
      <div v-if="canManage" class="subscription-actions">
        <button v-if="item.status === 'active'" class="secondary-action" type="button" :disabled="busy" :aria-label="`确认续费 ${item.name}`" @click="emit('renew', item)"><Check :size="13" />已续费</button>
        <button class="icon-button" type="button" :disabled="busy" :aria-label="`编辑订阅 ${item.name}`" @click="emit('edit', item)"><Pencil :size="14" /></button>
        <button class="icon-button" type="button" :disabled="busy" :aria-label="`删除订阅 ${item.name}`" @click="emit('delete', item)"><Trash2 :size="14" /></button>
      </div>
    </footer>
  </article>
</template>

<style scoped>
.subscription-card { min-width:0; border:1px solid var(--line); border-radius:10px; background:var(--surface); padding:12px; }
.subscription-main { display:flex; align-items:center; gap:10px; }
.subscription-logo { flex:0 0 36px; width:36px; height:36px; object-fit:contain; border-radius:9px; }
.placeholder { display:grid; place-items:center; color:var(--green); background:var(--green-soft); }
.subscription-name { display:grid; flex:1; min-width:0; gap:4px; }
.subscription-name strong { color:var(--text); font-size:14px; font-weight:600; overflow-wrap:anywhere; line-height:1.4; }
.subscription-name > span { color:var(--muted); font-size:12px; overflow-wrap:anywhere; }
.subscription-kind { flex-shrink:0; border-radius:5px; background:var(--green-soft); color:var(--green); padding:3px 6px; font-size:10px; line-height:1.3; }
.subscription-date { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; margin-top:12px; font-size:12px; color:var(--text); }
.subscription-date > span { display:inline-flex; align-items:center; flex-wrap:wrap; gap:4px; }
.subscription-date svg { color:var(--muted); }
.subscription-state { font-size:10px; color:var(--muted); white-space:nowrap; }
.subscription-state.overdue { color:var(--red); }
.subscription-state.soon { color:#956827; }
.subscription-notes { margin:8px 0 0; color:var(--muted); font-size:11px; line-height:1.6; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; white-space:pre-wrap; }
.subscription-footer { display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; margin-top:10px; padding-top:9px; border-top:1px solid var(--line); }
.subscription-links,.subscription-actions { display:flex; align-items:center; gap:8px; }
.subscription-links { flex-wrap:wrap; }
.subscription-links a { display:inline-flex; align-items:center; gap:3px; color:var(--green); font-size:11px; }
.subscription-actions { margin-left:auto; gap:8px; }
.subscription-actions button { position:relative; display:inline-flex; align-items:center; justify-content:center; gap:4px; height:30px; min-height:30px; min-width:30px; border-radius:7px; padding:0 8px; font-size:11px; }
.subscription-actions .icon-button { width:30px; padding:0; }
@media(max-width:760px),(pointer:coarse) {
  .subscription-card { padding:12px; }
  .subscription-actions button { height:32px; min-height:32px; min-width:32px; }
  .subscription-actions .icon-button { width:32px; }
  .subscription-actions button::before { position:absolute; content:''; inset:-4px; }
}
@media(min-width:761px) {
  .subscription-card { display:flex; flex-direction:column; }
  .subscription-main,.subscription-footer { flex:0 0 auto; }
  .subscription-body { flex:1 0 auto; min-width:0; padding-bottom:10px; }
  .subscription-footer { margin-top:0; min-height:40px; }
}
</style>
