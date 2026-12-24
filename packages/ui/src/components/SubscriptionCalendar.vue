<script setup lang="ts">
import {computed, ref, watch} from 'vue';
import {ChevronLeft, ChevronRight} from '@lucide/vue';
import {apiUrl} from '../utils/api';
import {formatMoney} from '../utils/subscriptions';
import {calendarGrid, entriesForMonth, monthSummary, shiftMonth, swipeMonthDelta, type CalendarEntry} from '../utils/subscription-calendar';
import type {Subscription} from '../types/api';

// Desk-calendar view of upcoming subscription payments, inspired by the
// subscription-calendar design shared in issue #12 (credit: marten_maxxx):
// a spiral-bound month card where each renewal day shows the service icons,
// with a big remaining-total headline and an upcoming list below.
const props = defineProps<{items: Subscription[]; loading?: boolean; error?: string}>();
const emit = defineEmits<{selectItem: [item: Subscription]; retry: []}>();

const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Shanghai'});
const view = ref({year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7))});
const selectedDate = ref('');
const direction = ref(0); // -1 previous month, 1 next month, for slide direction
const isCurrentMonth = computed(() => view.value.year === Number(today.slice(0, 4)) && view.value.month === Number(today.slice(5, 7)));
const cells = computed(() => calendarGrid(view.value.year, view.value.month));
const byDate = computed(() => entriesForMonth(props.items, view.value.year, view.value.month, today));
const summary = computed(() => monthSummary(props.items, view.value.year, view.value.month, today));
const headline = computed(() => {
  const rows = isCurrentMonth.value ? summary.value.remainingTotals : summary.value.totals;
  return rows.length ? rows.map(row => formatMoney(row.currency, row.amountCents)).join(' / ') : '—';
});
const subline = computed(() => {
  const parts: string[] = [];
  if (isCurrentMonth.value) {
    parts.push(summary.value.remainingCount ? `本月还剩 ${summary.value.remainingCount} 笔待续费` : '本月没有待续费的订阅');
    if (summary.value.overdueCount) parts.push(`${summary.value.overdueCount} 笔已逾期未确认，未计入上方金额`);
  } else {
    parts.push(summary.value.count ? `该月预计续费 ${summary.value.count} 笔` : '该月没有预计续费');
  }
  return parts.join(' · ');
});
const upcoming = computed<CalendarEntry[]>(() => {
  const rows = [...byDate.value.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, entries]) => entries);
  if (selectedDate.value) return rows.filter(entry => entry.date === selectedDate.value);
  return (isCurrentMonth.value ? rows.filter(entry => entry.date >= today || entry.overdue) : rows).slice(0, 6);
});
const upcomingTitle = computed(() => selectedDate.value ? `${selectedDate.value} 续费` : isCurrentMonth.value ? '即将续费' : '该月续费');
// Mobile previews only the next three renewals; the rest unfold on demand
// so the first screen stays amount + calendar + preview. Desktop always
// shows the full list (the preview hiding is CSS-only below 1024px).
const upcomingExpanded = ref(false);

function move(delta: number) {
  direction.value = delta;
  view.value = shiftMonth(view.value.year, view.value.month, delta);
  selectedDate.value = '';
  upcomingExpanded.value = false;
}
function backToToday() {
  direction.value = 0;
  view.value = {year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7))};
  selectedDate.value = '';
  upcomingExpanded.value = false;
}
function toggleDay(date: string, inMonth: boolean) {
  if (!inMonth || !byDate.value.has(date)) return;
  selectedDate.value = selectedDate.value === date ? '' : date;
  upcomingExpanded.value = false;
}

