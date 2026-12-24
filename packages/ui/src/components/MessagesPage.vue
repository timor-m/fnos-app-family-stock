<script setup lang="ts">
import type {ReminderType} from '../composables/useMessagePreferences';
import {draftNeedsAction,inventoryExpiry} from '../utils/inventory-presentation';
import { formatDate, formatDateTime, formatQuantity } from '../utils/format';
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import { Camera, CheckCircle2, ChevronRight, MessageSquare, TriangleAlert } from "@lucide/vue";
import { feedbackStatus, type FeedbackTicket } from '../utils/feedback-service';
import ModalFrame from "./form/ModalFrame.vue";
import ListPagination from "./ListPagination.vue";
import type { Dashboard, IntakeDraft, InventoryItem } from "../types/api";

const props = withDefaults(defineProps<{
  settingsOpen?: boolean;
  reminderMuted?: ReminderType[];
  hasIgnoredReminders?: boolean;
  deletingIntakeId?: string;
  intakeDrafts: IntakeDraft[];
  dashboard?: Dashboard | null;
  feedbackUpdates?: FeedbackTicket[];
  intakePage?: number;
  intakeTotal?: number;
  intakePageSize?: number;
  intakePending?: boolean;
  intakeError?: string;
}>(), { intakePage: 1, intakePageSize: 20, intakePending: false, intakeError: '' });

const pendingDrafts = computed(() =>
  props.intakeDrafts.filter((item) => !["completed", "cancelled"].includes(item.status))
);

type MessageFilter='all'|'intakes'|'inventory'|'subscriptions'|'feedback';
const reminderOptions=[{value:'expiry',label:'临期与过期'},{value:'lowStock',label:'低库存'},{value:'medicine',label:'药品包装核对'},{value:'subscriptions',label:'订阅续费'},{value:'warranty',label:'设备保修'},{value:'maintenance',label:'设备维护'}] as const;
const filter=ref<MessageFilter>('all');
const filterStrip=ref<HTMLElement|null>(null),moreFilters=ref(false),previousFilters=ref(false);
let filterResize:ResizeObserver|undefined;
function updateFilterOverflow(){const el=filterStrip.value;previousFilters.value=Boolean(el&&el.scrollLeft>1);moreFilters.value=Boolean(el&&el.scrollWidth-el.clientWidth-el.scrollLeft>1);}
function revealSelectedFilter(){
 const el=filterStrip.value;
 if(el&&window.matchMedia('(max-width: 760px)').matches){
  const selected=el.querySelector<HTMLElement>('[aria-pressed="true"]');
  if(selected){
   const strip=el.getBoundingClientRect(),button=selected.getBoundingClientRect();
   // Scroll only this strip and keep the selected label clear of the edge hints.
   if(button.left<strip.left+22)el.scrollLeft+=button.left-strip.left-22;
   else if(button.right>strip.right-22)el.scrollLeft+=button.right-strip.right+22;
  }
 }
 updateFilterOverflow();
}
onMounted(()=>{
 if(filterStrip.value&&typeof ResizeObserver!=='undefined'){filterResize=new ResizeObserver(revealSelectedFilter);filterResize.observe(filterStrip.value);}
 else window.addEventListener('resize',revealSelectedFilter);
 revealSelectedFilter();
});
onBeforeUnmount(()=>{filterResize?.disconnect();window.removeEventListener('resize',revealSelectedFilter);});
const showIntakes=computed(()=>filter.value==='all'||filter.value==='intakes');
const intakeCount = computed(() => props.intakeTotal ?? pendingDrafts.value.length);
const feedbackPage = ref(1), subscriptionPage = ref(1), medicinePage = ref(1);
const visibleFeedback = computed(() => (props.feedbackUpdates || []).slice(0, feedbackPage.value * 10));
const visibleSubscriptionReminders = computed(() => (props.dashboard?.subscriptionReminders || []).slice(0, subscriptionPage.value * 10));
const visibleMedicineReview = computed(() => (props.dashboard?.medicineReview || []).slice(0, medicinePage.value * 10));
watch(() => [props.feedbackUpdates?.length || 0, props.dashboard?.subscriptionReminders?.length || 0, props.dashboard?.medicineReview?.length || 0], counts => {
  [feedbackPage, subscriptionPage, medicinePage].forEach((page, index) => { page.value = Math.min(page.value, Math.max(1, Math.ceil(counts[index] / 10))); });
});
const draftSections=computed(()=>[
  {label:'录入任务',items:pendingDrafts.value.filter(draftNeedsAction)},
  {label:'后台处理中',items:pendingDrafts.value.filter(item=>!draftNeedsAction(item))}
]);
const emit = defineEmits<{
  (event: "update:settings-open", open: boolean): void;
  (event: "update:intake-page", page: number): void;
  (event: "retry-intakes"): void;
  (event: "delete-intake", item: IntakeDraft): void;
  (event: "ignore-reminder", type:ReminderType, id?:string): void;
  (event: "toggle-reminder", type:ReminderType): void;
  (event: "restore-reminders"): void;
  (event: "show-subscriptions"): void;
  (event: "open-device",batchId:string): void;
  (event: "show-expiry"): void;
  (event: "show-low-stock"): void;
  (event: "open-medicine", item: InventoryItem): void;
  (event: "open-intake", intakeId: string): void;
  (event: "open-feedback", number: string): void;
}>();

