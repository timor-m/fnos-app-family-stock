<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark"><img :src="appIcon" alt="家藏 Logo" /></div>
        <div>
          <strong>家藏</strong>
          <span>重要物品与囤货雷达</span>
        </div>
      </div>

      <label class="family-field">
        <span>当前家庭</span>
        <FormSelect
          v-model="familyModel"
          :options="familyOptions"
          aria-label="选择家庭"
        />
      </label>

      <nav class="main-nav" aria-label="主要导航">
        <button :class="{ active: activeView === 'overview' }" type="button" @click="emit('navigate', 'overview')">
          <LayoutDashboard :size="19" />
          <span>概览</span>
        </button>
        <button :class="{ active: activeView === 'inventory' || activeView === 'history' }" type="button" @click="emit('navigate', 'inventory')">
          <Boxes :size="19" />
          <span>库存</span>
          <small>{{ (dashboard?.summary.activeBatchCount ?? dashboard?.inventoryCount ?? 0)+activeSubscriptions.length }}</small>
        </button>
        <button :class="{ active: activeView === 'expiry' }" type="button" @click="emit('navigate', 'expiry')">
          <Clock3 :size="19" />
          <span>临期</span>
          <small v-if="expiryCount">{{expiryCount}}</small>
        </button>
        <button :class="{active:activeView==='wardrobe'}" type="button" @click="emit('navigate','wardrobe')"><Shirt :size="19"/><span>衣橱</span></button>
        <button :class="{active:activeView==='documents'}" type="button" @click="emit('navigate','documents')"><IdCard :size="19"/><span>家庭证照</span></button>
        <button :class="{ active: activeView === 'subscriptions' }" type="button" @click="emit('navigate', 'subscriptions')"><CreditCard :size="19"/><span>订阅与会员</span></button>
        <button :class="{ active: activeView === 'expenses' }" type="button" @click="emit('navigate', 'expenses')"><ChartPie :size="19"/><span>费用统计</span></button>
        <button :class="{ active: activeView === 'locations' }" type="button" @click="emit('navigate', 'locations')">
          <UserRound :size="19" />
          <span>我的</span>
        </button>
      </nav>

      <div class="sidebar-status">
        <Database :size="17" />
        <div>
          <strong>本地数据</strong>
          <span>{{ serverOnline ? "SQLite 正常" : "连接异常" }}</span>
        </div>
        <span class="status-dot" :class="{ offline: !serverOnline }" :aria-label="serverOnline ? '正常' : '异常'"></span>
      </div>
    </aside>

    <main class="workspace">
      <header class="topbar" :class="{'search-disabled':activeView==='locations'}">
        <div class="mobile-brand" :class="{'module-brand':activeView==='documents'}">
          <slot name="mobile-brand"><img :src="appIcon" alt="" /><strong>家藏</strong></slot>
        </div>
        <FormSelect
          v-if="showMobileFamilySwitcher"
          v-model="familyModel"
          class="mobile-family"
          panel-class="comfortable-selection-sheet"
          :options="familyOptions"
          aria-label="选择当前家庭"
          placeholder="选择家庭"
        />
        <GlobalSearch v-model:recent="recent" @create="emit('open-intake',{name:$event})" :compact="mobileHeader" v-if="activeView!=='locations'" :key="activeView" :family-id="selectedFamilyId" :family-name="currentFamily?.name" @select="emit('select-search-result',$event)"/>

        <div class="topbar-actions">
          <div v-if="activeView !== 'inventory' && activeView !== 'wardrobe' && activeView !== 'documents'" class="location-select tree-location-filter">
            <LocationTreePicker
              v-model="locationModel"
              :disabled="!currentFamily||locationFilterDisabled"
              :locations="currentFamily?.locations || []"
              empty-label="全部位置"
              aria-label="筛选位置"
            />
          </div>
          <slot name="mobile-tools" />
          <button v-if="!$slots['mobile-tools'] || activeView !== 'messages'" class="notification-button" type="button" aria-label="查看消息通知" title="查看消息通知" @click="emit('open-messages')">
            <Bell :size="16" />
            <span v-if="hasNotifications" class="notification-dot"></span>
          </button>
          <button v-if="activeView!=='wardrobe' && activeView!=='documents'" class="secondary-photo-button" type="button" :disabled="!currentFamily" @click="emit('open-intake')">
            <PackagePlus :size="18" />
            <span>文字录入</span>
          </button>
          <button v-if="activeView!=='wardrobe' && activeView!=='documents'" class="primary-button" type="button" :disabled="!currentFamily" @click="emit('open-add')">
            <Plus :size="18" />
            <span>新增物品</span>
          </button>
        </div>
      </header>

      <slot />
    </main>

    <nav class="mobile-nav" aria-label="移动端导航" :style="{gridTemplateColumns:`repeat(${mobileItems.length+1},minmax(0,1fr))`,'--add-position':`${(addIndex+.5)/(mobileItems.length+1)*100}%`}">
      <span class="mobile-nav-rules" aria-hidden="true"></span>
      <div class="mobile-nav-shoulder" aria-hidden="true"></div>
      <svg class="mobile-nav-edge" viewBox="-42 -18 84 22" aria-hidden="true">
        <path d="M-35.1 0 A16 16 0 0 0 -24.088 -4.392 A35 35 0 0 1 24.088 -4.392 A16 16 0 0 0 35.1 0" />
      </svg>
      <template v-for="(item,index) in mobileItems" :key="item.id">
        <div v-if="index===addIndex" class="mobile-add-slot"><button class="mobile-add" type="button" :disabled="activeView==='wardrobe'?wardrobeCanEdit===false:!currentFamily" aria-label="新增" @click="emit('open-add')"><Plus :size="28"/></button></div>
        <button :class="{active:activeView===item.id||(item.id==='inventory'&&activeView==='history')}" :aria-current="activeView===item.id?'page':undefined" type="button" @click="emit('navigate',item.id)">
          <span class="mobile-nav-icon"><component :is="navIcons[item.id]" :size="20"/></span><span>{{item.id==='subscriptions'?'订阅':item.id==='messages'?'消息':item.label}}</span>
        </button>
      </template>
      <div v-if="navTipVisible" class="nav-customize-tip" role="status" :style="{ left: tipPosition.left, '--arrow-left': tipPosition.arrowLeft }">
        <p>「衣橱」入口可换成你常用的功能，底部导航可在「导航设置」中自定义。</p>
        <div>
          <button type="button" @click="openNavSettings">去设置</button>
          <button type="button" @click="dismissNavTip">知道了</button>
        </div>
      </div>
    </nav>
  </div>