// Drag / swipe to change month (touch and mouse via pointer events), with
// the grid following the pointer and rebounding when the gesture is short.
// Vertical movement stays page scroll (touch-action: pan-y in CSS).
const dragX = ref(0);
const dragging = ref(false);
let dragStart: {id: number; x: number; y: number} | null = null;
let suppressClickUntil = 0;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function onPointerDown(event: PointerEvent) {
  if (event.button !== undefined && event.button !== 0) return;
  dragStart = {id: event.pointerId, x: event.clientX, y: event.clientY};
  dragging.value = false;
  try { (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId); } catch { /* capture is best-effort */ }
}
function onPointerMove(event: PointerEvent) {
  if (!dragStart || event.pointerId !== dragStart.id) return;
  const dx = event.clientX - dragStart.x;
  const dy = event.clientY - dragStart.y;
  if (!dragging.value && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) dragging.value = true;
  if (dragging.value && !reducedMotion()) dragX.value = Math.max(-84, Math.min(84, dx * 0.55));
}
function endDrag(event: PointerEvent, cancelled = false) {
  if (!dragStart || event.pointerId !== dragStart.id) return;
  const dx = event.clientX - dragStart.x;
  const dy = event.clientY - dragStart.y;
  const wasDragging = dragging.value;
  dragStart = null;
  dragging.value = false;
  dragX.value = 0;
  if (!wasDragging) return;
  // The click that follows a drag must not toggle the day under the pointer.
  suppressClickUntil = Date.now() + 350;
  if (cancelled) return;
  const delta = swipeMonthDelta(dx, dy);
  if (delta) move(delta);
}
function onGridClickCapture(event: MouseEvent) {
  if (Date.now() < suppressClickUntil) {
    event.preventDefault();
    event.stopPropagation();
  }
}
function onGridKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
}
const logo = (item: Subscription) => apiUrl(`subscriptions/${item.id}/logo?v=${item.logoVersion}`);
const initial = (item: Subscription) => [...item.name.trim()][0] || '订';
const entryState = (entry: CalendarEntry) => entry.overdue
  ? (entry.trialEnd ? '试用已结束' : '已逾期')
  : entry.trialEnd ? '试用结束' : entry.date === today ? '今天续费' : '待续费';
watch(() => props.items, () => { selectedDate.value = ''; upcomingExpanded.value = false; });
</script>