function intakeStatus(item: IntakeDraft) {
  const stage = item.processingStage || item.status;
  const states: Record<string, { label: string; tone: string }> = {
    draft: { label: "草稿", tone: "neutral" },
    queued: { label: "排队中", tone: "notice" },
    waiting_runtime: { label: "等待 OCR 环境", tone: "warning" },
    ocr_processing: { label: "图片识别中", tone: "notice" },
    rule_parsing: { label: "规则解析中", tone: "notice" },
    ai_queued: { label: "等待整理", tone: "notice" },
    ai_processing: { label: "信息整理中", tone: "notice" },
    retry_wait: { label: "等待重试", tone: "warning" },
    needs_review: { label: "待确认", tone: "success" },
    failed: { label: "识别失败", tone: "danger" },
    completed: { label: "已入库", tone: "success" }
  };
  return states[stage] || { label: stage, tone: "neutral" };
}

function intakeName(item: IntakeDraft) {
  return typeof item.userValues.name === "string" && item.userValues.name
    ? item.userValues.name
    : `${item.categoryName || "商品"}拍照草稿`;
}

const inventoryReminderCount = computed(() =>
  (props.dashboard && props.dashboard.summary.expiringCount + props.dashboard.summary.expiredCount > 0 ? 1 : 0) +
  (props.dashboard?.summary.lowStockCount ? 1 : 0) +
  (props.dashboard?.medicineReview?.length || 0) + (props.dashboard?.warrantyReminders?.length||0) + (props.dashboard?.maintenanceReminders?.length||0)
);
const filters=computed(()=>{
 const intakes=intakeCount.value,inventory=inventoryReminderCount.value,subscriptions=props.dashboard?.subscriptionReminders?.length||0,feedback=props.feedbackUpdates?.length||0;
 return [
  {value:'all',label:'全部',short:'全部',count:intakes+inventory+subscriptions+feedback},
  {value:'intakes',label:'录入任务',short:'录入',count:intakes},
  {value:'inventory',label:'库存提醒',short:'库存',count:inventory},
  {value:'subscriptions',label:'订阅续费',short:'续费',count:subscriptions},
  {value:'feedback',label:'反馈更新',short:'反馈',count:feedback}
 ] as const;
});
watch([filters,filter],revealSelectedFilter,{flush:'post'});
const selectedFilter=computed(()=>filters.value.find(option=>option.value===filter.value)!);
const hasPending=computed(()=>selectedFilter.value.count>0||showIntakes.value&&(props.intakePending||Boolean(props.intakeError)));
const description = computed(() => [
  intakeCount.value ? `${intakeCount.value} 条录入任务` : "",
  inventoryReminderCount.value ? `${inventoryReminderCount.value} 组库存提醒` : "",
  props.feedbackUpdates?.length ? `${props.feedbackUpdates.length} 条反馈更新` : "",
  props.dashboard?.subscriptionReminders?.length ? `${props.dashboard.subscriptionReminders.length} 项待续费` : ""
].filter(Boolean).join(" · ") || "临期、库存和录入任务集中查看");
</script>

