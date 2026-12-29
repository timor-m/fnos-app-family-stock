<script setup lang="ts">
import OverviewAnalysis from './OverviewAnalysis.vue';
import {homeActions,defaultHome,type HomeAction} from '../../../shared/home';
import {ScanBarcode,Camera,Receipt,Shirt,Bell} from '@lucide/vue';
import {computed} from 'vue';
import {inventoryExpiry,pendingActionCount,draftNeedsAction} from '../utils/inventory-presentation';
import { AlertTriangle, Boxes, CheckCircle2, ChevronRight, CreditCard, Clock3, PackageOpen, PackagePlus } from "@lucide/vue";
import InventoryTable from "./InventoryTable.vue";
import {
  expiryClass,
  expiryLabel,
  formatDate,
  formatQuantity
} from "../utils/format";
import type { Dashboard, IntakeDraft, InventoryItem, LowStockItem } from "../types/api";

const props=defineProps<{
  dashboard: Dashboard;
  intakeDrafts?:IntakeDraft[];
  recentItems: InventoryItem[];
  filtered: boolean;
  quickActionBusyId?: string;
  intakeCounts?:{actionCount:number;processingCount:number}|null;
}>();

const icons={scan:ScanBarcode,manual:PackagePlus,photo:Camera,receipt:Receipt,wardrobe:Shirt,messages:Bell,inventory:Boxes,expiry:Clock3,subscriptions:CreditCard};
const home=computed(()=>props.dashboard.homePreferences??defaultHome);
const low=computed(()=>[...props.dashboard.lowStockGroups||[],...props.dashboard.lowStock].slice(0,home.value.limit));
const paired=computed(()=>{
  const keys=home.value.modules;
  return keys.includes('expiry')&&keys.includes('low')&&Math.abs(keys.indexOf('expiry')-keys.indexOf('low'))===1;
});
const actionCount=computed(()=>pendingActionCount(props.dashboard,props.intakeDrafts||[],props.intakeCounts?.actionCount));
const processingCount=computed(()=>props.intakeCounts?.processingCount??(props.intakeDrafts||[]).filter(item=>!['completed','cancelled'].includes(item.status)&&!draftNeedsAction(item)).length);
const subscriptions=computed(()=>(props.dashboard.subscriptions||[]).filter(item=>item.status==='active'));
const renewalCount=computed(()=>{
 const cutoff=new Date();cutoff.setHours(0,0,0,0);cutoff.setDate(cutoff.getDate()+14);
 return subscriptions.value.filter(item=>new Date(`${item.nextPaymentDate}T00:00:00`).getTime()<=cutoff.getTime()).length;
});
const emit = defineEmits<{
  (event:"shortcut",key:HomeAction):void;
  (event: "show-pending"):void;
  (event: "open-device",batchId:string):void;
  (event: "navigate", view: "inventory" | "expiry" | "intakes" | "subscriptions" | "expenses"): void;
  (event: "show-low-stock"): void;
  (event: "operate", item: InventoryItem): void;
  (event: "quick-consume", item: InventoryItem, mode: "one" | "all"): void;
  (event: "open-group", id:string): void;
  (event: "restock-low-stock", item: LowStockItem): void;
}>();

function placeText(item: InventoryItem) {
  return item.storagePlaceName ? `${item.locationName}·${item.storagePlaceName}` : item.locationName;
}
</script>