</template>

<script setup lang="ts">
import {navigationItems,defaultNavigation,type NavigationId} from "../utils/mobile-navigation";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  IdCard,
  Shirt,
  Bell,
  Boxes,
  Clock3,
  CreditCard,
  ChartPie,
  Database,
  LayoutDashboard,
  MapPin,
  PackagePlus,
  Plus,
  UserRound
} from "@lucide/vue";
import {subscriptionDays} from "../utils/subscriptions";
import GlobalSearch from "../components/GlobalSearch.vue";
import FormSelect from "../components/form/FormSelect.vue";
import LocationTreePicker from "../components/form/LocationTreePicker.vue";
import appIcon from "../assets/app-icon.png";
import type { Dashboard, Family, GlobalSearchSelection } from "../types/api";

type ViewKey = "overview" | "inventory" | "history" | "expiry" | "expenses" | "intakes" | "locations" | "subscriptions" | "wardrobe" | "documents" | "messages";

const props = defineProps<{
  mobileNavigation?:NavigationId[];
  wardrobeCanEdit?:boolean;
  activeView: ViewKey;
  mobileHeader?: boolean;
  families: Family[];
  selectedFamilyId: string;
  currentFamily: Family | null;
  selectedLocationId: string;
  dashboard: Dashboard | null;
  guideOpen?:boolean;
  userId?:string;
  serverOnline: boolean;
  showMobileFamilySwitcher: boolean;
  locationFilterDisabled?:boolean;
  hasNotifications?:boolean;
}>();

const emit = defineEmits<{
  (event: "navigate", view: ViewKey): void;
  (event: "open-intake", preset?:{name:string}): void;
  (event: "open-messages"): void;
  (event: "open-add"): void;
  (event: "open-photo-intake"): void;
  (event: "open-nav-settings"): void;
  (event: "update:selectedFamilyId", value: string): void;
  (event: "update:selectedLocationId", value: string): void;
  (event: "select-search-result", item: GlobalSearchSelection): void;
}>();

const navIcons={overview:LayoutDashboard,inventory:Boxes,expiry:Clock3,wardrobe:Shirt,documents:IdCard,subscriptions:CreditCard,expenses:ChartPie,messages:Bell,locations:UserRound};
const mobileItems=computed(()=>(props.mobileNavigation||defaultNavigation).map(id=>navigationItems.find(item=>item.id===id)!));
const addIndex=computed(()=>Math.floor(mobileItems.value.length/2));