<template>
  <section class="messages-page" aria-label="消息通知">
    <div class="messages-filter-scroll" :class="{'has-more':moreFilters,'has-previous':previousFilters}">
    <div ref="filterStrip" class="messages-filters" role="group" aria-label="消息分类" @scroll.passive="updateFilterOverflow">
      <button v-for="option in filters" :key="option.value" type="button" :aria-label="option.label" :aria-pressed="filter===option.value" @click="filter=option.value"><span class="filter-full">{{option.label}}</span><span class="filter-short">{{option.short}}</span><small v-if="option.count">{{option.count}}</small></button>
    </div>
    </div>
    <ModalFrame :open="!!settingsOpen" title="提醒显示设置" compact @close="emit('update:settings-open',false)">
      <div class="message-display-settings">
      <p>仅影响当前账号、当前家庭在本浏览器的消息列表和红点。库存数据及外部推送继续按原设置处理。</p>
      <div class="message-setting-options"><label v-for="option in reminderOptions" :key="option.value"><input type="checkbox" :checked="!reminderMuted?.includes(option.value)" @change="emit('toggle-reminder',option.value)" />{{option.label}}</label></div>
      <button v-if="hasIgnoredReminders" type="button" class="message-view-all" @click="emit('restore-reminders')">恢复已忽略提醒</button>
      <p class="message-settings-hint">更改后立即生效</p>
      </div>
    </ModalFrame>
    <p class="messages-summary">{{filter==='all'?description:`${selectedFilter.count} ${filter==='inventory'?'组':filter==='intakes'||filter==='feedback'?'条':'项'}${selectedFilter.label}`}}</p>
    <div class="message-content">
      <section v-if="(filter==='all'||filter==='feedback')&&feedbackUpdates?.length" class="message-section">
        <h3>反馈更新 <span>{{ feedbackUpdates.length }}</span></h3>
        <div class="message-list">
          <button v-for="item in visibleFeedback" :key="item.number" type="button" @click="emit('open-feedback', item.number)">
            <div class="message-reminder-icon"><MessageSquare :size="18" /></div>
            <div class="task-main"><strong>{{ item.title }}</strong><span>{{ item.number }} · {{ feedbackStatus[item.status] || item.status }} · 有新回复或进展</span><time :datetime="item.updatedAt">{{ formatDateTime(item.updatedAt) }}</time></div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
        </div>
        <ListPagination v-if="feedbackUpdates.length>10" v-model:page="feedbackPage" :total="feedbackUpdates.length" :page-size="10" label="反馈更新分页" />
      </section>
      <section v-if="(filter==='all'||filter==='subscriptions')&&dashboard?.subscriptionReminders?.length" class="message-section">
        <h3>订阅续费 <span>{{dashboard.subscriptionReminders.length}}</span></h3>
        <div class="message-list"><div class="message-action-row" v-for="item in visibleSubscriptionReminders" :key="item.id"><button type="button" @click="emit('show-subscriptions')"><div class="message-reminder-icon"><TriangleAlert :size="18"/></div><div class="task-main"><strong>{{item.name}}</strong><span>{{item.isTrial?'试用后每期 ':''}}{{item.currency}} {{(item.amountCents/100).toFixed(2)}} · {{item.nextPaymentDate}} · {{item.isTrial?(item.daysRemaining<0?'试用已结束':item.daysRemaining===0?'今天试用结束':'试用即将结束'):item.daysRemaining<0?'已逾期':item.daysRemaining===0?'今天付费':'即将续费'}}{{item.autoRenew?' · 自动续费':''}}</span></div><ChevronRight class="message-arrow" :size="16"/></button>
            <button type="button" class="message-dismiss ignore-reminder" aria-label="忽略此次提醒" @click="emit('ignore-reminder','subscriptions',item.id)">忽略<span class="filter-full">此次提醒</span></button>
          </div></div>
        <ListPagination v-if="dashboard.subscriptionReminders.length>10" v-model:page="subscriptionPage" :total="dashboard.subscriptionReminders.length" :page-size="10" label="订阅提醒分页" />
        <button class="message-view-all" type="button" @click="emit('show-subscriptions')">查看全部订阅<ChevronRight :size="13" /></button>
      </section>
      <section v-if="(filter==='all'||filter==='inventory')&&inventoryReminderCount" class="message-section">
        <h3>库存提醒 <span>{{ inventoryReminderCount }}</span></h3>
        <div class="message-list">
          <div class="message-action-row" v-if="dashboard && dashboard.summary.expiringCount + dashboard.summary.expiredCount"><button type="button" @click="emit('show-expiry')">
            <div class="message-reminder-icon"><TriangleAlert :size="18" /></div>
            <div class="task-main"><strong>核对临期与过期物品</strong><span>{{ dashboard.summary.expiredCount }} 个已过期 · {{ dashboard.summary.expiringCount }} 个临期，查看并处理</span></div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
            <button type="button" class="message-dismiss ignore-reminder" aria-label="忽略此次提醒" @click="emit('ignore-reminder','expiry')">忽略<span class="filter-full">此次提醒</span></button>
          </div>
          <div class="message-action-row" v-if="dashboard?.summary.lowStockCount"><button type="button" @click="emit('show-low-stock')">
            <div class="message-reminder-icon"><TriangleAlert :size="18" /></div>
            <div class="task-main"><strong>核对低库存</strong><span>{{ dashboard.summary.lowStockCount }} 种物品达到提醒阈值，检查是否需要补充</span></div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
            <button type="button" class="message-dismiss ignore-reminder" aria-label="忽略此次提醒" @click="emit('ignore-reminder','lowStock')">忽略<span class="filter-full">此次提醒</span></button>
          </div>
          <div v-for="item in (dashboard?.maintenanceReminders || [])" :key="item.id" class="message-action-row"><button type="button" @click="emit('open-device',item.batchId)"><div class="message-reminder-icon"><TriangleAlert :size="18" /></div><div class="task-main"><strong>{{item.productName}} · {{item.name}}</strong><span>{{item.deviceNumber}} · {{item.locationName}}{{item.storagePlaceName?` / ${item.storagePlaceName}`:''}} · {{item.nextDue}} · {{item.daysRemaining<0?`维护已逾期 ${-item.daysRemaining} 天`:item.daysRemaining===0?'今天维护':`${item.daysRemaining} 天后维护`}}</span></div><ChevronRight class="message-arrow" :size="16" /></button><button type="button" class="message-dismiss ignore-reminder" aria-label="忽略此次提醒" @click="emit('ignore-reminder','maintenance',item.id)">忽略<span class="filter-full">此次提醒</span></button></div>
          <div v-for="item in (dashboard?.warrantyReminders || [])" :key="item.batchId" class="message-action-row"><button type="button" @click="emit('open-device',item.batchId)"><div class="message-reminder-icon"><TriangleAlert :size="18" /></div><div class="task-main"><strong>{{item.name}}{{item.deviceNumber?` · ${item.deviceNumber}`:''}}</strong><span>{{item.locationName}}{{item.storagePlaceName?` / ${item.storagePlaceName}`:''}} · {{item.warrantyUntil}} 保修截止 · {{item.daysRemaining===0?'今天到期':`剩余 ${item.daysRemaining} 天`}}</span></div><ChevronRight class="message-arrow" :size="16" /></button><button type="button" class="message-dismiss ignore-reminder" aria-label="忽略此次提醒" @click="emit('ignore-reminder','warranty',item.batchId)">忽略<span class="filter-full">此次提醒</span></button></div>
          <div class="message-action-row" v-for="item in visibleMedicineReview" :key="item.batchId">
            <button type="button" @click="emit('open-medicine', item)">
            <div class="message-reminder-icon"><TriangleAlert :size="18" /></div>
            <div class="task-main">
              <strong>{{ item.name }} · {{ item.medicine?.configured ? '核对包装状态或期限' : '确认实际包装' }}</strong>
              <span>{{ item.locationName }}{{ item.storagePlaceName ? ` · ${item.storagePlaceName}` : '' }} · {{ formatQuantity(item.quantity) }}{{ item.unit }} · {{ inventoryExpiry(item).label }} {{ formatDate(inventoryExpiry(item).date) }}</span>
            </div>
            <ChevronRight class="message-arrow" :size="16" />
          </button>
            <button type="button" class="message-dismiss ignore-reminder" aria-label="忽略此次提醒" @click="emit('ignore-reminder','medicine',item.batchId)">忽略<span class="filter-full">此次提醒</span></button>
          </div>
        </div>
        <ListPagination v-if="(dashboard?.medicineReview?.length || 0)>10" v-model:page="medicinePage" :total="dashboard?.medicineReview?.length || 0" :page-size="10" label="药品核对分页" />
      </section>

      <template v-for="section in draftSections" :key="section.label">
        <section v-if="showIntakes&&section.items.length" class="message-section">
          <h3>{{ section.label }} <span>已加载 {{ section.items.length }} 条</span></h3>
          <div class="message-list">
            <div class="message-action-row" v-for="item in section.items" :key="item.id">
              <button type="button" @click="emit('open-intake', item.id)">
              <div class="task-image-count"><Camera :size="18" /><span>{{ item.imageCount }}</span></div>
              <div class="task-main">
                <strong>{{ intakeName(item) }}</strong>
                <span>{{ item.categoryName || '未分类' }} · {{ item.completedJobCount }}/{{ item.imageCount }} 张已处理</span>
                <div class="message-task-meta">
                  <span :class="['status-chip', intakeStatus(item).tone]">{{ intakeStatus(item).label }}</span>
                  <time :datetime="item.updatedAt">{{ formatDateTime(item.updatedAt) }}</time>
                </div>
              </div>
              <ChevronRight class="message-arrow" :size="16" />
            </button>
            <button type="button" class="message-dismiss" :disabled="Boolean(deletingIntakeId)" @click="emit('delete-intake',item)">{{deletingIntakeId===item.id?'正在删除…':'删除草稿'}}</button>
          </div>
          </div>
        </section>
      </template>

      <template v-if="showIntakes">
      <p v-if="intakeError" class="message-intake-error" role="alert"><span>{{ intakeError }}</span><button type="button" :disabled="intakePending" @click="emit('retry-intakes')">重试</button></p>
      <p v-if="intakePending && !pendingDrafts.length" class="message-loading" role="status">正在加载录入任务…</p>
      <ListPagination :error="intakeError" :page="intakePage" :total="intakeCount" :page-size="intakePageSize" :pending="intakePending" label="待处理录入任务分页" @update:page="emit('update:intake-page', $event)" />

      </template>

      <div v-if="!hasPending" class="empty-state message-empty">
        <CheckCircle2 :size="32" />
        <strong>{{filter==='all'?'暂无待处理事项':`暂无${selectedFilter.label}`}}</strong>
        <span>{{hasIgnoredReminders?'已忽略的提醒可在“提醒显示设置”中恢复':filter==='all'?'反馈更新、订阅续费、临期、低库存、药品核对及录入任务会显示在这里':'有新的相关事项时，会显示在这里'}}</span>
        <button v-if="filter!=='all'" type="button" class="secondary-action" @click="filter='all'">查看全部消息</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.messages-page{min-width:0;max-width:1100px}