<template>
  <section class="subscription-calendar" aria-label="订阅续费日历">
    <div class="calendar-layout">
    <div class="calendar-total">
      <span>{{ isCurrentMonth ? '本月剩余应付' : `${view.month} 月预计应付` }} · 使用中订阅</span>
      <strong>{{ headline }}</strong>
      <small>{{ subline }}</small>
    </div>
    <div class="calendar-board">
    <div class="calendar-rings" aria-hidden="true"><i v-for="ring in 9" :key="ring"/></div>
    <div v-if="direction" :key="`curl-${view.year}-${view.month}-${direction}`" class="calendar-curl" aria-hidden="true"/>
    <header class="calendar-head">
      <div class="calendar-nav">
        <strong>{{ view.month }} 月 <span>{{ view.year }}</span></strong>
        <button v-if="!isCurrentMonth" type="button" class="calendar-today" @click="backToToday">回到本月</button>
        <button type="button" aria-label="上个月" @click="move(-1)"><ChevronLeft :size="17"/></button>
        <button type="button" aria-label="下个月" @click="move(1)"><ChevronRight :size="17"/></button>
      </div>
    </header>
    <p v-if="error" class="calendar-error" role="alert">{{ error }} <button type="button" @click="emit('retry')">重试</button></p>
    <div class="calendar-weekdays" aria-hidden="true"><span v-for="day in ['一','二','三','四','五','六','日']" :key="day">{{ day }}</span></div>
    <div
      class="calendar-drag" :class="{dragging}"
      tabindex="0" role="group"
      :aria-label="`${view.year} 年 ${view.month} 月续费日历，可左右滑动或拖拽切换月份，也可用左右方向键`"
      aria-keyshortcuts="ArrowLeft ArrowRight"
      @pointerdown="onPointerDown" @pointermove="onPointerMove"
      @pointerup="endDrag($event)" @pointercancel="endDrag($event, true)"
      @click.capture="onGridClickCapture" @keydown="onGridKeydown"
    >
    <div class="calendar-drag-inner" :style="{transform: dragX ? `translateX(${dragX}px)` : undefined}">
    <div :key="`${view.year}-${view.month}`" class="calendar-grid" :class="direction<0?'slide-from-left':direction>0?'slide-from-right':''" role="grid" :aria-label="`${view.year} 年 ${view.month} 月续费日历`">
      <button
        v-for="cell in cells" :key="cell.date" type="button" role="gridcell"
        class="calendar-cell"
        :class="{outside: !cell.inMonth, today: cell.date === today, selected: cell.date === selectedDate, 'has-entries': byDate.has(cell.date)}"
        :disabled="!cell.inMonth || !byDate.has(cell.date)"
        :aria-label="`${cell.date}${byDate.has(cell.date) ? `，${byDate.get(cell.date)!.map(entry => entry.item.name).join('、')} 续费` : ''}`"
        :aria-pressed="cell.date === selectedDate"
        @click="toggleDay(cell.date, cell.inMonth)"
      >
        <span class="calendar-day">{{ cell.day }}</span>
        <span v-if="cell.inMonth && byDate.has(cell.date)" class="calendar-icons">
          <span v-for="entry in byDate.get(cell.date)!.slice(0, 2)" :key="entry.item.id" class="calendar-icon" :class="{overdue: entry.overdue, trial: entry.trialEnd && !entry.overdue}">
            <img v-if="entry.item.hasLogo" :src="logo(entry.item)" :alt="`${entry.item.name} Logo`" loading="lazy" draggable="false"/>
            <b v-else aria-hidden="true">{{ initial(entry.item) }}</b>
            <em v-if="entry.overdue" aria-hidden="true">!</em>
          </span>
          <span v-if="byDate.get(cell.date)!.length > 2" class="calendar-more">+{{ byDate.get(cell.date)!.length - 2 }}</span>
        </span>
      </button>
    </div>
    </div>
    </div>
    </div>
    <div class="calendar-upcoming">
      <h3>{{ upcomingTitle }}<button v-if="selectedDate" type="button" @click="selectedDate = ''; upcomingExpanded = false">全部日期</button></h3>
      <p v-if="loading && !items.length" class="calendar-empty" role="status">正在读取订阅…</p>
      <p v-else-if="!upcoming.length" class="calendar-empty">{{ selectedDate ? '这一天没有续费' : '暂无待续费的订阅' }}</p>
      <button v-for="(entry,index) in upcoming" :key="`${entry.item.id}-${entry.date}`" type="button" class="calendar-row" :class="{'preview-hidden': index >= 3 && !upcomingExpanded}" :style="{'--stagger':Math.min(index,8)}" @click="emit('selectItem', entry.item)">
        <span class="calendar-icon row-icon" :class="{overdue: entry.overdue}">
          <img v-if="entry.item.hasLogo" :src="logo(entry.item)" :alt="`${entry.item.name} Logo`" loading="lazy" draggable="false"/>
          <b v-else aria-hidden="true">{{ initial(entry.item) }}</b>
          <em v-if="entry.overdue" aria-hidden="true">!</em>
        </span>
        <span class="calendar-row-main"><strong>{{ entry.item.name }}</strong><small :class="{overdue: entry.overdue}">{{ entry.date }} · {{ entryState(entry) }}{{ entry.item.autoRenew ? ' · 自动续费' : '' }}</small></span>
        <span class="calendar-row-amount">{{ formatMoney(entry.item.currency, entry.item.amountCents) }}</span>
      </button>
      <button v-if="upcoming.length > 3" type="button" class="calendar-expand" :aria-expanded="upcomingExpanded" @click="upcomingExpanded = !upcomingExpanded">{{ upcomingExpanded ? '收起' : `查看全部 ${upcoming.length} 笔` }}</button>
    </div>
    </div>
  </section>
</template>

<style scoped>
/* Refined desk calendar (after marten_maxxx / hauntedbrowser): neutral
   black-white-grey, colour comes from the subscription icons themselves. */