/* 首次配置完成后，引导用户自定义底部导航的「衣橱」入口（每账号每设备一次） */
const navTipVisible = ref(false);
let navTipTimer: ReturnType<typeof setTimeout> | null = null;
const navTipKey = computed(() => `family-stock:nav-tip:v1:${props.userId || ""}`);
const tipLeft = computed(() => {
  const items = props.mobileNavigation || defaultNavigation;
  const idx = items.indexOf("wardrobe");
  if (idx < 0) return 50;
  const visual = idx + (idx >= addIndex.value ? 1 : 0);
  return (visual + 0.5) / (items.length + 1) * 100;
});
const tipPosition = computed(() => {
  const vw = window.innerWidth || 375;
  const width = Math.min(260, vw - 32);
  const half = width / 2 + 16;
  const ideal = (tipLeft.value / 100) * vw;
  const left = Math.max(half, Math.min(ideal, vw - half));
  return {
    left: `${left}px`,
    arrowLeft: `${Math.max(18, Math.min(ideal - left + width / 2, width - 18))}px`
  };
});
function navTipDismissed() {
  try { return localStorage.getItem(navTipKey.value) === "1"; } catch { return true; }
}
function stopNavTipTimer() {
  if (navTipTimer) { clearTimeout(navTipTimer); navTipTimer = null; }
}
function maybeShowNavTip() {
  if (!props.userId || navTipDismissed()) return;
  if (!(props.mobileNavigation || defaultNavigation).includes("wardrobe")) return;
  if (navTipTimer || navTipVisible.value) return;
  navTipTimer = setTimeout(() => { navTipVisible.value = true; navTipTimer = null; }, 1200);
}
function dismissNavTip() {
  try { localStorage.setItem(navTipKey.value, "1"); } catch { /* 忽略 */ }
  navTipVisible.value = false;
  stopNavTipTimer();
}
function openNavSettings() {
  dismissNavTip();
  emit("open-nav-settings");
}
onMounted(() => { if (!props.guideOpen) maybeShowNavTip(); });
watch(() => props.guideOpen, (open) => {
  if (open) { navTipVisible.value = false; stopNavTipTimer(); }
  else maybeShowNavTip();
});
/* 会话异步加载完成、拿到真实 uid 后再检查，避免用占位 uid 读写标记 */
watch(() => props.userId, (uid, previous) => {
  if (uid && uid !== previous && !props.guideOpen) maybeShowNavTip();
});
onBeforeUnmount(stopNavTipTimer);
const activeSubscriptions=computed(()=>(props.dashboard?.subscriptions||[]).filter(item=>item.status==='active'));
const expiryCount=computed(()=>(props.dashboard?.expiring?.length??((props.dashboard?.summary.expiringCount||0)+(props.dashboard?.summary.expiredCount||0)))+activeSubscriptions.value.filter(item=>{const days=subscriptionDays(item.nextPaymentDate);return days!==null&&days<=30;}).length);
const familyOptions = computed(() => props.families.map(family => ({ value: family.id, label: family.name })));
// Session only. Re-query names on selection instead of caching permission-sensitive rows.
const recent = ref<{queries:string[];names:string[]}>({queries:[],names:[]});
function clearRecent(){recent.value={queries:[],names:[]};}
watch(()=>props.selectedFamilyId,clearRecent);
window.addEventListener('family-stock-session-changing',clearRecent);
onBeforeUnmount(()=>window.removeEventListener('family-stock-session-changing',clearRecent));

const familyModel = computed({
  get: () => props.selectedFamilyId,
  set: (value: string) => emit("update:selectedFamilyId", value)
});

const locationModel = computed({
  get: () => props.selectedLocationId,
  set: (value: string) => emit("update:selectedLocationId", value)
});

</script>

<style scoped>

@media(min-width:761px){
 .topbar>.module-brand{display:flex;align-items:center;gap:8px;flex-shrink:0}
 .module-brand :deep(img){width:28px;height:28px;object-fit:contain}
 .module-brand :deep(h1){margin:0;font-size:16px;font-weight:600;white-space:nowrap}
}

.tree-location-filter{padding:0;border:0;background:transparent;height:auto;max-width:210px}.tree-location-filter>.location-tree-picker{min-width:0;width:100%}
.nav-customize-tip { position: absolute; bottom: calc(100% + 12px); transform: translateX(-50%); width: min(260px, calc(100vw - 32px)); padding: 12px 14px; border-radius: 12px; background: #285c44; color: #fff; box-shadow: 0 8px 24px rgba(0,0,0,.18); z-index: 6; }
.nav-customize-tip::after { content: ""; position: absolute; top: 100%; left: var(--arrow-left, 50%); transform: translateX(-50%); border: 6px solid transparent; border-top-color: #285c44; }
.nav-customize-tip p { margin: 0 0 10px; font-size: 12px; line-height: 1.6; }
.nav-customize-tip > div { display: flex; gap: 8px; justify-content: flex-end; }
.nav-customize-tip button { padding: 6px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; border: 1px solid rgba(255,255,255,.4); background: transparent; color: #fff; cursor: pointer; }
.nav-customize-tip button:first-child { background: #fff; color: #285c44; border-color: transparent; }
</style>