.messages-filter-scroll{position:relative;min-width:0;margin-bottom:8px}
.messages-filters{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.messages-filters button{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:var(--filter-control-height);min-height:var(--filter-control-height);flex-shrink:0;border:1px solid var(--line);border-radius:7px;padding:4px 10px;background:var(--surface);color:var(--muted);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
.messages-filters button[aria-pressed=true]{background:var(--green-soft);border-color:var(--green);color:var(--green);font-weight:600}
.messages-filters button:focus-visible{outline:2px solid var(--green);outline-offset:2px}
.messages-filters small{font-size:var(--type-caption);font-weight:400}
.messages-summary{margin:0 0 14px;color:var(--muted);font-size:12px;line-height:1.7}
.messages-page .message-content{padding:0;overflow:visible;gap:18px}
@media(min-width:1000px){.messages-page .message-list{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}}
@media(max-width:760px){.messages-filter-scroll{margin-bottom:5px}.messages-filter-scroll::before,.messages-filter-scroll::after{content:'';position:absolute;inset:0 0 2px auto;width:22px;background:linear-gradient(to right,transparent,var(--bg));opacity:0;pointer-events:none;transition:opacity 120ms ease}.messages-filter-scroll::before{inset:0 auto 2px 0;background:linear-gradient(to left,transparent,var(--bg))}.messages-filter-scroll.has-previous::before,.messages-filter-scroll.has-more::after{opacity:1}.messages-filters{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:5px;padding-bottom:2px}.messages-filters::-webkit-scrollbar{display:none}.messages-filters button{min-height:30px;padding:4px 8px;font-size:var(--type-caption);gap:4px}.messages-summary{margin-bottom:10px;font-size:var(--type-caption)}.messages-page .message-content{gap:14px}.messages-page .message-section h3{margin-bottom:8px;font-size:13px}.messages-page .message-list{gap:8px}.messages-page .message-list>button{padding:10px;gap:8px;border-radius:10px}.messages-page .message-list .task-image-count,.messages-page .message-reminder-icon{width:32px;height:32px;border-radius:8px}.messages-page .message-list .task-main strong{font-size:13px}.messages-page .message-list .task-main>span{font-size:var(--type-caption)}.messages-page .message-empty{min-height:180px}}

.message-view-all{display:flex;align-items:center;gap:3px;margin:10px 0 0 auto;border:0;border-radius:6px;background:transparent;color:var(--green);height:30px;padding:0 6px;font:inherit;font-size:var(--type-caption);cursor:pointer}
.message-intake-error{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:12px 0 0;color:var(--red);font-size:12px;line-height:1.6;overflow-wrap:anywhere}.message-intake-error>span{min-width:0}.message-intake-error button{position:relative;flex-shrink:0;border:1px solid var(--line);border-radius:7px;height:30px;padding:0 10px;background:var(--surface);color:var(--text);font:inherit;cursor:pointer}.message-intake-error button:disabled{opacity:.45;cursor:default}.message-intake-error button:focus-visible{outline:2px solid var(--green);outline-offset:3px}
.message-view-all:focus-visible{outline:2px solid var(--green);outline-offset:3px}.message-loading{font-size:12px;color:var(--muted);padding:8px 0}
@media(max-width:760px),(pointer:coarse){.message-view-all{position:relative}.message-view-all::before,.message-intake-error button::before{content:'';position:absolute;inset:-5px 0}}

.message-display-settings{padding:0 22px 22px;font-size:12px;color:var(--muted)}
.message-display-settings p{font-size:12px;line-height:1.5;margin:2px 0 4px;color:var(--muted)}
.message-setting-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px;margin-top:14px}
.message-setting-options label{position:relative;display:flex;align-items:center;gap:8px;min-height:40px;cursor:pointer;color:var(--text)}
.message-setting-options input{accent-color:var(--green)}
.message-display-settings .message-settings-hint{margin:14px 0 0;font-size:var(--type-caption)}
.message-action-row{min-width:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:10px;background:var(--surface);overflow:hidden}
.message-action-row>button:first-child{display:flex;align-items:center;gap:12px;min-width:0;width:100%;padding:14px;border:0;background:transparent;text-align:left;color:var(--text);font:inherit;cursor:pointer}
.message-action-row>button:first-child .task-main{flex:1;min-width:0;overflow-wrap:anywhere}
.message-action-row>button:first-child:hover{background:var(--surface-soft)}
.message-dismiss{align-self:flex-end;min-height:36px;padding:4px 12px;border:0;background:transparent;font:inherit;font-size:12px;color:var(--muted);cursor:pointer}
.message-dismiss:hover{color:var(--green)}
.message-action-row button:focus-visible{outline:2px solid var(--green);outline-offset:-3px}
.message-dismiss:disabled{opacity:.5;cursor:default}
@media(max-width:760px),(pointer:coarse){.message-action-row>button:first-child{padding:10px;gap:8px}.message-dismiss{min-height:44px}.message-setting-options label{min-height:44px}.message-setting-options label::before{content:"";position:absolute;inset:-4px 0}}

.filter-short{display:none}
@media(max-width:760px){
 .filter-short{display:inline}
 .filter-full{display:none}
 .messages-filters{gap:3px}
 .messages-filters button{min-height:34px;padding-inline:7px;gap:3px;font-size:var(--type-label)}
 .message-action-row:has(.ignore-reminder){flex-direction:row;align-items:center}
 .message-action-row:has(.ignore-reminder)>button:first-child{flex:1;padding-right:3px}
 .message-action-row .ignore-reminder{align-self:center;min-width:48px;padding:0 8px;border-left:1px solid var(--line)}
}
@media(max-width:360px){
 .messages-filters button{padding-inline:5px}
}
</style>