.subscription-calendar{position:relative;max-width:880px;margin:18px auto 20px;padding:2px 2px 6px}
.calendar-layout{display:grid;grid-template-areas:"total" "board" "upcoming";gap:22px 12px}
.calendar-total{grid-area:total;padding:2px 4px 0;display:grid;gap:3px;min-width:0}
.calendar-upcoming{grid-area:upcoming}
.calendar-board{grid-area:board;position:relative;border:1px solid color-mix(in srgb,var(--line) 45%,transparent);border-radius:24px;padding:30px 22px 18px;background:var(--surface);
  box-shadow:0 2px 6px rgb(20 24 21 / 3%),0 24px 56px rgb(20 24 21 / 7%)}
.calendar-board::before{content:"";position:absolute;inset:0;border:1px solid color-mix(in srgb,var(--line) 35%,transparent);border-radius:24px;background:var(--surface);z-index:-1;transform:translateY(6px) scale(.995);opacity:.55}
.calendar-curl{position:absolute;top:0;left:0;right:0;height:22px;border-radius:24px 24px 50% 50%/24px 24px 12px 12px;pointer-events:none;transform-origin:top center;
  background:linear-gradient(180deg,rgb(20 24 21 / 6%),transparent);animation:calendar-curl .45s ease both}
@keyframes calendar-curl{from{opacity:0;transform:scaleY(.3)}55%{opacity:1}to{opacity:.5;transform:scaleY(1)}}
.calendar-drag{overflow:hidden;border-radius:14px;touch-action:pan-y;cursor:grab;user-select:none;-webkit-user-select:none}
.calendar-drag.dragging{cursor:grabbing}
.calendar-drag:focus-visible{outline:2px solid color-mix(in srgb,var(--green) 55%,transparent);outline-offset:3px}
.calendar-drag-inner{transition:transform .22s ease;will-change:transform}
.calendar-drag.dragging .calendar-drag-inner{transition:none}
.calendar-drag img{-webkit-user-drag:none}
/* Spiral binding: nine slim pale-silver rings, wide spacing, tiny holes. */
.calendar-rings{position:absolute;top:-10px;left:11%;right:11%;display:flex;justify-content:space-between;pointer-events:none;z-index:2}
.calendar-rings i{position:relative;width:5px;height:21px;border-radius:999px;box-sizing:border-box;
  background:linear-gradient(90deg,#b4b9be,#eceef0 45%,#fbfcfc 55%,#c6cacd);
  box-shadow:inset 0 0 0 .5px rgb(90 98 104 / 22%),1px 2px 3px rgb(20 24 21 / 10%)}
.calendar-rings i::before{content:"";position:absolute;left:50%;bottom:0;width:4px;height:4px;border-radius:50%;transform:translateX(-50%);
  background:radial-gradient(circle,rgb(70 78 84 / 42%),rgb(70 78 84 / 12%) 70%,transparent)}
.calendar-head{display:flex;align-items:center;gap:14px}
.calendar-total>span{font-size:12px;color:var(--muted)}
.calendar-total>strong{font-size:30px;line-height:1.15;font-weight:720;letter-spacing:-.02em;color:var(--text);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.calendar-total>small{font-size:12px;color:var(--muted);line-height:1.6}
.calendar-nav{display:flex;align-items:center;gap:2px;width:100%}
.calendar-nav>strong{font-size:17px;font-weight:720;letter-spacing:-.01em;margin-right:auto;color:var(--text)}
.calendar-nav>strong span{font-weight:450;color:color-mix(in srgb,var(--muted) 72%,transparent)}
.calendar-nav button{display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:32px;border:0;border-radius:999px;background:transparent;color:color-mix(in srgb,var(--text) 62%,transparent);cursor:pointer}
.calendar-nav button:hover{background:color-mix(in srgb,var(--text) 5%,transparent);color:var(--text)}
.calendar-nav .calendar-today{min-width:0;padding:0 10px;font-size:12px;color:var(--muted)}
.calendar-error{font-size:12px;color:var(--red);margin:10px 0 0}
.calendar-error button{border:0;background:none;color:var(--green);font-size:12px;cursor:pointer}
.calendar-weekdays,.calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}
.calendar-weekdays{margin-top:18px;color:color-mix(in srgb,var(--muted) 68%,transparent);font-size:10px;font-weight:500;letter-spacing:.1em;text-align:center}
.calendar-grid{margin-top:6px}
.calendar-cell{position:relative;display:grid;align-content:start;justify-items:center;gap:4px;min-height:66px;border:0;border-radius:14px;background:transparent;padding:6px 2px;color:var(--text);font:inherit;transition:background-color .15s ease,box-shadow .15s ease}
.calendar-cell.has-entries{cursor:pointer}
.calendar-cell.has-entries:hover{background:color-mix(in srgb,var(--text) 3.5%,transparent)}
.calendar-cell.selected{background:color-mix(in srgb,var(--text) 4.5%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text) 14%,transparent)}
.calendar-cell.outside{opacity:.3}
.calendar-cell:disabled{cursor:default}
.calendar-day{position:relative;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;font-size:12.5px;font-weight:450;color:color-mix(in srgb,var(--text) 58%,transparent);font-variant-numeric:tabular-nums}
.calendar-cell.today .calendar-day{color:var(--text);font-weight:720}
.calendar-cell.today .calendar-day::after{content:"";position:absolute;left:50%;bottom:-3px;width:4px;height:4px;border-radius:50%;transform:translateX(-50%);background:var(--green)}
.calendar-icons{display:flex;align-items:center;justify-content:center;min-height:30px;max-width:100%}
.calendar-icons .calendar-icon+.calendar-icon{margin-left:-6px}
.calendar-more{margin-left:4px;font-size:10px;color:var(--muted);white-space:nowrap}
/* The logo itself is the tile: no outer white box, just radius + whisper shadow. */
.calendar-icon{position:relative;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;overflow:visible;flex-shrink:0;box-shadow:0 1px 3px rgb(20 24 21 / 12%)}
.calendar-icon img{width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block}
.calendar-icon b{display:grid;place-items:center;width:100%;height:100%;border-radius:inherit;background:color-mix(in srgb,var(--text) 7%,var(--surface));color:color-mix(in srgb,var(--text) 72%,transparent);font-size:13px;font-weight:600}
.calendar-icon em{position:absolute;right:-4px;top:-5px;display:grid;place-items:center;width:13px;height:13px;border:1.5px solid var(--surface);border-radius:50%;background:var(--red);color:#fff;font-size:9px;font-style:normal;font-weight:700;line-height:1;z-index:2}
.calendar-grid.slide-from-right{animation:calendar-slide-right .28s ease both}
.calendar-grid.slide-from-left{animation:calendar-slide-left .28s ease both}
@keyframes calendar-slide-right{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}
@keyframes calendar-slide-left{from{opacity:0;transform:translateX(-14px)}to{opacity:1;transform:none}}
.calendar-row{animation:calendar-row-in .3s ease both;animation-delay:calc(var(--stagger,0)*35ms)}
@keyframes calendar-row-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.calendar-grid.slide-from-right,.calendar-grid.slide-from-left,.calendar-row,.calendar-curl{animation:none}.calendar-cell,.calendar-drag-inner{transition:none}}
/* Right rail: no card chrome, hairline rows, breathing room. */
.calendar-upcoming{padding:2px 4px 0;min-width:0}
.calendar-upcoming h3{display:flex;align-items:center;gap:10px;margin:6px 0 4px;font-size:14px;font-weight:680;color:var(--text)}
.calendar-upcoming h3 button{border:0;background:none;color:var(--muted);font-size:12px;cursor:pointer;padding:0}
.calendar-empty{margin:8px 0 12px;font-size:12px;color:var(--muted)}
.calendar-row{display:flex;align-items:center;gap:12px;width:100%;min-width:0;border:0;border-top:1px solid color-mix(in srgb,var(--line) 55%,transparent);background:none;padding:11px 2px;text-align:left;cursor:pointer;color:var(--text);font:inherit}
.calendar-row:hover{background:color-mix(in srgb,var(--text) 2.5%,transparent)}
.row-icon{width:34px;height:34px;border-radius:10px}
.calendar-row-main{display:grid;gap:2px;flex:1;min-width:0}
.calendar-row-main strong{font-size:13.5px;font-weight:600;overflow-wrap:anywhere}
.calendar-row-main small{font-size:11.5px;color:var(--muted)}
.calendar-row-main small.overdue{color:var(--red)}
.calendar-row-amount{font-size:13.5px;font-weight:550;white-space:nowrap;font-variant-numeric:tabular-nums}
.calendar-expand{display:none}
@media(max-width:1023px){
  .calendar-row.preview-hidden{display:none}
  .calendar-expand{display:flex;align-items:center;justify-content:center;gap:4px;width:100%;min-height:44px;border:0;border-top:1px solid color-mix(in srgb,var(--line) 55%,transparent);background:none;padding:0 2px;color:var(--muted);font:inherit;font-size:12.5px;cursor:pointer}
  .calendar-expand:active{color:var(--text)}
}
@media(max-width:600px){
  .subscription-calendar{margin:10px auto 14px}
  .calendar-layout{gap:14px 12px}
  /* Compact amount head: label + amount on one line, scope note below. */
  .calendar-total{display:flex;flex-wrap:wrap;align-items:baseline;gap:1px 9px;padding-top:0}
  .calendar-total>small{flex-basis:100%}
  .calendar-board{padding:22px 14px 10px;border-radius:22px}
  .calendar-board::before{border-radius:22px}
  .calendar-rings{top:-9px;left:9%;right:9%}
  .calendar-rings i{height:19px}
  .calendar-rings i:nth-child(n+8){display:none}
  .calendar-head{gap:8px}
  .calendar-total>strong{font-size:24px}
  .calendar-weekdays{margin-top:10px}
  .calendar-cell{min-height:50px;padding:5px 0;border-radius:12px}
  .calendar-icon{width:24px;height:24px;border-radius:7px}
  .calendar-icon b{font-size:11px}
  .calendar-icons{min-height:26px}
  .calendar-icons .calendar-icon+.calendar-icon{margin-left:-9px}
  .calendar-more{font-size:9px;margin-left:2px}
  .calendar-nav>strong{font-size:16px}
  .calendar-row-amount{font-size:12.5px}
}
/* Desktop: desk calendar left, headline total + upcoming right, no card on right. */
@media(min-width:1024px){
  .subscription-calendar{max-width:1180px}
  .calendar-layout{grid-template-columns:minmax(0,1.55fr) minmax(300px,1fr);grid-template-areas:"board total" "board upcoming";grid-template-rows:auto minmax(0,1fr);column-gap:40px;row-gap:16px;align-items:start}
  .calendar-board{padding:32px 28px 20px}
  .calendar-total{padding-top:14px}
  .calendar-total>strong{font-size:40px}
  .calendar-upcoming{max-height:460px;overflow-y:auto;scrollbar-width:thin;padding-right:2px}
  .calendar-upcoming h3{font-size:15px}
  .calendar-cell{min-height:70px;padding:7px 2px}
  .calendar-icons{min-height:40px}
  .calendar-icons .calendar-icon{width:38px;height:38px;border-radius:11px}
  .calendar-icons .calendar-icon b{font-size:16px}
  .calendar-icons .calendar-icon+.calendar-icon{margin-left:-8px}
  /* Date shrinks to a tiny white badge at the icon's lower right. */
  .calendar-cell.has-entries .calendar-day{position:absolute;right:4px;bottom:4px;z-index:2;width:auto;min-width:16px;height:16px;padding:0 3px;border:1px solid color-mix(in srgb,var(--line) 80%,transparent);border-radius:999px;background:var(--surface);color:color-mix(in srgb,var(--text) 66%,transparent);font-size:9.5px;font-weight:600;box-shadow:0 1px 2px rgb(20 24 21 / 8%)}
  .calendar-cell.has-entries.today .calendar-day{color:var(--green);border-color:color-mix(in srgb,var(--green) 40%,transparent)}
  .calendar-cell.has-entries.today .calendar-day::after{display:none}
  .calendar-cell.has-entries .calendar-icons{margin-top:11px}
}
</style>