<template>
 <div class="overview-page" :class="{paired}">
  <template v-for="key in home.modules" :key="key">
  <slot v-if="key==='wardrobe'" name="wardrobe"/>
  <slot v-if="key==='documents'" name="documents"/>
  <nav v-if="key==='shortcuts'" class="home-actions" aria-label="快捷入口">
    <button v-for="action in home.actions" :key="action" type="button" @click="emit('shortcut',action)">
      <component :is="icons[action]" :size="18"/>{{homeActions[action]}}
    </button>
  </nav>
  <OverviewAnalysis v-if="key==='analysis'" :initial="home.chart" :subscriptions="subscriptions" :stats="dashboard.homeStats" @open-expenses="emit('navigate','expenses')"/>
  <section v-if="key==='metrics'" class="metrics" aria-label="库存统计">
    <article
      class="metric-card"
      role="button"
      tabindex="0"
      aria-label="查看全部库存"
      @click="emit('navigate', 'inventory')"
      @keydown.enter.prevent="emit('navigate', 'inventory')"
      @keydown.space.prevent="emit('navigate', 'inventory')"
    >
      <div class="metric-icon green"><Boxes :size="20" /></div>
      <span>在库商品</span>
      <strong>{{ dashboard.summary.productCount }}</strong>
      <small>{{ dashboard.summary.activeBatchCount }} 个在库批次</small>
    </article>

    <article
      class="metric-card"
      role="button"
      tabindex="0"
      aria-label="查看临期管理"
      @click="emit('navigate', 'expiry')"
      @keydown.enter.prevent="emit('navigate', 'expiry')"
      @keydown.space.prevent="emit('navigate', 'expiry')"
    >
      <div class="metric-icon amber"><Clock3 :size="20" /></div>
      <span>30 天内临期</span>
      <strong>{{ dashboard.summary.expiringCount }}</strong>
      <small>{{ dashboard.summary.expiredCount }} 个已过期</small>
    </article>

    <article
      class="metric-card"
      role="button"
      tabindex="0"
      aria-label="查看低库存"
      @click="emit('show-low-stock')"
      @keydown.enter.prevent="emit('show-low-stock')"
      @keydown.space.prevent="emit('show-low-stock')"
    >
      <div class="metric-icon red"><AlertTriangle :size="20" /></div>
      <span>低库存</span>
      <strong>{{ dashboard.summary.lowStockCount }}</strong>
      <small>已达补货阈值</small>
    </article>

    <article
      class="metric-card"
      role="button"
      tabindex="0"
      aria-label="查看待处理"
      @click="emit('show-pending')"
      @keydown.enter.prevent="emit('show-pending')"
      @keydown.space.prevent="emit('show-pending')"
    >
      <div class="metric-icon blue"><PackageOpen :size="20" /></div>
      <span>待处理条目</span>
      <strong>{{ actionCount }}</strong>
      <small>后台处理中 {{ processingCount }} 项</small>
    </article>
  </section>

  <button v-if="key==='subscriptions'&&subscriptions.length" type="button" class="overview-subscriptions" aria-label="查看订阅概况" @click="emit('navigate','subscriptions')">
    <CreditCard :size="21" class="overview-subscription-icon"/>
    <span class="overview-subscription-copy"><span class="overview-subscription-title"><strong>订阅概况</strong><small>14 天内，含已到期</small></span><span>{{ subscriptions.length }} 项订阅 <span class="overview-subscription-divider">·</span> <span :class="{'renewal-attention':renewalCount>0}">{{ renewalCount }} 项即将续费</span></span></span>
    <ChevronRight :size="16"/>
  </button>

    <section v-if="key==='expiry'" class="data-section overview-expiry">
      <header class="section-heading">
        <div>
          <h2>临期关注</h2>
          <p>优先处理日期最近的库存</p>
        </div>
        <button type="button" @click="emit('navigate', 'expiry')">查看全部</button>
      </header>

      <div v-if="dashboard.expiring.length" class="expiry-list">
        <button v-for="item in dashboard.expiring.slice(0, home.limit)" :key="item.batchId" type="button" @click="emit('operate', item)">
          <div class="item-symbol">{{ item.name.slice(0, 1) }}</div>
          <div class="item-main">
            <strong>{{ item.name }}</strong>
            <span>{{ placeText(item) }} · {{ formatQuantity(item.quantity) }}{{ item.unit }}</span>
          </div>
          <div class="expiry-meta">
            <span :class="['status-chip', expiryClass(item.daysRemaining)]">
              {{ expiryLabel(item.daysRemaining) }}
            </span>
            <small><span class="overview-date-label">{{ inventoryExpiry(item).label }} · </span>{{ formatDate(inventoryExpiry(item).date) }}</small>
          </div>
        </button>
      </div>
      <div v-else class="empty-state compact">
        <CheckCircle2 :size="28" />
        <strong>暂无临期库存</strong>
      </div>
    </section>

    <section v-if="key==='low'" class="data-section overview-low">
      <header class="section-heading">
        <div>
          <h2>低库存</h2>
          <p :class="{'overview-limit-note':dashboard.summary.lowStockCount>low.length}">
            已达到设置的补货阈值
            <template v-if="dashboard.summary.lowStockCount > low.length">
              · 共 {{ dashboard.summary.lowStockCount }} 个，这里显示前 {{ low.length }} 个
            </template>
          </p>
        </div>
        <button v-if="dashboard.summary.lowStockCount>low.length" type="button" @click="emit('show-low-stock')">查看全部</button>
      </header>

      <div v-if="low.length" class="stock-list">
        <article v-for="item in low" :key="'groupId' in item ? item.groupId : item.productId" class="low-stock-row">
          <div>
            <strong>{{ item.name }}</strong>
            <span v-if="'groupId' in item">补货分组</span><span v-else-if="item.brand">{{ item.brand }}</span>
          </div>
          <div class="stock-progress">
            <div>
              <span :style="{ width: `${Math.min(100, (item.quantity / Math.max(item.threshold, 1)) * 100)}%` }"></span>
            </div>
            <small>{{ 'groupId' in item ? item.quantity : formatQuantity(item.quantity) }} / {{ 'groupId' in item ? item.threshold : formatQuantity(item.threshold) }} {{ item.unit }}</small>
          </div>
          <button v-if="'groupId' in item" class="quick-action-btn finish" type="button" @click="emit('open-group',item.groupId)">查看分组</button>
          <button v-else class="quick-action-btn finish" type="button" @click="emit('restock-low-stock', item)">
            <PackagePlus :size="13" />补货
          </button>
        </article>
      </div>
      <div v-else class="empty-state compact">
        <CheckCircle2 :size="28" />
        <strong>库存状态正常</strong>
      </div>
    </section>

  <section v-if="key==='maintenance'&&dashboard.maintenanceReminders?.length" class="data-section overview-maintenance" aria-label="设备维护提醒"><header class="section-heading"><div><h2>设备维护</h2><p>7 天内到期及逾期项目</p></div><button type="button" @click="emit('show-pending')">查看全部</button></header><div class="expiry-list"><button v-for="plan in dashboard.maintenanceReminders.slice(0,3)" :key="plan.id" type="button" @click="emit('open-device',plan.batchId)"><span class="item-symbol">{{plan.productName.slice(0,1)}}</span><span class="item-main"><strong>{{plan.productName}} · {{plan.name}}</strong><span>{{plan.locationName}} · {{plan.nextDue}}</span></span><span class="status-chip" :class="plan.daysRemaining<0?'danger':'warning'">{{plan.daysRemaining<0?`逾期 ${-plan.daysRemaining} 天`:plan.daysRemaining===0?'今天维护':`${plan.daysRemaining} 天后`}}</span></button></div></section>
  <section v-if="key==='recent'" class="data-section table-section overview-recent">
    <header class="section-heading">
      <div>
        <h2>最近入库</h2>
        <p>当前家庭最近新增的库存批次</p>
      </div>
      <button type="button" @click="emit('navigate', 'inventory')">全部库存</button>
    </header>
    <InventoryTable
      :items="recentItems.slice(0,home.limit)"
      :filtered="filtered"
      :quick-action-busy-id="quickActionBusyId"
      show-actions
      @operate="emit('operate', $event)"
      @quick-consume="(item, mode) => emit('quick-consume', item, mode)"
    />
  </section>
  </template>
 </div>
