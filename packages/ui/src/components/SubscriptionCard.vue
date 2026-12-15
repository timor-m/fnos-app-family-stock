<script setup lang="ts">
import {subscriptionCategoryLabel} from '../../../shared/subscriptions';
import { computed } from 'vue';
import CardActions from './CardActions.vue';
import { CalendarClock, Check, CreditCard, ExternalLink, Pencil, Trash2 } from '@lucide/vue';
import { apiUrl } from '../utils/api';
import { cycleLabels, subscriptionDays } from '../utils/subscriptions';
import type { Subscription } from '../types/api';

const props = withDefaults(defineProps<{ item: Subscription; canManage?: boolean; busy?: boolean; detailed?:boolean }>(), { canManage: false, busy: false });
const emit = defineEmits<{ edit: [item: Subscription]; renew: [item: Subscription]; delete: [item: Subscription];record:[item:Subscription];history:[item:Subscription] }>();
const days = computed(() => subscriptionDays(props.item.nextPaymentDate));
const lifetime = computed(() => props.item.cycle === 'lifetime');
const status = computed(() => props.item.status === 'cancelled' ? '已取消'
  : lifetime.value ? '无需续费'
  : props.item.isTrial ? (days.value!==null&&days.value<0?'试用已结束':days.value===0?'今天试用结束':`${days.value} 天后试用结束`)
  : days.value === null ? '日期待补充'
  : days.value < 0 ? `逾期 ${-days.value} 天`
  : days.value === 0 ? '今天续费' : `${days.value} 天后续费`);
const logo = computed(() => apiUrl(`subscriptions/${props.item.id}/logo?v=${props.item.logoVersion}`));
</script>

<template>
  <article class="subscription-card asset-card" :class="{'subscription-receipt':detailed}">
    <div class="subscription-main">
      <img v-if="item.hasLogo" class="subscription-logo" :src="logo" :alt="`${item.name} Logo`" loading="lazy" />
      <span v-else class="subscription-logo placeholder"><CreditCard :size="20" aria-hidden="true" /></span>
      <div class="subscription-name"><strong>{{ item.name }}</strong><span>{{item.isTrial?'试用后 ':''}}{{ item.currency }} {{ (item.amountCents / 100).toFixed(2) }} / {{ cycleLabels[item.cycle] || item.cycle }}</span></div>
      <div class="subscription-badges"><span v-if="lifetime" class="subscription-kind">买断 / 终身</span><span v-if="item.isTrial" class="subscription-kind">免费试用</span><span v-if="item.autoRenew" class="subscription-kind subscription-auto">自动续费</span><span class="subscription-kind">{{item.categoryKey?subscriptionCategoryLabel(item.categoryKey):'订阅'}}</span></div>
    </div>
    <div class="subscription-body">
    <div class="subscription-date"><span v-if="lifetime">一次性购买 · 无续费日期</span><span v-else><CalendarClock :size="13" aria-hidden="true" />{{item.isTrial?'试用结束':'下次续费'}} <time :datetime="item.nextPaymentDate||undefined">{{ item.nextPaymentDate }}</time></span><small class="subscription-state" :class="{ overdue: item.status === 'active' && !lifetime && days !== null && days < 0, soon: item.status === 'active' && !lifetime && days !== null && days >= 0 && days <= 7 }">{{ status }}</small></div>
    <p v-if="item.notes" class="subscription-notes">{{ item.notes }}</p>
    </div>
    <footer v-if="item.platformUrl || item.cancelUrl || canManage || detailed" class="subscription-footer">
      <div class="subscription-links"><button v-if="detailed" type="button" class="subscription-history" @click="emit('history',item)">付款记录</button><a v-if="item.platformUrl" :href="item.platformUrl" target="_blank" rel="noopener noreferrer">使用平台<ExternalLink :size="11" /></a><a v-if="item.cancelUrl" :href="item.cancelUrl" target="_blank" rel="noopener noreferrer">平台退订<ExternalLink :size="11" /></a></div>
      <div v-if="canManage" class="subscription-actions">
        <button v-if="item.status === 'active' && !lifetime" class="secondary-action" type="button" :disabled="busy" :aria-label="`确认续费 ${item.name}`" @click="emit('renew', item)"><Check :size="13" />{{item.isTrial?'已付费，结束试用':'已续费'}}</button>
        <CardActions :label="`更多订阅操作 ${item.name}`" :busy="busy">
            <button v-if="detailed" type="button" :disabled="busy" :aria-label="`记录付款 ${item.name}`" @click="emit('record',item)">记录 / 补录付款</button>
            <button type="button" :disabled="busy" :aria-label="`编辑订阅 ${item.name}`" @click="emit('edit',item)"><Pencil :size="14" />编辑</button>
            <button class="remove-record" type="button" :disabled="busy" :aria-label="`删除订阅 ${item.name}`" @click="emit('delete',item)"><Trash2 :size="14" />删除记录</button>
        </CardActions>
      </div>
    </footer>
  </article>