</template>

<style scoped>
.overview-page{display:grid;min-width:0;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))}
.overview-page>*{grid-column:1/-1;min-width:0;margin:0}
.overview-page > :deep(.wardrobe-overview),.overview-page > :deep(.documents-overview){margin:0}
@media(min-width:981px){.overview-page.paired>.overview-expiry,.overview-page.paired>.overview-low{grid-column:auto}}
.home-actions{display:flex;gap:8px}
.home-actions button{display:flex;align-items:center;justify-content:center;gap:7px;flex:1;min-height:44px;border:1px solid var(--line);background:var(--surface);color:var(--text);border-radius:10px;font-size:13px;padding:6px 0}
.home-actions svg{color:var(--green)}
.home-actions button:hover{background:var(--green-soft)}
@media(max-width:580px){.home-actions{gap:6px}.home-actions button{flex-direction:column;gap:4px;font-size:12px;min-height:56px}}
.overview-subscriptions{display:flex;align-items:center;gap:12px;width:100%;min-width:0;margin:0;padding:13px 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--text);text-align:left;cursor:pointer}
.overview-subscriptions:hover{background:var(--surface-soft)}
.overview-subscription-icon{flex:none;color:var(--green);background:var(--green-soft);width:32px;height:32px;padding:6px;border-radius:8px}
.overview-subscription-copy{display:grid;gap:4px;flex:1;min-width:0}
.overview-subscription-title{display:flex;align-items:center;flex-wrap:wrap;gap:2px 8px;color:var(--text)}
.overview-subscription-title strong{font-size:14px}
.overview-subscription-copy>span{font-size:12px;line-height:1.4;color:var(--muted)}
.overview-subscription-divider{margin:0 4px}
.overview-subscription-title small{font-size:var(--type-caption);color:var(--muted)}
.overview-subscriptions>svg:last-child{flex:none;color:var(--muted)}
.renewal-attention{color:var(--amber)}
@media(max-width:760px){
.overview-page{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0}
.overview-subscriptions{gap:10px;margin:0;padding:10px 12px;border-radius:10px}
.overview-subscription-copy{gap:3px}

.overview-subscription-copy>span{font-size:var(--type-caption)}
.overview-subscription-title small{font-size:var(--type-caption)}
.overview-page .metrics{gap:7px;margin:0}
.overview-page .metrics article.metric-card{grid-template-columns:28px minmax(0,1fr);column-gap:7px;row-gap:2px;min-height:0;padding:8px 10px;border:1px solid var(--line);border-radius:10px;box-shadow:none}
.overview-page .metric-icon{grid-column:1;grid-row:1/3;align-self:center;width:28px;height:28px;border-radius:7px}
.metric-icon svg{width:16px;height:16px}
.overview-page .metrics article>span{grid-column:2;grid-row:1;font-size:var(--type-caption);line-height:1.5;max-width:none}
.overview-page .metrics strong{grid-column:2;grid-row:2;margin:0;font-size:22px;line-height:1.15}
.overview-page .metrics small{grid-column:1/-1;margin:3px 0 0;font-size:var(--type-caption);line-height:1.5}
.overview-page .data-section{min-width:0;padding:10px;border-radius:10px;box-shadow:none}
.overview-page .section-heading{min-height:30px;flex-wrap:nowrap;align-items:center;gap:8px;padding:0}
.overview-page .section-heading h2{font-size:14px;font-weight:600;line-height:1.5}
.overview-page .section-heading p{font-size:var(--type-caption);line-height:1.5;margin-top:2px}
.overview-page :is(.overview-expiry,.overview-low) .section-heading p:not(.overview-limit-note),.overview-page .overview-recent>.section-heading p{display:none}
.overview-page .section-heading>button{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;min-height:30px;padding:4px 6px;border-radius:6px;font-size:var(--type-caption);font-weight:500}
.overview-page .expiry-list,.overview-page .stock-list{margin-top:6px}
.overview-page .expiry-list>button{grid-template-columns:28px minmax(0,1fr) auto;gap:8px;min-height:48px;padding:6px 0}
.overview-page .item-symbol{width:28px;height:28px;border-radius:7px;font-size:12px}
.overview-page .item-main strong{font-size:12px;line-height:1.5}
.overview-page .item-main span{margin-top:2px;font-size:var(--type-caption);line-height:1.5;overflow-wrap:anywhere}
.overview-page .expiry-meta{min-width:0}
.overview-page .expiry-meta small{margin-top:2px;font-size:var(--type-caption);line-height:1.5}
.overview-date-label{display:none}
.overview-page .status-chip{min-height:20px;padding:2px 5px;font-size:var(--type-caption);font-weight:500;line-height:1.4}
.overview-page .stock-list article.low-stock-row{grid-template-columns:minmax(0,1fr) minmax(64px,80px) auto;gap:8px;min-height:48px;padding:7px 0}
.overview-page .low-stock-row>div:first-child{min-width:0;overflow-wrap:anywhere}
.overview-page .stock-list article.low-stock-row .stock-progress{grid-column:auto;grid-row:auto;min-width:0}
.overview-page .stock-list article.low-stock-row>button{grid-column:auto;grid-row:auto;min-height:32px;padding:4px 7px;font-size:var(--type-caption)}
.overview-page .low-stock-row strong{font-size:12px;font-weight:600;line-height:1.5}
.overview-page .low-stock-row>div>span,.overview-page .stock-progress small{font-size:var(--type-caption);line-height:1.5}
.overview-page .empty-state.compact{min-height:90px;padding:14px 8px;gap:6px}
.overview-page .overview-recent{margin-top:0;padding:0;border:0;border-radius:0;background:transparent;overflow:visible}
.overview-recent>.section-heading{padding:0 0 6px}
.overview-recent :deep(.inventory-table tbody){display:grid;gap:8px}
.overview-recent :deep(.inventory-table tr){border:1px solid var(--line);border-radius:10px;background:var(--surface);padding:10px;gap:5px 7px}
.overview-recent :deep(.inventory-table tbody tr:last-child){border-bottom:1px solid var(--line)}
.overview-recent :deep(.row-actions button){min-height:32px;min-width:32px}
}
</style>