</template>

<style scoped>
.subscription-badges{display:flex;gap:4px;align-items:flex-end;flex-direction:column}.subscription-auto{background:#fff0d8!important;color:#966024!important}.subscription-history{border:0;background:none;color:var(--green);font-size:12px;padding:0;min-height:36px;cursor:pointer}.subscription-receipt{border-radius:4px 4px 10px 10px;border-top:3px solid var(--green)}.subscription-receipt .subscription-footer{border-top:1px dashed var(--line)}
.subscription-card { min-width:0; border:1px solid var(--line); border-radius:10px; background:var(--surface); padding:12px; }
.subscription-main { display:flex; align-items:center; gap:10px; }
.subscription-logo { flex:0 0 36px; width:36px; height:36px; object-fit:contain; border-radius:9px; }
.placeholder { display:grid; place-items:center; color:var(--green); background:var(--green-soft); }
.subscription-name { display:grid; flex:1; min-width:0; gap:4px; }
.subscription-name strong { color:var(--text); font-size:14px; font-weight:600; overflow-wrap:anywhere; line-height:1.4; }
.subscription-name > span { color:var(--muted); font-size:12px; overflow-wrap:anywhere; }
.subscription-kind { flex-shrink:0; border-radius:5px; background:var(--green-soft); color:var(--green); padding:3px 6px; font-size:var(--type-caption); line-height:1.3; }
.subscription-date { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; margin-top:12px; font-size:12px; color:var(--text); }
.subscription-date > span { display:inline-flex; align-items:center; flex-wrap:wrap; gap:4px; }
.subscription-date svg { color:var(--muted); }
.subscription-state { font-size:var(--type-caption); color:var(--muted); white-space:nowrap; }
.subscription-state.overdue { color:var(--red); }
.subscription-state.soon { color:#956827; }
.subscription-notes { margin:8px 0 0; color:var(--muted); font-size:var(--type-caption); line-height:1.6; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; white-space:pre-wrap; }
.subscription-footer { display:flex; flex-wrap:wrap; align-items:center; gap:0 12px; margin-top:10px; padding-top:9px; border-top:1px solid var(--line); }
.subscription-links,.subscription-actions { display:flex; align-items:center; gap:8px; }
.subscription-links { flex-wrap:wrap; }
.subscription-links a { min-height:40px;display:inline-flex; align-items:center; gap:3px; color:var(--green); font-size:var(--type-caption); }
.subscription-actions { margin-left:auto; gap:5px; }
.subscription-actions > button { display:inline-flex; align-items:center; justify-content:center; gap:4px; min-height:40px; border-radius:7px; padding:0 8px; font-size:var(--type-caption); }
@media(min-width:761px) {
  .subscription-card { display:flex; flex-direction:column; }
  .subscription-main,.subscription-footer { flex:0 0 auto; }
  .subscription-body { flex:1 0 auto; min-width:0; padding-bottom:10px; }
  .subscription-footer { margin-top:0; min-height:40px; }
}

</style>
