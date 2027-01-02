<script setup lang="ts">
import ListTools from '../components/ListTools.vue';
import {allowedSorts} from '../composables/useSortPreference';
import { subscriptionConfirmation } from '../utils/subscriptions';
import RecycleBinPage from '../components/RecycleBinPage.vue';
import {useRecycleBin} from '../composables/useRecycleBin';
import type {TrashReceipt} from '../../../shared/trash';
import InventoryDetailModal from "../components/InventoryDetailModal.vue";
import DeviceDetailModal from "../components/DeviceDetailModal.vue";
import {emptyAssetInput} from "../../../shared/assets";
import appIcon from "../assets/app-icon.png";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { onBeforeRouteUpdate, onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import {
  ChevronLeft,
  Boxes,
  CheckCircle2,
  CircleX,
  Database,
  LoaderCircle,
  Info,
  Plus,
  RotateCcw,
  ShieldCheck,
  Settings,
  Trash2,
  TriangleAlert,
  X
} from "@lucide/vue";
import type {AssetEntry,GlobalSearchSelection} from '../types/api';
import {readListPage} from '../utils/list-loading';
import DocumentsPage from "../components/DocumentsPage.vue";
import WardrobePage from "../components/WardrobePage.vue";
import PageSkeleton from "../components/PageSkeleton.vue";
import ExpiryPage from "../components/ExpiryPage.vue";
import HistoryPage from "../components/HistoryPage.vue";
import InventoryEditModal from "../components/InventoryEditModal.vue";
import {emptyMedicineProfile} from "../../../shared/medicine";
import MedicineLifecycleModal from "../components/MedicineLifecycleModal.vue";
import InventoryOperationModal from "../components/InventoryOperationModal.vue";
import ReplenishmentModal from "../components/ReplenishmentModal.vue";
import type {StockSource} from "../../../shared/replenishment";
import InventoryPage from "../components/InventoryPage.vue";
import IntakeTasksView from "../components/IntakeTasksView.vue";
import ManagementModal from "../components/ManagementModal.vue";
import ManualIntakeModal from "../components/ManualIntakeModal.vue";
import MemberDialog from "../components/MemberDialog.vue";
import LocalAccountPanel from '../components/LocalAccountPanel.vue';
import {useMessagePreferences} from "../composables/useMessagePreferences";
import MessagesPage from "../components/MessagesPage.vue";
import AddItemModal from "../components/AddItemModal.vue";
import SetupGuideModal from "../components/SetupGuideModal.vue";
import SubscriptionsPage from "../components/SubscriptionsPage.vue";
import ExpensesPage from "../components/ExpensesPage.vue";
import HomeSettings from "../components/HomeSettings.vue";
import type {HomeAction,HomePreferences} from "../../../shared/home";
import OverviewPage from "../components/OverviewPage.vue";
import WardrobeOverviewCard from "../components/WardrobeOverviewCard.vue";
import DocumentsOverviewCard from "../components/DocumentsOverviewCard.vue";
import ReceiptIntake from "../components/ReceiptIntake.vue";
import PhotoIntakeModal from "../components/PhotoIntakeModal.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import BackupSettingsPanel from "../components/BackupSettingsPanel.vue";
import ProfilePage from "../components/ProfilePage.vue";
import {navigationItems,readNavigation,saveNavigation,normalizeNavigation,type NavigationId} from "../utils/mobile-navigation";
import AppShell from "../layouts/AppShell.vue";
import { formatLongDate } from "../utils/format";
import { useConfirm } from "../composables/useConfirm";
import { useAppContext } from "../composables/useAppContext";
import { usePullRefresh } from "../composables/usePullRefresh";
import {filterPreferenceKey,readFilterPreference,writeFilterPreference} from "../utils/filter-preferences";
import {useSortPreference} from "../composables/useSortPreference";
import { useToast } from "../composables/useToast";
import { useFeedbackNotifications } from '../composables/useFeedbackNotifications';
import { request,apiUrl } from "../utils/api";
import type { AssetPage, PageResult, IntakeDraft, AssetType, Subscription, Family, FamilyMember, InventoryHistoryItem, InventoryGroup, InventoryItem, Location, LowStockItem, StoragePlace } from "../types/api";

const messageSettingsOpen=ref(false);

type ViewKey = "overview" | "inventory" | "history" | "expiry" | "expenses" | "intakes" | "locations" | "subscriptions" | "wardrobe" | "documents" | "messages";
type ProfileSection = "barcode" | "navigation" | "family" | "locations" | "ai" | "push" | "runtime" | "about" | "feedback" | "agent" | "agentLogs" | "backup" | "account" | "trash";
type ManageMode =
  | "create-family"
  | "rename-family"
  | "create-location"
  | "rename-location"
  | "create-storage-place"
  | "rename-storage-place";
type OperationType = "consume" | "discard" | "transfer" | "adjust";

const app = useAppContext();
const {
  loading,
  refreshing,
  serverOnline,
  error,
  families,
  familyMembers,
  categories,
  dashboard,
  historyPage,historyTotal,intakePage,intakeTotal,intakeStatusFilter,intakePending,intakeCounts,intakeError,
  inventoryHistory,
  historyPending,
  historyLoaded,
  historyError,
  intakeDrafts,
  ocrStatus,
  aiStatus,
  systemStatus,
  session,
  selectedFamilyId,
  selectedLocationId,
  selectedStoragePlaceId,
  inventoryStock,
  inventoryProduct,
  inventoryUnit,
  currentFamily,
  currentLocationName,
  canManageFamily,
  profileName,
  profileUid,
  profileRoleLabel
} = app;

const submitting = ref(false);
const quickActionBusyId = ref("");
const setupGuideOpen = ref(false);
const setupGuideChecked = ref(false);

/* 首次使用引导：管理员仅在未安装 OCR 时自动弹出（AI、家庭步骤随缺失展示）；普通用户仅在未加入家庭时提示联系管理员 */
async function checkSetupGuide() {
  if (setupGuideChecked.value) return;
  setupGuideChecked.value = true;
  try {
    const status = await request<{ ocrInstalled: boolean; aiConfigured: boolean; hasFamily: boolean; guideDismissed: boolean; autoShown: number }>("setup/status");
    if (status.guideDismissed || status.autoShown >= 2) return;
    const shouldShow = session.value?.isAdmin
      ? !status.ocrInstalled
      : !status.hasFamily;
    if (shouldShow) {
      setupGuideOpen.value = true;
      void request("setup/guide-shown", { method: "PUT" }).catch(() => { /* 计数失败不影响展示 */ });
    }
  } catch { /* 状态读取失败不打断使用 */ }
}
async function handleGuideFamilyCreated() {
  await loadApp();
}
const emptyAssetPage=():AssetPage=>({items:[],total:0,page:1,pageSize:20,physicalCount:0,subscriptionCount:0});
const assetData=ref<AssetPage>(emptyAssetPage()),assetPageNumber=ref(1),assetPending=ref(false),assetError=ref('');
let assetSequence=0,assetController:AbortController|null=null;
const pendingIntakes=ref<PageResult<IntakeDraft>>({items:[],total:0,page:1,pageSize:20}),pendingIntakesLoading=ref(false),pendingIntakesError=ref('');
let pendingIntakeSequence=0;
const runtimePending = ref(false);
const runtimeError = ref("");
const modalError = ref("");
const activeView = ref<ViewKey>("overview");
const addOpen=ref(false);
const documentsPage=ref<InstanceType<typeof DocumentsPage>|null>(null);
const wardrobePage=ref<InstanceType<typeof WardrobePage>|null>(null);
const wardrobeOverview=ref<InstanceType<typeof WardrobeOverviewCard>|null>(null);
const documentsOverview=ref<InstanceType<typeof DocumentsOverviewCard>|null>(null);
const subscriptionPage=ref<InstanceType<typeof SubscriptionsPage>|null>(null);
const expandedProfileSection = ref<ProfileSection | null>(null);
const expandedFamilyTreeId = ref("");
const intakeOpen = ref(false);
const photoIntakeOpen = ref(false);
const photoIntakeId = ref("");
const messagesReturnPath=ref('/overview');
const { unreadFeedback, loadFeedbackNotifications } = useFeedbackNotifications();
function openFeedback(number: string) {
  void router.push({ path: '/me/feedback', query: { feedback: number } });
}
const memberOpen = ref(false);
const memberTargetFamily = ref<Family | null>(null);
const manageOpen = ref(false);
const manageMode = ref<ManageMode>("create-location");
const manageTargetId = ref("");
const manageFamilyId=ref("");
const manageParentLocationName = ref("");
const manageName = ref("");
const manageKind = ref("home");
const includeLocationChildren=ref(true);
const manageParentId=ref('');
const manageParentLocations=computed(()=>families.value.find(f=>f.id===manageFamilyId.value)?.locations||[]);
const managePhotoFile=shallowRef<File|null>(null),manageRemovePhoto=ref(false),managePhotoUrl=ref(''),managePhotoVersion=ref(0);
const stockReceipt=ref<{batchId:string;productId:string;categoryId:string;name:string;familyId:string}|null>(null);
const assetType=ref<AssetType>('all');
const homeOpen=ref(false);
const groupDialog=ref<string|null>(null);
watch([profileUid,selectedFamilyId,activeView],()=>{homeOpen.value=false;groupDialog.value=null});
function applyHome(value:HomePreferences){
  if(!homeOpen.value||!dashboard.value)return;
  dashboard.value.homePreferences=value;
  homeOpen.value=false;
  showToast('首页已更新');
}
function runShortcut(key:HomeAction){
  switch(key){
    case 'manual':case 'photo':case 'scan':case 'receipt':return selectAddType(key);
    case 'messages':return openMessages();
    default:return setView(key);
  }
}
const mobileNavigation=ref<NavigationId[]>(readNavigation(profileUid.value));
watch(profileUid,uid=>{mobileNavigation.value=readNavigation(uid);});
function updateMobileNavigation(value:NavigationId[]){
 mobileNavigation.value=normalizeNavigation(value);
 if(!saveNavigation(profileUid.value,mobileNavigation.value))showToast('导航已调整，但浏览器无法保存，下次打开将恢复默认。');
}
const expirySort=useSortPreference('expiry',profileUid);
const inventorySort=useSortPreference('inventory',profileUid);
const subscriptionBusyId=ref('');
const deviceStatus=ref('');
watch(assetType, type => {
  if (type === 'subscription') {
    deviceStatus.value = '';
    inventoryStock.value = '';
  }
});
const inventoryView=ref<'summary'|'batches'>('summary');
const selectedInventoryName=ref('');
const stockDetailOpen=ref(false),stockDetailItem=ref<InventoryItem|null>(null);
const deviceOpen=ref(false),deviceBatchId=ref('');
function openDevice(batchId:string){deviceBatchId.value=batchId;deviceOpen.value=true;}
async function editDeviceInfo(batchId:string){
 try{const item=await request<InventoryItem>(`inventory/batches/${batchId}`);deviceOpen.value=false;openEditInventory(item);}
 catch(error){showToast(error instanceof Error?error.message:'物品加载失败','error');}
}
const medicineOpen = ref(false);
const medicineBatchId = ref("");
const medicineName = ref("");
function openMedicine(batchId:string,name:string) { medicineBatchId.value=batchId; medicineName.value=name; medicineOpen.value=true; }
function editMedicineBatch() {
  const item = dashboard.value?.inventory.find(row=>row.batchId===medicineBatchId.value) || dashboard.value?.expiring.find(row=>row.batchId===medicineBatchId.value);
  if (item) { medicineOpen.value=false; openEditInventory(item); }
}
const operationOpen = ref(false);
const operationItem = ref<InventoryItem | null>(null);
const operationType = ref<OperationType>("consume");
const editOpen = ref(false);
const editItem = ref<InventoryItem | null>(null);
function initialOperation(type: OperationType) {
  const targets = availableTransferLocations.value;
  const quantity = operationItem.value?.quantity ?? 0;
  return {
    quantity: Math.min(1, quantity),
    targetQuantity: quantity,
    toLocationId: type === "transfer" && targets.length === 1 ? targets[0].id : "",
    toStoragePlaceId: "",
    reason: ""
  };
}
type OperationDraft = ReturnType<typeof initialOperation>;
const operationDrafts = ref<Partial<Record<OperationType, OperationDraft>>>({});
const operationForm = computed(() => operationDrafts.value[operationType.value]);
function hasOperationChanges(except?: OperationType) {
  return operationOpen.value && (Object.keys(operationDrafts.value) as OperationType[]).some(type =>
    type !== except && JSON.stringify(operationDrafts.value[type]) !== JSON.stringify(initialOperation(type))
  );
}
const editForm = ref({
  trackingMode:'stock' as 'stock'|'record',
  name: "",
  brand: "",
  categoryId: "",
  locationId: "",
  storagePlaceId: "",
  specification: "",
  ingredients: "",
  unit: "件",
  purchasedAt: "",
  productionDate: "",
  shelfLifeValue: "",
  shelfLifeUnit: "month",
  expirationDate: "",
  unitPrice: "",
  channel: "",
  lowStockThreshold: ""
});
const memberForm = ref({
  familyId: "",
  userId: "",
  displayName: "",
  role: "member"
});
let intakePollTimer: number | null = null;
let intakeSnapshot = "";
let originalThreshold = "";
let editSnapshot = "";
let applyingIntakeDefaults = false;

const { toast, showToast, clearToast, triggerToastAction, pauseToast, resumeToast } = useToast();
const { confirmState, askConfirm, resolveConfirm } = useConfirm();
const {
  pullRefreshing,
  pullDistance,
  pullRefreshVisible,
  pullRefreshReady,
  pullRefreshLabel,
  onPullTouchStart,
  onPullTouchMove,
  onPullTouchEnd,
  onPullTouchCancel
} = usePullRefresh({
  canStart: () => !loading.value && !submitting.value,
  refresh: () => refreshCurrentView({ fromPull: true })
});

const route = useRoute();
const router = useRouter();
const viewPathMap: Record<ViewKey, string> = {
  messages:"/messages",
  wardrobe:"/wardrobe",
  documents:"/documents",
  subscriptions: "/subscriptions",
  expenses: "/expenses",
  overview: "/overview",
  inventory: "/inventory",
  history: "/history",
  expiry: "/expiry",
  intakes: "/intakes",
  locations: "/me"
};
const profileSectionPathMap: Record<ProfileSection, string> = {
  navigation:"/me/navigation",
  trash:"/me/trash",
  account: "/me/account", backup: "/me/backup",
  agent: "/me/agent",
  agentLogs: "/me/agent/logs",
  family: "/me/families",
  locations: "/me/locations",
  barcode: "/me/barcode",
  ai: "/me/ai",
  push: "/me/push",
  runtime: "/me/runtime",
  about: "/me/about",
  feedback: "/me/feedback"
};

function routeView() {
  const view = route.meta.view;
  return view === "documents" || view === "messages" || view === "wardrobe" || view === "subscriptions" || view === "overview" || view === "inventory" || view === "history" || view === "expiry" || view === "expenses" || view === "intakes" || view === "locations"
    ? view
    : "overview";
}

function routeProfileSection() {
  const section = route.meta.profileSection;
  return section === "barcode" || section === "navigation" || section === "family" || section === "locations" || section === "ai" || section === "push" || section === "runtime" || section === "about" || section === "feedback" || section === "agent" || section === "agentLogs" || section === "backup" || section === "account" || section === "trash"
    ? section
    : null;
}

function ensureProfileRouteReady() {
  const section = routeProfileSection();
  if (section === "account" && session.value && session.value.authMode !== "local") {
    void router.replace("/me");
    showToast("账号安全由登录平台管理", "info");
    return;
  }
  if (section === "family" && !expandedFamilyTreeId.value) {
    const firstFamilyId = selectedFamilyId.value || families.value[0]?.id || "";
    if (firstFamilyId) {
      void toggleFamilyTree(firstFamilyId);
    }
  }
}

activeView.value = routeView();
expandedProfileSection.value = routeProfileSection();

function openMessages(){if(activeView.value!=='messages')messagesReturnPath.value=route.fullPath;setView('messages');}
function returnFromMessages(){void router.push(messagesReturnPath.value);}

const today = new Date().toISOString().slice(0, 10);
const intakeForm = ref({
  trackingMode:'stock' as 'stock'|'record',
  targetBatchId: "", separateBatch: false, stockQuantity: null as number | null, stockUnit: "",
  asset:emptyAssetInput(),
  productId: "",
  medicine:emptyMedicineProfile(),
  medicineBatchNumber:"",
  name: "",
  brand: "",
  categoryId: "",
  locationId: "",
  storagePlaceId: "",
  quantity: 1,
  unit: "件",
  specification: "",
  purchasedAt: today,
  productionDate: "",
  shelfLifeValue: "",
  shelfLifeUnit: "month",
  expirationDate: "",
  unitPrice: "",
  channel: "",
  lowStockThreshold: ""
});

const selectedCategory = computed(
  () => categories.value.find((category) => category.id === intakeForm.value.categoryId) || null
);
const selectedEditCategory = computed(
  () => categories.value.find((category) => category.id === editForm.value.categoryId) || null
);
const currentLocationStoragePlaces = computed(() => {
  if (!selectedLocationId.value) return [];
  return currentFamily.value?.locations.find((location) => location.id === selectedLocationId.value)?.storagePlaces || [];
});
const editItemStoragePlaces = computed(() => {
  if (!editItem.value) return [];
  return currentFamily.value?.locations.find((location) => location.id === editItem.value?.locationId)?.storagePlaces || [];
});

const availableTransferLocations = computed(
  () => currentFamily.value?.locations.filter((location) => location.id !== operationItem.value?.locationId) || []
);

const intakeDirty = computed(() => intakeOpen.value && JSON.stringify(intakeForm.value) !== intakeSnapshot);

const mobileQuery = window.matchMedia?.("(max-width: 760px)");
const mobileHeader = ref(mobileQuery?.matches ?? false);
function updateMobileHeader() {
  mobileHeader.value = mobileQuery?.matches ?? false;
}
onMounted(() => mobileQuery?.addEventListener?.("change", updateMobileHeader));
onBeforeUnmount(() => mobileQuery?.removeEventListener?.("change", updateMobileHeader));

const backLabel = computed(() => {
  if (activeView.value === "messages") return "返回上一页";
  if (activeView.value !== "locations" || !expandedProfileSection.value) return "";
  return expandedProfileSection.value === "agentLogs" ? "返回 Agent 接入" : "返回我的";
});
function goBack() {
  if (activeView.value === "messages") return returnFromMessages();
  if (expandedProfileSection.value === "agentLogs") return router.push("/me/agent");
  setView("locations");
}

const viewTitle = computed(() => {
  if (mobileHeader.value && !(activeView.value === "locations" && expandedProfileSection.value)) {
    const item = navigationItems.find(item => item.id === activeView.value);
    if (item) return item.label;
  }
  if(activeView.value==='messages')return '消息通知';
  if(activeView.value==='documents')return '家庭证照';
  if(activeView.value==='wardrobe')return '我的衣橱';
  if(activeView.value==='subscriptions')return '订阅与会员';
  if(activeView.value==='expenses')return '费用统计';
  if (activeView.value === "locations" && expandedProfileSection.value) return {barcode:"商品数据源", trash:"回收站", navigation:"导航设置", account:"账号安全", backup:"备份与恢复", family: "家庭分组", locations: "房屋与存放位置", ai: "AI 设置", push: "推送提醒", runtime: "运行状态", about: "关于", feedback: "反馈与进度", agent: "Agent 接入", agentLogs: "调用记录" }[expandedProfileSection.value];
  if (activeView.value === "inventory") {
    return "全部库存";
  }
  if (activeView.value === "history") {
    return "历史物品";
  }
  if (activeView.value === "expiry") {
    return "临期管理";
  }
  if (activeView.value === "locations") {
    return "我的";
  }
  if (activeView.value === "intakes") {
    return "拍照录入任务";
  }
  return "概览";
});

const showPageHeading = computed(() => {
  if (activeView.value === "locations") {
    return mobileHeader.value ? expandedProfileSection.value === "feedback" : Boolean(expandedProfileSection.value);
  }
  return !mobileHeader.value || !["subscriptions", "messages", "wardrobe", "documents", "inventory"].includes(activeView.value);
});

const visibleLowGroups = computed(() =>
  inventoryStock.value === 'low' && assetType.value !== 'subscription' ? dashboard.value?.lowStockGroups ?? [] : []
);
const viewDescription = computed(() => {
  if(activeView.value==='messages')return '录入任务、库存提醒与反馈进展集中查看';
  if(activeView.value==='expenses')return '物品购买与订阅费用按类型、地点和时间汇总';
  if(activeView.value==='documents')return '按人归档、原件取用与指定家人共享';
  if(activeView.value==='wardrobe')return '衣物、品牌与搭配 · 私有或家庭共享';
  if (!currentFamily.value) {
    return session.value?.isAdmin ? "当前账号尚未创建或加入家庭分组" : "当前账号尚未加入任何家庭分组";
  }
  if (activeView.value === "inventory") {
    return `共 ${assetData.value.total + visibleLowGroups.value.length} 项`;
  }
  if (activeView.value === "history") {
    return `已离库批次 · ${currentLocationName.value}`;
  }
  if (activeView.value === "expiry") {
    return `${assetData.value.physicalCount} 个批次 · ${assetData.value.subscriptionCount} 项订阅 · 30 天内到期或已逾期`;
  }
  if (activeView.value === "locations") {
    return "个人信息、房屋地点与家庭管理入口";
  }
  if (activeView.value === "intakes") {
    return "图片上传后由后台依次完成 OCR 与字段整理";
  }
  return `${currentFamily.value?.name || "家庭"} · ${currentLocationName.value}`;
});

// Explicit dashboard links take precedence over preferences for this visit only.
type AssetDestination = { view: 'inventory' | 'expiry'; low: boolean; locationId: string };
let pendingDestination: AssetDestination | undefined;
let restoringAssetFilters=false,assetFilterContext='',filterRestoreSequence=0;
// Keep only positions in this workspace. Refresh rows using the current permissions.
type ListPosition = { filters: string; page: number; top: number };
const positions = new Map<ViewKey, ListPosition>();
const wardrobePosition = shallowRef<ListPosition>();
function listFilters(view: ViewKey) {
  if (view === 'history') return JSON.stringify([selectedFamilyId.value, selectedLocationId.value]);
  return JSON.stringify([assetPreferenceKey(), assetType.value, selectedLocationId.value, selectedStoragePlaceId.value, includeLocationChildren.value,
    inventoryView.value, deviceStatus.value, inventoryStock.value, view === 'expiry' ? expirySort.value : inventorySort.value]);
}
function rememberList(view: ViewKey) {
  if (view === 'wardrobe') {
    wardrobePosition.value = wardrobePage.value?.position?.();
    return;
  }
  if (!['inventory','expiry','history'].includes(view)) return;
  positions.delete(view);
  if (window.scrollY <= 0 || (view !== 'history' && (inventoryProduct.value || !assetData.value.items.length))) return;
  positions.set(view, { filters:listFilters(view), page:view === 'history' ? historyPage.value : assetPageNumber.value, top:window.scrollY });
}
function resumeList(view: ViewKey) {
  const saved = positions.get(view);
  positions.delete(view);
  return saved?.filters === listFilters(view) ? saved : undefined;
}
watch([profileUid,selectedFamilyId], () => {
  positions.clear();
  wardrobePosition.value = undefined;
});
function assetPreferenceKey(){
 if(!['inventory','expiry'].includes(activeView.value)||!session.value?.uid||!families.value.some(family=>family.id===selectedFamilyId.value))return '';
 return filterPreferenceKey(profileUid.value,activeView.value,selectedFamilyId.value);
}
function saveAssetFilters(){
 const key=assetPreferenceKey();if(!key||key!==assetFilterContext||restoringAssetFilters||loading.value)return;
 writeFilterPreference(key,{assetType:assetType.value,locationId:selectedLocationId.value,storagePlaceId:selectedStoragePlaceId.value,includeChildren:String(includeLocationChildren.value),view:inventoryView.value,deviceStatus:deviceStatus.value,stock:inventoryStock.value});
}
const denseAssets=ref(false);
const assetTools=computed(()=>({
  preferenceKey:assetPreferenceKey(),scope:selectedFamilyId.value,assets:assetData.value.items,
  locations:currentFamily.value?.locations,pending:assetPending.value,
  mode:assetType.value==='subscription'?'none' as const:activeView.value==='expiry'||inventoryView.value==='batches'?'transfer' as const:'summary' as const,
  filters:{assetType:assetType.value,locationId:selectedLocationId.value,storagePlaceId:selectedStoragePlaceId.value,includeChildren:String(includeLocationChildren.value),
    view:inventoryView.value,deviceStatus:deviceStatus.value,stock:inventoryStock.value,
    sort:activeView.value==='expiry'?expirySort.value:inventorySort.value}
}));
async function applyAssetPreset(preset:Record<string,string>){
  const key=assetPreferenceKey();
  if(!key)return;
  assetSequence++;assetController?.abort();assetPending.value=false;
  assetPageNumber.value=1;
  await restoreAssetFilters(preset);
  if(key!==assetPreferenceKey())return;
  window.scrollTo({top:0});
  await guarded(()=>loadDashboard(false));
}
async function restoreAssetFilters(preset?:Record<string,string>){
 const key=assetPreferenceKey();if(!key)return;
 const destination = pendingDestination?.view === activeView.value ? pendingDestination : undefined;
 pendingDestination = undefined;
 const sequence=++filterRestoreSequence, family=currentFamily.value;
 const saved = destination
   ? {assetType:'all', locationId:destination.locationId, storagePlaceId:'', includeChildren:'true', view:'summary', deviceStatus:'', stock:destination.low?'low':''}
   : preset ?? readFilterPreference(key);
 restoringAssetFilters=true;assetFilterContext='';
 if(preset){
   const sort=preset.sort;
   if(activeView.value==='inventory'&&allowedSorts.inventory.includes(sort))inventorySort.value=sort as typeof inventorySort.value;
   if(activeView.value==='expiry'&&allowedSorts.expiry.includes(sort))expirySort.value=sort as typeof expirySort.value;
 }
 assetType.value=activeView.value==='inventory'&&!preset?'all':['all','physical','subscription'].includes(String(saved.assetType))?saved.assetType as AssetType:'all';
 selectedLocationId.value=family?.locations.some(location=>location.id===saved.locationId)?String(saved.locationId):'';
 const oldPlaceId=family?.legacyStoragePlaceIds?.[String(saved.storagePlaceId)]||saved.storagePlaceId;
 if(selectedLocationId.value&&oldPlaceId&&family?.locations.some(l=>l.id===oldPlaceId))selectedLocationId.value=String(oldPlaceId);
 selectedStoragePlaceId.value='';
 includeLocationChildren.value=String(saved.includeChildren)!=='false';
 inventoryView.value=activeView.value==='inventory'&&saved.view==='batches'?'batches':'summary';
 deviceStatus.value=activeView.value==='inventory'&&['all','in_use','idle','transferred','retired'].includes(String(saved.deviceStatus))?String(saved.deviceStatus):'';
 inventoryStock.value=activeView.value==='inventory'&&assetType.value!=='subscription'&&saved.stock==='low'?'low':'';
 inventoryProduct.value='';inventoryUnit.value='';selectedInventoryName.value='';
 await nextTick();if(sequence!==filterRestoreSequence)return;
 assetFilterContext=key;restoringAssetFilters=false;
 if (!destination) saveAssetFilters();
}
const canResetCurrentFilters=computed(()=>activeView.value==='wardrobe'?Boolean(wardrobePage.value?.canResetFilters):['inventory','expiry'].includes(activeView.value)&&Boolean(assetType.value!=='all'||selectedLocationId.value||selectedStoragePlaceId.value||inventoryStock.value||inventoryProduct.value||deviceStatus.value||(activeView.value==='inventory'&&inventoryView.value!=='summary')));
async function resetCurrentFilters(){
 if(activeView.value==='wardrobe'){await wardrobePage.value?.resetFilters();return;}
 if(!canResetCurrentFilters.value||restoringAssetFilters)return;
 restoringAssetFilters=true;filterRestoreSequence++;assetSequence++;assetController?.abort();assetPending.value=false;assetPageNumber.value=1;
 includeLocationChildren.value=true;deviceStatus.value='';assetType.value='all';selectedLocationId.value='';selectedStoragePlaceId.value='';inventoryStock.value='';inventoryView.value='summary';inventoryProduct.value='';inventoryUnit.value='';selectedInventoryName.value='';
 await nextTick();restoringAssetFilters=false;assetFilterContext=assetPreferenceKey();saveAssetFilters();window.scrollTo({top:0});await guarded(()=>loadDashboard(false));
}
watch(includeLocationChildren,()=>{if(restoringAssetFilters)return;saveAssetFilters();assetPageNumber.value=1;void guarded(()=>loadAssetList(1));});
watch([assetType,inventoryView,deviceStatus,selectedLocationId,selectedStoragePlaceId,inventoryStock],saveAssetFilters,{flush:'post'});

async function loadAssetList(page=assetPageNumber.value,append=false, restoreTop?:number) {
  if(!['inventory','expiry'].includes(activeView.value)||!selectedFamilyId.value)return;
  const sequence=++assetSequence,familyId=selectedFamilyId.value,scope=activeView.value;
  assetController?.abort();assetController=new AbortController();assetPending.value=true;assetError.value='';
  const params=new URLSearchParams({includeChildren:String(includeLocationChildren.value),familyId,page:String(page),pageSize:'20',scope,view:inventoryView.value,assetType:assetType.value});
  if(scope==='inventory'&&deviceStatus.value)params.set('deviceStatus',deviceStatus.value);
  params.set('sort',scope==='expiry'?expirySort.value:inventorySort.value);
  if(selectedLocationId.value)params.set('locationId',selectedLocationId.value);
  if(selectedStoragePlaceId.value)params.set('storagePlaceId',selectedStoragePlaceId.value);
  if(scope==='inventory' && inventoryStock.value)params.set('stock',inventoryStock.value);
  if(inventoryProduct.value)params.set('productId',inventoryProduct.value);
  if(inventoryUnit.value)params.set('unit',inventoryUnit.value);
  try {
    const signal=assetController.signal;
    const result=await readListPage<AssetEntry,AssetPage>(n=>{const query=new URLSearchParams(params);query.set('page',String(n));return request<AssetPage>(`assets?${query}`,{signal});},page,assetData.value.items,entry=>entry.key,append);
    if(sequence!==assetSequence||familyId!==selectedFamilyId.value||scope!==activeView.value)return;
    assetData.value=result;assetPageNumber.value=result.page;
    if (restoreTop !== undefined) {
      await nextTick();
      if (sequence === assetSequence && activeView.value === scope) window.scrollTo({top:restoreTop});
    }
  } catch(err) {
    if(sequence!==assetSequence)return;
    assetError.value=err instanceof Error?err.message:'列表加载失败';throw err;
  } finally {if(sequence===assetSequence)assetPending.value=false;}
}
async function changeAssetPage(page:number){await guarded(async()=>{await loadAssetList(page,page===assetPageNumber.value+1);});}
async function loadDashboard(showRefreshing = true) {
  await app.loadDashboard({showRefreshing});
  await loadAssetList();
}
async function selectInventoryProduct(productId:string,unit:string){
  selectedInventoryName.value=productId?assetData.value.items.find(entry=>entry.kind==='physical'&&'productId' in entry.item&&entry.item.productId===productId&&entry.item.unit===unit)?.item.name||'':'';
  if(productId)assetType.value='physical';
  inventoryView.value=productId?'batches':'summary';
  inventoryProduct.value=productId;inventoryUnit.value=unit;assetPageNumber.value=1;
  await guarded(()=>loadAssetList(1));window.scrollTo({top:0});
}
async function loadInventoryHistory(page=historyPage.value,append=false) {
  await app.loadInventoryHistory({page,append});
}
async function changeHistoryPage(page:number){await guarded(async()=>{await loadInventoryHistory(page,page===historyPage.value+1);});}
async function loadPendingIntakes(page=pendingIntakes.value.page,append=false) {
  if(activeView.value!=='messages'||!selectedFamilyId.value)return;
  const sequence=++pendingIntakeSequence,familyId=selectedFamilyId.value;pendingIntakesLoading.value=true;pendingIntakesError.value='';
  try {
    const result=await readListPage<IntakeDraft,PageResult<IntakeDraft>>(n=>request<PageResult<IntakeDraft>>(`intakes?${new URLSearchParams({familyId,page:String(n),pageSize:'20',status:'pending'})}`),page,pendingIntakes.value.items,item=>item.id,append);
    if(sequence===pendingIntakeSequence&&familyId===selectedFamilyId.value)pendingIntakes.value=result;
  }catch(err){if(sequence===pendingIntakeSequence)pendingIntakesError.value=err instanceof Error?err.message:'待处理任务加载失败';}
  finally{if(sequence===pendingIntakeSequence)pendingIntakesLoading.value=false;}
}
async function loadIntakes() {await Promise.all([app.loadIntakes(),loadPendingIntakes()]);}
async function changeIntakePage(page:number){await guarded(async()=>{await app.loadIntakes({page,append:page===intakePage.value+1});});}
function changeIntakeStatus(status:string){intakeStatusFilter.value=status;intakePage.value=1;intakeDrafts.value=[];void guarded(loadIntakes);}
watch([activeView,selectedFamilyId],()=>{messageSettingsOpen.value=false;pendingIntakeSequence++;pendingIntakes.value={items:[],total:0,page:1,pageSize:20};pendingIntakesLoading.value=false;pendingIntakesError.value='';if(activeView.value==='messages')void loadPendingIntakes(1);},{immediate:true});
watch(activeView,async view=>{
  const explicit = pendingDestination?.view === view;
  assetSequence++;
  assetController?.abort();
  assetPending.value=false;
  assetPageNumber.value=1;
  await restoreAssetFilters();
  if (loading.value || view !== activeView.value || !['inventory','expiry'].includes(view)) return;
  const saved = resumeList(view);
  void guarded(()=>loadAssetList(explicit ? 1 : saved?.page ?? 1, false, explicit ? undefined : saved?.top));
});
watch([assetType,inventoryView,deviceStatus],()=>{if(restoringAssetFilters)return;assetPageNumber.value=1;if(!loading.value)void guarded(()=>loadAssetList(1));});
watch([expirySort,inventorySort],([expiry,inventory],[previousExpiry,previousInventory])=>{if(restoringAssetFilters)return;if(activeView.value==='expiry'?expiry===previousExpiry:activeView.value==='inventory'?inventory===previousInventory:true)return;assetPageNumber.value=1;window.scrollTo({top:0});if(!loading.value)void guarded(()=>loadAssetList(1));});

async function loadOcrStatus() {
  await app.loadOcrStatus();
}

async function loadAiStatus() {
  await app.loadAiStatus();
}

async function loadSystemStatus() {
  await app.loadSystemStatus();
}

async function loadRuntimeStatus() {
  if (runtimePending.value) return;
  runtimePending.value = true;
  runtimeError.value = "";
  try { await Promise.all([loadOcrStatus(), loadAiStatus(), loadSystemStatus()]); }
  catch (err) { runtimeError.value = err instanceof Error ? err.message : "运行状态更新失败"; }
  finally { runtimePending.value = false; }
}

async function loadSession() {
  await app.loadSession();
}

async function refreshProcessingState() {
  try {
    await app.refreshProcessingState();
    if(!pendingIntakesLoading.value)await loadPendingIntakes();
  } catch {
    // Inventory remains usable when OCR runtime diagnostics are temporarily unavailable.
  }
}

async function guarded(load: () => Promise<void>) {
  try {
    await load();
    serverOnline.value = true;
  } catch (err) {
    serverOnline.value = false;
    error.value = err instanceof Error ? err.message : "数据加载失败";
    showToast(error.value, "error");
  }
}

async function loadFamilies(preferredFamilyId?: string) {
  const remembered=readFilterPreference(filterPreferenceKey(profileUid.value,'family')).familyId;
  await app.loadFamilies(preferredFamilyId||(!selectedFamilyId.value&&typeof remembered==='string'?remembered:undefined));
}

const recycleBin=useRecycleBin();
watch(recycleBin.restoredRevision,async()=>{
 try{await loadDashboard(false);if(activeView.value==='wardrobe')await wardrobePage.value?.refresh();if(activeView.value==='overview')await Promise.all([wardrobeOverview.value?.refresh(),documentsOverview.value?.refresh()]);}
 catch(e){showToast(e instanceof Error?e.message:'恢复成功，请刷新列表','error');}
});
async function refreshAfterRestore(){
  inventoryHistory.value=[];familyMembers.value={};historyLoaded.value=false;
  await guarded(async()=>{await loadFamilies();await loadDashboard();if(activeView.value==='history')await loadInventoryHistory(1);await refreshProcessingState();});
}

async function refreshCurrentView(options: { fromPull?: boolean } = {}) {
  if (loading.value || refreshing.value || (pullRefreshing.value && !options.fromPull)) return;
  refreshing.value = true;
  error.value = "";
  try {
    if(activeView.value==='documents'){await documentsPage.value?.refresh();showToast('已刷新');return;}
    if(activeView.value==='wardrobe'){await wardrobePage.value?.refresh();showToast('已刷新');return;}
    const previousFamilyId = selectedFamilyId.value;
    const [categoryData] = await Promise.all([
      app.loadCategories(),
      loadSession(),
      loadFamilies(previousFamilyId)
    ]);
    if (!intakeForm.value.categoryId && categoryData[0]) {
      intakeForm.value.categoryId = categoryData[0].id;
    }

    if (selectedFamilyId.value) {
      if(options.fromPull){assetPageNumber.value=1;historyPage.value=1;intakePage.value=1;pendingIntakes.value.page=1;}
      await Promise.all([
        loadDashboard(false),
        activeView.value === "subscriptions" ? subscriptionPage.value?.refresh() : Promise.resolve(),
        activeView.value === "history" ? loadInventoryHistory() : Promise.resolve(),
        loadIntakes(),
        loadRuntimeStatus(),
        activeView.value === "locations" && expandedFamilyTreeId.value
          ? loadFamilyMembers(expandedFamilyTreeId.value)
          : Promise.resolve()
      ]);
    } else {
      dashboard.value = null;
      intakeDrafts.value = [];
    }

    if(activeView.value==='overview')await Promise.all([wardrobeOverview.value?.refresh(),documentsOverview.value?.refresh()]);
    if(activeView.value==='messages')await loadFeedbackNotifications();
    serverOnline.value = true;
    showToast("已刷新");
  } catch (err) {
    serverOnline.value = false;
    error.value = err instanceof Error ? err.message : "刷新失败，当前显示上次的内容";
    showToast(error.value, "error");
  } finally {
    refreshing.value = false;
  }
}

async function loadFamilyMembers(familyId: string) {
  await app.loadFamilyMembers(familyId);
}

async function toggleFamilyTree(familyId: string) {
  const nextFamilyId = expandedFamilyTreeId.value === familyId ? "" : familyId;
  expandedFamilyTreeId.value = nextFamilyId;
  if (nextFamilyId) {
    memberForm.value.familyId = nextFamilyId;
    modalError.value = "";
    await loadFamilyMembers(nextFamilyId);
  }
}

async function loadApp() {
  loading.value = !dashboard.value;
  error.value = "";

  try {
    await loadSession();
    const [, categoryData] = await Promise.all([loadFamilies(),app.loadCategories()]);
    await nextTick();
    await restoreAssetFilters();
    intakeForm.value.categoryId = categoryData[0]?.id || "";
    ensureProfileRouteReady();
    await loadDashboard();
    if (activeView.value === "history") void loadInventoryHistory();
    void guarded(loadIntakes);
    serverOnline.value = true;
    void guarded(loadRuntimeStatus);
    void checkSetupGuide();
  } catch (err) {
    serverOnline.value = false;
    error.value = err instanceof Error ? err.message : "加载失败";
  } finally {
    loading.value = false;
  }
}

function applyView(view: ViewKey, profileSection: ProfileSection | null = null) {
  if (view !== activeView.value) rememberList(activeView.value);
  activeView.value = view;
  if (view === "locations") {
    expandedProfileSection.value = profileSection;
    if (profileSection === "runtime") {
      void guarded(loadRuntimeStatus);
    }
  }
  if (view === "history") {
    const saved = resumeList(view);
    void guarded(async () => {
      await loadInventoryHistory(saved?.page);
      await nextTick();
      if (saved && activeView.value === view && saved.filters === listFilters(view)) window.scrollTo({top:saved.top});
    });
  }
}

function clearInventoryStock() {
  if (!inventoryStock.value) return;
  inventoryStock.value = "";
  void guarded(() => loadDashboard());
}

async function openAssetList(view: 'inventory' | 'expiry', low = false) {
  const destination = {view, low, locationId: low ? "" : selectedLocationId.value};
  pendingDestination = destination;
  try {
    await router.push(viewPathMap[view]);
    await nextTick();
  } finally {
    if (pendingDestination === destination) pendingDestination = undefined;
  }
}

function openOverviewLink(view: ViewKey) {
  if (view === 'inventory' || view === 'expiry') return openAssetList(view);
  setView(view);
}

function setView(view: ViewKey) {
  const target = viewPathMap[view];
  if (route.path !== target) {
    void router.push(target);
    return;
  }
  applyView(view);
}

function toggleProfileSection(section: ProfileSection) {
  const nextSection = expandedProfileSection.value === section ? null : section;
  const target = nextSection ? profileSectionPathMap[nextSection] : "/me";
  if (route.path !== target) {
    void router.push(target);
    return;
  }
  expandedProfileSection.value = nextSection;
  if (nextSection === "family" && !expandedFamilyTreeId.value) {
    const firstFamilyId = selectedFamilyId.value || families.value[0]?.id || "";
    if (firstFamilyId) {
      void toggleFamilyTree(firstFamilyId);
    }
  } else if (nextSection === "runtime") {
    void guarded(loadRuntimeStatus);
  }
}

const rememberIntake = ref(false);
const lastIntake = ref("");
const intakeSequence = ref(0);
function intakePreferenceKey() {
  return filterPreferenceKey(profileUid.value, 'manual-intake', selectedFamilyId.value);
}
function openIntake(preset?: Partial<typeof intakeForm.value>, previousName = "") {
  const saved = readFilterPreference(intakePreferenceKey());
  rememberIntake.value = saved.enabled === true;
  lastIntake.value = previousName;
  intakeSequence.value++;
  const defaults = rememberIntake.value && !preset?.productId ? saved : {};
  const locations = currentFamily.value?.locations ?? [];
  let location = [preset?.locationId, selectedLocationId.value, defaults.locationId]
    .map(id => locations.find(entry => entry.id === id)).find(Boolean)
    ?? locations.find(entry => entry.isDefault) ?? locations[0];
  const placeId = preset?.locationId ? preset.storagePlaceId
    : selectedLocationId.value ? selectedStoragePlaceId.value
    : location?.id === defaults.locationId ? defaults.storagePlaceId : "";
  const migratedPlace=currentFamily.value?.legacyStoragePlaceIds?.[String(placeId)]||placeId;
  const place=locations.find(entry=>entry.id===migratedPlace);
  if(place&&location){let parent:typeof location|undefined=place;while(parent&&parent.id!==location.id)parent=locations.find(l=>l.id===parent?.parentId);if(parent)location=place;}
  const categoryId = preset?.categoryId || (preset?.name ? undefined : defaults.categoryId);
  const defaultCategory = categories.value.find(category => category.id === categoryId)
    ?? categories.value.find(category => category.key === "other") ?? categories.value[0];
  applyingIntakeDefaults = true;
  originalThreshold = preset?.lowStockThreshold ?? "";
  intakeForm.value = {
    trackingMode:preset?.trackingMode || 'stock',
    targetBatchId: preset?.targetBatchId || "", separateBatch: false,
    stockQuantity: preset?.stockQuantity ?? null, stockUnit: preset?.unit || "",
    asset:preset?.asset || emptyAssetInput(),
    medicine:emptyMedicineProfile(),
    medicineBatchNumber:"",
    productId: preset?.productId || "",
    name: preset?.name || "",
    brand: preset?.brand || "",
    categoryId: defaultCategory?.id || "",
    locationId: location?.id || "",
    storagePlaceId: "",
    quantity: preset?.quantity || 1,
    unit: preset?.unit || defaultCategory?.fields.defaultUnit || "件",
    specification: preset?.specification || "",
    purchasedAt: preset?.productId && !preset.unitPrice ? "" : today,
    productionDate: "",
    shelfLifeValue: "",
    shelfLifeUnit: "month",
    expirationDate: "",
    unitPrice: preset?.unitPrice || "",
    channel: preset?.channel || "",
    lowStockThreshold: preset?.lowStockThreshold || ""
  };
  modalError.value = "";
  intakeOpen.value = true;
  // Snapshot after the category watcher settles so the dirty check starts clean.
  void nextTick(() => {
    applyingIntakeDefaults = false;
    intakeSnapshot = JSON.stringify(intakeForm.value);
  });
}

function restockStock(item: InventoryGroup | InventoryItem | (StockSource & Partial<InventoryGroup>)) {
  groupDialog.value=null;
  if ('batchId' in item) {
    operationItem.value = item;
    restockFromOperation();
    return;
  }
  openIntake({
    productId:item.productId, name:item.name, categoryId:item.categoryId, unit:item.unit,
    stockQuantity:item.quantity, lowStockThreshold:String(item.lowStockThreshold ?? ""),
    unitPrice:String(item.unitPrice ?? ""), channel:item.channel || "",
    brand:item.brand || "", specification:item.specification || "",
    locationId:item.locationId || "", storagePlaceId:item.storagePlaceId || ""
  });
}

function restockFromLowStock(item: LowStockItem) {
  openIntake({
    productId: item.productId,
    name: item.name,
    brand: item.brand || "",
    categoryId: item.categoryId || categories.value[0]?.id || "",
    specification: item.specification || "",
    unit: item.unit || "件",
    stockQuantity:item.quantity, lowStockThreshold: String(item.threshold)
  });
}

function restockFromHistory(item: InventoryHistoryItem) {
  const matchedCategory = categories.value.find((cat) => cat.key === item.categoryKey || cat.name === item.categoryName);
  openIntake({
    productId: item.productId,
    name: item.name,
    brand: item.brand || "",
    lowStockThreshold: String(item.lowStockThreshold ?? ""),
    categoryId: matchedCategory?.id || categories.value[0]?.id || "",
    locationId: item.toLocationId || item.fromLocationId || "",
    unit: item.unit || "件",
    unitPrice: item.unitPrice !== null ? String(item.unitPrice) : "",
    channel: item.channel || ""
  });
}

function restockFromOperation() {
  if (!operationItem.value || submitting.value) return;
  const item = operationItem.value;
  operationOpen.value = false;
  openIntake({
    targetBatchId:item.batchId, stockQuantity:item.quantity,
    productId: item.productId,
    name: item.name,
    brand: item.brand || "",
    categoryId: item.categoryId,
    locationId: item.locationId,
    storagePlaceId: item.storagePlaceId || "",
    specification: item.specification || "",
    unit: item.unit,
    unitPrice: item.unitPrice !== null && item.unitPrice !== undefined ? String(item.unitPrice) : "",
    channel: item.channel || "",
    lowStockThreshold:
      item.lowStockThreshold !== null && item.lowStockThreshold !== undefined ? String(item.lowStockThreshold) : ""
  });
}

function selectLocation(locationId: string) {
  selectedLocationId.value = locationId;
}

async function handleStoragePlaceCreated() {
  await loadFamilies(selectedFamilyId.value);
  showToast("位置已记下");
}

function handlePhotoNextSaved() {
  showToast("当前草稿已转入后台识别，请拍下一件", "info");
}

const receiptOpen=ref(false);
const startScan=ref(false);
async function selectAddType(kind:'receipt'|'scan'|'photo'|'manual'|'subscription'){
  addOpen.value=false;await nextTick();
  if(!currentFamily.value)return;
  if(kind==='subscription'){
    if(!canManageFamily.value)return;
    await router.push({path:'/subscriptions',query:{add:'subscription'}});
  }else if(kind==='receipt')receiptOpen.value=true;else if(kind==='scan'){openPhotoIntake();startScan.value=true;}else if(kind==='photo')openPhotoIntake();else openIntake();
}
function consumeSubscriptionCreate(){const query={...route.query};delete query.add;void router.replace({path:route.path,query});}

function openSubscription(item:Subscription){void router.push({path:'/subscriptions',query:{edit:item.id}});}
function consumeSubscriptionEdit(){const query={...route.query};delete query.edit;void router.replace({path:route.path,query});}
async function changeSubscription(item:Subscription,kind:'renew'|'delete'){
 if(subscriptionBusyId.value||!canManageFamily.value)return;
 if(!await askConfirm(subscriptionConfirmation(item,kind)))return;
 const familyId=selectedFamilyId.value;if(item.familyId!==familyId)return;subscriptionBusyId.value=item.id;
 try{await request(`subscriptions/${item.id}${kind==='renew'?'/renew':''}`,{method:kind==='renew'?'POST':'DELETE',body:JSON.stringify({version:item.version})});if(selectedFamilyId.value!==familyId)return;await loadDashboard(false);showToast(kind==='renew'?'续费与付款已记录':'订阅已删除');}catch(err){if(selectedFamilyId.value===familyId)showToast(err instanceof Error?err.message:'订阅操作失败','error');}finally{subscriptionBusyId.value='';}
}
watch(assetType,value=>{if(restoringAssetFilters)return;if(value!=='physical'&&inventoryProduct.value){inventoryProduct.value='';inventoryUnit.value='';inventoryView.value='summary';void guarded(()=>loadDashboard(false));}});

const photoPreset = ref<Record<string,unknown>>();
function openPhotoIntake(intakeId = "") {
  photoPreset.value=undefined;
  startScan.value=false;
  photoIntakeId.value = intakeId;
  photoIntakeOpen.value = true;
}

function switchToPhotoIntake(automaticExpiry: boolean) {
  if (submitting.value) return;
  intakeOpen.value = false;
  openPhotoIntake();
  photoPreset.value = {
    ...JSON.parse(JSON.stringify(intakeForm.value)),
    expirySource: automaticExpiry ? "auto" : "manual"
  };
}

function closePhotoIntake() {
  photoIntakeOpen.value = false;
  photoIntakeId.value = "";
  void refreshProcessingState();
}

async function viewStockReceipt(){
  const receipt=stockReceipt.value;if(!receipt)return;
  closePhotoIntake();await router.push('/inventory');await nextTick();if(activeView.value!=='inventory')return;selectedLocationId.value='';selectedStoragePlaceId.value='';inventoryStock.value='';await selectInventoryProduct(receipt.productId,'');
}
function notifyStocked(result?:{batchId:string;productId:string;categoryId:string;name:string}, detail?: string) {
  if(result)stockReceipt.value={...result,familyId:selectedFamilyId.value};
  if(result?.categoryId==='category-medicine'){
    showToast(`${result.name} 已入库，可按实物确认包装`, 'success', {
      actionLabel:'确认包装',durationMs:10000,
      onAction:()=>{closePhotoIntake();openMedicine(result.batchId,result.name);}
    });
  }else showToast(result?`${result.name} 已入库${detail?` · ${detail}`:""}`:"商品已入库");
}
async function handlePhotoCompleted(result?:{batchId:string;productId:string;categoryId:string;name:string}) {
  notifyStocked(result);
  await Promise.all([loadDashboard(), loadIntakes()]);
}

async function attemptCloseIntake() {
  if (submitting.value) return;
  if (intakeDirty.value) {
    const confirmed = await askConfirm({
      title: "放弃未保存的内容？",
      message: "表单已填写部分内容，关闭后将会丢失。",
      confirmText: "放弃填写",
      danger: true
    });
    if (!confirmed) return;
  }
  intakeOpen.value = false;
}

async function submitIntake(another = false) {
  if (submitting.value) return;
  submitting.value = true;
  modalError.value = "";

  const familyId = selectedFamilyId.value;
  const sequence = intakeSequence.value;
  const form = intakeForm.value;
  const { name, categoryId, locationId, storagePlaceId } = form;
  const defaults = {categoryId, locationId, storagePlaceId};
  try {
    const {stockQuantity, stockUnit, separateBatch, targetBatchId, ...values} = form;
    const result = await request<{batchId:string;productId:string;merged?:boolean}>("inventory/intakes", {
      method: "POST", body: JSON.stringify({...values, shelfLifeUnit: values.shelfLifeValue ? values.shelfLifeUnit : null, familyId, ...(form.productId ? {
        targetBatchId, restockMode: separateBatch ? "separate" : "auto",
        updateThreshold: String(form.lowStockThreshold) !== originalThreshold
      } : {})})
    });
    if (familyId !== selectedFamilyId.value || sequence !== intakeSequence.value) return;
    writeFilterPreference(intakePreferenceKey(), rememberIntake.value ? {enabled:true,...defaults} : {});
    if (another) {
      stockReceipt.value = {...result,categoryId,name,familyId};
      openIntake(defaults, name);
    } else {
      intakeOpen.value = false;
      notifyStocked({...result,categoryId,name}, form.productId ? (result.merged ? "已合并到原批次" : "已新建批次") : undefined);
    }
  } catch (err) {
    if (sequence === intakeSequence.value) modalError.value = err instanceof Error ? err.message : "入库失败";
    return;
  } finally {
    submitting.value = false;
  }
  // A failed list refresh must never prompt a second write for an already saved batch.
  try { await loadDashboard(false); }
  catch { showToast("已入库，列表刷新失败", "error", {actionLabel:"重试", onAction:()=>guarded(()=>loadDashboard(false))}); }
}

function openManagement(mode: ManageMode, target?: { id: string; name: string; parentName?: string; familyId?:string }) {
  manageFamilyId.value=target?.familyId||selectedFamilyId.value;
  manageMode.value = mode;
  manageTargetId.value = target?.id || "";
  manageParentLocationName.value = target?.parentName || "";
  manageName.value = target?.name || "";
  manageKind.value = "home";
  const managedLocation=families.value.find(f=>f.id===manageFamilyId.value)?.locations.find(l=>l.id===target?.id);
  manageParentId.value=mode==='create-storage-place'?target?.id||'':mode==='rename-location'?managedLocation?.parentId||'':'';
  managePhotoFile.value=null;manageRemovePhoto.value=false;managePhotoUrl.value='';managePhotoVersion.value=0;
  if(mode==='rename-storage-place'||mode==='rename-location'){
    const place=families.value.find(family=>family.id===manageFamilyId.value)?.locations.find(place=>place.id===target?.id);
    managePhotoVersion.value=place?.photoVersion||0;
    if(place?.hasPhoto)managePhotoUrl.value=apiUrl(`storage-places/${place.id}/photo?v=${place.photoVersion}`);
  }
  modalError.value = "";
  manageOpen.value = true;
}

function closeManagement() {
  if (!submitting.value) {
    manageOpen.value = false;managePhotoFile.value=null;
  }
}

async function saveManagedPlacePhoto(){
  const path=`storage-places/${manageTargetId.value}/photo?version=${managePhotoVersion.value}`;
  try{
    if(managePhotoFile.value){const photo=await request<{photoVersion:number}>(path,{method:'POST',headers:{'content-type':managePhotoFile.value.type},body:managePhotoFile.value});managePhotoVersion.value=photo.photoVersion;}
    else if(manageRemovePhoto.value&&managePhotoUrl.value){const photo=await request<{photoVersion:number}>(path,{method:'DELETE'});managePhotoVersion.value=photo.photoVersion;}
  }catch(error){throw new Error(`位置名称已保存，照片未保存：${error instanceof Error?error.message:'请重试'}`);}
}
async function submitManagement() {
  if (submitting.value) return;
  submitting.value = true;
  modalError.value = "";

  try {
    let preferredFamilyId = selectedFamilyId.value;
    if (manageMode.value === "create-family") {
      const result = await request<{ familyId: string }>("families", {
        method: "POST",
        body: JSON.stringify({ name: manageName.value })
      });
      preferredFamilyId = result.familyId;
      showToast("家庭已创建");
    } else if (manageMode.value === "rename-family") {
      await request(`families/${manageTargetId.value}`, {
        method: "PATCH",
        body: JSON.stringify({ name: manageName.value })
      });
      showToast("家庭名称已更新");
    } else if (manageMode.value === 'create-location'||manageMode.value==='create-storage-place') {
      const created=await request<{locationId:string}>(`families/${manageFamilyId.value}/locations`,{method:'POST',body:JSON.stringify({name:manageName.value,parentId:manageParentId.value||null})});
      manageTargetId.value=created.locationId;manageMode.value='rename-location';managePhotoVersion.value=0;
      await saveManagedPlacePhoto();showToast('位置已创建');
    } else {
      await request(`locations/${manageTargetId.value}`,{method:'PATCH',body:JSON.stringify({name:manageName.value,parentId:manageParentId.value||null})});
      await saveManagedPlacePhoto();showToast('位置已更新');
    }

    manageOpen.value = false;managePhotoFile.value=null;
    await loadFamilies(preferredFamilyId);
    await loadDashboard();
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : "保存失败";
    if(manageMode.value==='rename-storage-place'||manageMode.value==='rename-location')await loadFamilies().catch(()=>{});
  } finally {
    submitting.value = false;
  }
}

function openMemberDialog(family: Family) {
  memberTargetFamily.value = family;
  memberForm.value = { familyId: family.id, userId: "", displayName: "", role: "member" };
  modalError.value = "";
  memberOpen.value = true;
}

function closeMemberDialog() {
  if (!submitting.value) {
    memberOpen.value = false;
    memberTargetFamily.value = null;
  }
}

async function addMemberToFamily() {
  if (submitting.value) return;
  const familyId = memberForm.value.familyId || expandedFamilyTreeId.value;
  if (!familyId) return;
  submitting.value = true;
  modalError.value = "";
  try {
    await request(`families/${familyId}/members`, {
      method: "POST",
      body: JSON.stringify(memberForm.value)
    });
    memberForm.value = { familyId, userId: "", displayName: "", role: "member" };
    await Promise.all([loadFamilyMembers(familyId), loadFamilies(selectedFamilyId.value)]);
    memberOpen.value = false;
    memberTargetFamily.value = null;
    showToast("成员已加入家庭分组");
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : "添加成员失败";
  } finally {
    submitting.value = false;
  }
}

async function removeMemberFromFamily(member: FamilyMember) {
  const familyId = expandedFamilyTreeId.value;
  if (!familyId) return;
  const confirmed = await askConfirm({
    title: `移除“${member.displayName}”？`,
    message: "移除后该成员将不再属于当前家庭分组。",
    confirmText: "移除",
    danger: true
  });
  if (!confirmed) return;

  submitting.value = true;
  try {
    await request(`families/${familyId}/members/${encodeURIComponent(member.userId)}`, { method: "DELETE" });
    await Promise.all([loadFamilyMembers(familyId), loadFamilies(selectedFamilyId.value)]);
    showToast("成员已移除");
  } catch (err) {
    showToast(err instanceof Error ? err.message : "移除成员失败", "error");
  } finally {
    submitting.value = false;
  }
}

async function removeLocation(location: Location) {
  const confirmed = await askConfirm({
    title: `删除“${location.name}”？`,
    message: "仅可删除没有下级位置、库存、草稿或历史记录关联的位置，删除后不可恢复。",
    confirmText: "删除",
    danger: true
  });
  if (!confirmed) return;

  try {
    await request(`locations/${location.id}`, { method: "DELETE" });
    if (selectedLocationId.value === location.id) {
      selectedLocationId.value = "";
      selectedStoragePlaceId.value = "";
    }
    await loadFamilies(selectedFamilyId.value);
    await loadDashboard();
    showToast("位置已删除");
  } catch (err) {
    showToast(err instanceof Error ? err.message : "删除失败", "error");
  }
}

async function removeStoragePlace(place: StoragePlace, location: Location) {
  const confirmed = await askConfirm({
    title: `删除“${location.name} · ${place.name}”？`,
    message: `已存放于此的物品将保留在“${location.name}”，仅清除细分位置标记。`,
    confirmText: "删除",
    danger: true
  });
  if (!confirmed) return;

  try {
    await request(`storage-places/${place.id}`, { method: "DELETE" });
    if (selectedStoragePlaceId.value === place.id) {
      selectedStoragePlaceId.value = "";
    }
    await loadFamilies(selectedFamilyId.value);
    await loadDashboard();
    showToast("细分位置已删除");
  } catch (err) {
    showToast(err instanceof Error ? err.message : "删除失败", "error");
  }
}

async function quickConsume(item: InventoryItem, mode: "one" | "all") {
  if (item.categoryKey === "medicine") { openMedicine(item.batchId,item.name); return; }
  if (quickActionBusyId.value) return;
  const quantity = mode === "one" ? Math.min(1, item.quantity) : item.quantity;
  if (mode === "all" && item.quantity > 1) {
    const confirmed = await askConfirm({
      title: `标记“${item.name}”已用完？`,
      message: `将一次性核销当前批次剩余的 ${item.quantity}${item.unit}，并移入历史物品。`,
      confirmText: "标记用完"
    });
    if (!confirmed) return;
  }

  quickActionBusyId.value = item.batchId;
  try {
    const result = await request<{transactionIds:string[]}>(`inventory/batches/${item.batchId}/operations`, {
      method: "POST",
      body: JSON.stringify({
        operationType: "consume",
        quantity,
        reason: mode === "one" ? "快捷消耗 -1" : "快捷标记用完"
      })
    });
    const message = mode === "one" ? `${item.name} 已 -1${item.unit}` : `${item.name} 已标记用完`;
    if (result.transactionIds?.length) {
      showToast(message, "success", {
        actionLabel: "撤销",
        durationMs: 10000,
        onAction: async () => {
          try {
            await request(`inventory/batches/${item.batchId}/undo`, {
              method: "POST",
              body: JSON.stringify({transactionId:result.transactionIds[0]})
            });
            showToast(`已撤销 ${item.name} 本次消耗`);
            await loadDashboard(false);
          } catch (err) {
            showToast(err instanceof Error ? err.message : "撤销失败", "error");
          }
        }
      });
    } else {
      showToast(message);
    }
    await loadDashboard(false);
  } catch (err) {
    showToast(err instanceof Error ? err.message : "快捷核销失败", "error");
  } finally {
    quickActionBusyId.value = "";
  }
}

function selectStoragePlace(storagePlaceId: string) {
  selectedLocationId.value = storagePlaceId;
  selectedStoragePlaceId.value = "";
}

function selectOperation(type: OperationType) {
  if (operationType.value === type) return;
  operationDrafts.value[type] ??= initialOperation(type);
  operationType.value = type;
  modalError.value = "";
}

async function selectSearchResult(result:GlobalSearchSelection){
 if(result.kind==='physical')openOperation(result.item);
 else if(result.kind==='subscription')openSubscription(result.item);
 else if(result.kind==='documents'){await router.push('/documents');await nextTick();await documentsPage.value?.openDocument(result.item.id);}
 else{await router.push('/wardrobe');await nextTick();await wardrobePage.value?.openSearchItem(result.item);}
}

const messagePreferences=useMessagePreferences(
 () => session.value?.uid && selectedFamilyId.value ? JSON.stringify([session.value.authMode,session.value.uid,selectedFamilyId.value]) : "",
 dashboard
);
const deletingIntakeId=ref("");
async function deleteMessageDraft(item: IntakeDraft) {
 if(deletingIntakeId.value)return;
 if(!await askConfirm({title:"删除录入草稿？",message:"将取消这条录入任务并从待处理列表移除，已入库物品不受影响。",confirmText:"删除草稿",danger:true}))return;
 deletingIntakeId.value=item.id;
 try {
  await request(`intakes/${item.id}/cancel`,{method:"POST"});
  await Promise.all([app.loadIntakes(),loadPendingIntakes(1)]);
  await loadDashboard(false);
  showToast("草稿已删除");
 }catch(err){showToast(err instanceof Error?err.message:"删除失败，请重试","error");}
 finally{deletingIntakeId.value="";}
}

async function deletePhysicalProduct(batchId: string, name: string) {
  if (submitting.value) return;
  const confirmed = await askConfirm({
    title: "移入回收站？",
    message: `将隐藏“${name || '未命名物品'}”在所有地点的全部批次，并停止相关库存提醒。同名的其他物品不受影响，原数量、状态、流水和图片保留，可在“我的 → 回收站”恢复。` + (hasOperationChanges() ? "未提交的库存操作将丢失。" : ""),
    confirmText: "移入回收站",
    danger: true
  });
  if (!confirmed || submitting.value) return;
  submitting.value = true;
  try {
    const result=await request<{trash:TrashReceipt}>(`inventory/batches/${batchId}`, {method:"DELETE"});
    operationOpen.value = false;
    medicineOpen.value = false;
    deviceOpen.value = false;
    stockReceipt.value = null;
    inventoryProduct.value = "";
    inventoryUnit.value = "";
    historyLoaded.value = false;
    await loadDashboard();
    await refreshProcessingState();
    showToast("已移入回收站","success",{actionLabel:'撤销',durationMs:10000,onAction:async()=>{
      try{await recycleBin.restore(result.trash);showToast('物品已恢复');}catch(e){showToast(e instanceof Error?e.message:'恢复失败，请到回收站重试','error');}
    }});
  } catch (err) {
    showToast(err instanceof Error ? err.message : "删除失败，请重试", "error");
  } finally {
    submitting.value = false;
  }
}

function openOperation(item: InventoryItem) {
  if(item.asset?.managed){openDevice(item.batchId);return;}
  if(item.categoryKey==='medicine'){openMedicine(item.batchId,item.name);return;}
  stockDetailItem.value=item;stockDetailOpen.value=true;
}
function operateFromDetail(item:InventoryItem){stockDetailOpen.value=false;startStockOperation(item);}
function editFromDetail(item:InventoryItem){stockDetailOpen.value=false;openEditInventory(item);}
function restockFromDetail(item:InventoryItem){stockDetailOpen.value=false;operationItem.value=item;restockFromOperation();}
function assetFromDetail(item:InventoryItem){stockDetailOpen.value=false;openDevice(item.batchId);}
function startStockOperation(item: InventoryItem) {
  if(item.asset?.managed){openDevice(item.batchId);return;}
  if (item.categoryKey === "medicine") { openMedicine(item.batchId,item.name); return; }
  operationItem.value = item;
  const type=item.trackingMode==='record'?'transfer':'consume';
  operationDrafts.value = { [type]: initialOperation(type) };
  operationType.value = type;
  operationOpen.value = true;
  modalError.value = "";
}

async function canDiscardOperation() {
  return !hasOperationChanges() || await askConfirm({
    title: "放弃库存操作？",
    message: "关闭后，本次填写的数量、位置和备注将丢失。",
    confirmText: "放弃填写",
    danger: true
  });
}

async function closeOperation() {
  if (!submitting.value && await canDiscardOperation()) operationOpen.value = false;
}

async function leaveOperation(action: () => void) {
  if (!submitting.value && await canDiscardOperation()) action();
}

watch(operationOpen, open => {
  if (!open) operationDrafts.value = {};
});

function openEditInventory(item: InventoryItem) {
  editItem.value = item;
  editForm.value = {
    trackingMode:item.trackingMode || 'stock',
    name: item.name,
    brand: item.brand || "",
    categoryId: item.categoryId,
    locationId: item.locationId,
    storagePlaceId: item.storagePlaceId || "",
    specification: item.specification || "",
    ingredients: item.ingredients || "",
    unit: item.unit,
    purchasedAt: item.purchasedAt || "",
    productionDate: item.productionDate || "",
    shelfLifeValue: item.shelfLifeValue ? String(item.shelfLifeValue) : "",
    shelfLifeUnit: item.shelfLifeUnit || "month",
    expirationDate: item.expirationDate || "",
    unitPrice: item.unitPrice !== null && item.unitPrice !== undefined ? String(item.unitPrice) : "",
    channel: item.channel || "",
    lowStockThreshold:
      item.lowStockThreshold !== null && item.lowStockThreshold !== undefined ? String(item.lowStockThreshold) : ""
  };
  modalError.value = "";
  editOpen.value = true;
  void nextTick(() => { editSnapshot = JSON.stringify(editForm.value); });
}

function openEditFromOperation() {
  if (!operationItem.value || submitting.value) return;
  const item = operationItem.value;
  operationOpen.value = false;
  openEditInventory(item);
}

async function closeEditInventory() {
  if (submitting.value || !await canDiscardEdit()) return;
  {
    editOpen.value = false;
    editItem.value = null;
  }
}

async function submitEditInventory() {
  if (submitting.value) return;
  if (!editItem.value) return;
  submitting.value = true;
  modalError.value = "";

  try {
    const item=editItem.value,form=editForm.value;
    const updateProduct=['categoryId','name','brand','specification','ingredients','unit','lowStockThreshold','trackingMode'].some(key=>
      String(form[key as keyof typeof form]??'')!==String(item[key as keyof InventoryItem]??''));
    if(updateProduct){
      const {batchCount}=await request<{batchCount:number}>(`inventory/batches/${item.batchId}`);
      if(!await askConfirm({title:'更新商品资料？',message:`名称、品类、品牌、规格、配料、默认单位和补货提醒由该商品的 ${batchCount} 个批次共享。日期、位置和价格只改当前批次。`,confirmText:'确认更新'}))return;
    }
    await request(`inventory/batches/${editItem.value.batchId}`, {
      method: "PATCH",
      body: JSON.stringify({
        ...editForm.value,updateProduct,
        shelfLifeValue: editForm.value.shelfLifeValue || null,
        shelfLifeUnit: editForm.value.shelfLifeValue ? editForm.value.shelfLifeUnit : null,
        unitPrice: editForm.value.unitPrice || null,
        lowStockThreshold: editForm.value.lowStockThreshold || null
      })
    });
    editOpen.value = false;
    editItem.value = null;
    showToast("库存信息已更新");
    await loadDashboard();
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : "保存库存信息失败";
  } finally {
    submitting.value = false;
  }
}

async function submitOperation() {
  if (submitting.value || !operationForm.value) return;
  if (!operationItem.value) {
    return;
  }

  if (hasOperationChanges(operationType.value) && !await askConfirm({
    title: "只提交当前操作？",
    message: "其他操作中未提交的内容会被清除。",
    confirmText: "继续提交"
  })) return;
  submitting.value = true;
  modalError.value = "";
  try {
    const body =
      operationType.value === "adjust"
        ? {
            operationType: operationType.value,
            targetQuantity: operationForm.value.targetQuantity,
            reason: operationForm.value.reason
          }
        : {
            operationType: operationType.value,
            quantity: operationForm.value.quantity,
            toLocationId: operationType.value === "transfer" ? operationForm.value.toLocationId : undefined,
            toStoragePlaceId: operationType.value === "transfer" ? operationForm.value.toStoragePlaceId || undefined : undefined,
            reason: operationForm.value.reason
          };

    await request(`inventory/batches/${operationItem.value.batchId}/operations`, {
      method: "POST",
      body: JSON.stringify(body)
    });
    const labels: Record<OperationType, string> = {
      consume: "库存已消耗",
      discard: "库存已丢弃",
      transfer: "库存已转移",
      adjust: "盘点数量已更新"
    };
    operationOpen.value = false;
    showToast(labels[operationType.value]);
    await loadDashboard();
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : "库存操作失败";
  } finally {
    submitting.value = false;
  }
}

const editDirty = computed(() => editOpen.value && JSON.stringify(editForm.value) !== editSnapshot);
async function canDiscardEdit() {
  return !editDirty.value || await askConfirm({ title: "放弃未保存的修改？", message: "关闭后将丢失本次修改。", confirmText: "放弃修改", danger: true });
}
async function canLeaveWorkspace() {
  if (submitting.value) return false;
  if (!await canDiscardOperation() || !await canDiscardEdit()) return false;
  if (intakeDirty.value && !await askConfirm({ title: "放弃未保存的内容？", message: "离开后将丢失本次填写。", confirmText: "放弃填写", danger: true })) return false;
  intakeOpen.value = false;
  editOpen.value = false;
  operationOpen.value = false;
  return true;
}
onBeforeRouteLeave(canLeaveWorkspace);
onBeforeRouteUpdate(canLeaveWorkspace);
function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!intakeDirty.value && !editDirty.value && !hasOperationChanges() && !submitting.value) return;
  event.preventDefault(); event.returnValue = "";
}

function onVisibilityChange() {
  if (!document.hidden && !loading.value) {
    void refreshProcessingState();
  }
}

watch(selectedFamilyId, async () => {
  restoringAssetFilters=true;assetFilterContext='';filterRestoreSequence++;
  if(session.value?.uid&&families.value.some(family=>family.id===selectedFamilyId.value))writeFilterPreference(filterPreferenceKey(profileUid.value,'family'),{familyId:selectedFamilyId.value});
  assetSequence++;assetController?.abort();assetData.value=emptyAssetPage();assetPageNumber.value=1;assetPending.value=false;assetError.value='';
  historyPage.value=1;historyTotal.value=0;intakePending.value=false;intakePage.value=1;intakeTotal.value=0;intakeStatusFilter.value='all';intakeCounts.value=null;
  assetType.value='all';
  operationOpen.value=false;addOpen.value=false;receiptOpen.value=false;photoIntakeOpen.value=false;
  intakeOpen.value=false;
  lastIntake.value="";
  intakeSequence.value++;
  error.value = "";
  inventoryProduct.value="";inventoryUnit.value="";
  dashboard.value = null;
  inventoryHistory.value = [];
  historyLoaded.value = false;
  intakeDrafts.value = [];
  selectedLocationId.value = "";
  selectedStoragePlaceId.value = "";
  familyMembers.value = {};
  await nextTick();restoringAssetFilters=false;
  if (loading.value) return;
  await restoreAssetFilters();
  expandedProfileSection.value = routeProfileSection();
  void guarded(async () => {
    await loadDashboard();
    if (activeView.value === "history") {
      await loadInventoryHistory();
    }
    if (expandedProfileSection.value === "family" && expandedFamilyTreeId.value) {
      await loadFamilyMembers(expandedFamilyTreeId.value);
    }
    await refreshProcessingState();
  });
});

watch(selectedLocationId, () => {
  if(restoringAssetFilters)return;
  assetPageNumber.value=1;historyPage.value=1;assetData.value=emptyAssetPage();
  inventoryProduct.value="";inventoryUnit.value="";
  selectedStoragePlaceId.value = "";
  if (!loading.value) {
    void guarded(async () => {
      await loadDashboard();
      if (activeView.value === "history") {
        await loadInventoryHistory();
      }
    });
  }
});

watch(selectedStoragePlaceId, () => {
  if(restoringAssetFilters)return;
  assetPageNumber.value=1;assetData.value=emptyAssetPage();
  inventoryProduct.value="";inventoryUnit.value="";
  if (!loading.value) {
    void guarded(async () => {
      await loadDashboard();
    });
  }
});

watch(
  () => route.fullPath,
  () => {
    applyView(routeView(), routeProfileSection());
    ensureProfileRouteReady();
  }
);

watch(
  () => intakeForm.value.categoryId,
  () => {
    if (applyingIntakeDefaults || !selectedCategory.value) return;
    if(selectedCategory.value.key==='medicine')intakeForm.value.trackingMode='stock';
    intakeForm.value.unit = selectedCategory.value.fields.defaultUnit;
    if (!selectedCategory.value.fields.expirationEnabled) {
      intakeForm.value.productionDate = "";
      intakeForm.value.shelfLifeValue = "";
      intakeForm.value.shelfLifeUnit = "month";
      intakeForm.value.expirationDate = "";
    }
  }
);

watch(
  () => editForm.value.categoryId,
  () => {
    if(selectedEditCategory.value?.key==='medicine')editForm.value.trackingMode='stock';
    if (selectedEditCategory.value && !selectedEditCategory.value.fields.expirationEnabled) {
      editForm.value.productionDate = "";
      editForm.value.shelfLifeValue = "";
      editForm.value.shelfLifeUnit = "month";
      editForm.value.expirationDate = "";
    }
  }
);

onMounted(() => {
  void loadApp();
  if (new URLSearchParams(window.location.search).get("guide") === "1") {
    setupGuideOpen.value = true;
    setupGuideChecked.value = true;
  }
  void loadFeedbackNotifications().catch(() => { /* Feedback availability does not block inventory. */ });
  intakePollTimer = window.setInterval(() => {
    if (document.hidden) return;
    void refreshProcessingState();
  }, 8000);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("beforeunload", onBeforeUnload);

});

onBeforeUnmount(() => {
  if (intakePollTimer) window.clearInterval(intakePollTimer);
  clearToast();
  document.removeEventListener("visibilitychange", onVisibilityChange);
  window.removeEventListener("beforeunload", onBeforeUnload);
  assetSequence++;assetController?.abort();pendingIntakeSequence++;
});
</script>

<template>
  <AppShell
    :wardrobe-can-edit="wardrobePage?.canEdit"
    :mobile-navigation="mobileNavigation"
    :guide-open="setupGuideOpen"
    :user-id="session?.uid || ''"
    v-model:selected-family-id="selectedFamilyId"
    v-model:selected-location-id="selectedLocationId"
    :active-view="activeView"
    :mobile-header="mobileHeader"
    :show-mobile-family-switcher="activeView === 'locations' && !expandedProfileSection"
    :families="families"
    :current-family="currentFamily"
    :dashboard="dashboard"
    :has-notifications="Boolean(unreadFeedback.length || messagePreferences.filteredDashboard.value?.maintenanceReminders?.length || messagePreferences.filteredDashboard.value?.warrantyReminders?.length || messagePreferences.filteredDashboard.value?.subscriptionReminders?.length || (dashboard && (dashboard.summary.pendingCount || messagePreferences.filteredDashboard.value?.summary.expiringCount || messagePreferences.filteredDashboard.value?.summary.expiredCount || messagePreferences.filteredDashboard.value?.summary.lowStockCount || messagePreferences.filteredDashboard.value?.medicineReview?.length)))"
    :server-online="serverOnline"
    :location-filter-disabled="activeView === 'expiry' && assetType === 'subscription'"
    @navigate="setView"
    @select-search-result="selectSearchResult"
    @open-messages="openMessages"
    @open-nav-settings="router.push('/me/navigation')"
    @open-add="activeView==='wardrobe'?wardrobePage?.createCurrent():addOpen=true"
    @open-intake="openIntake"
    @open-photo-intake="openPhotoIntake()"
  >


      <template #mobile-brand>
        <button v-if="mobileHeader && backLabel" class="back-button" type="button" :aria-label="backLabel" @click="goBack"><ChevronLeft :size="22" /></button>
        <img v-else :src="appIcon" alt="" />
        <h1 v-if="mobileHeader || activeView==='documents'">{{ viewTitle }}</h1>
      </template>

      <template v-if="mobileHeader && activeView === 'messages'" #mobile-tools>
        <button class="notification-button" type="button" aria-label="提醒显示设置" aria-haspopup="dialog" :aria-expanded="messageSettingsOpen" @click="messageSettingsOpen=true"><Settings :size="18" /></button>
        <button class="notification-button" type="button" aria-label="刷新" :disabled="refreshing || loading" @click="refreshCurrentView()"><RotateCcw :size="17" /></button>
      </template>
      <template v-else-if="mobileHeader && ['wardrobe', 'inventory', 'expiry'].includes(activeView) && canResetCurrentFilters" #mobile-tools>
        <button class="notification-button" type="button" aria-label="重置筛选" :title="activeView === 'wardrobe' ? '重置筛选，保留排序与当前档案' : '重置筛选，保留排序'" :disabled="loading" @click="resetCurrentFilters"><RotateCcw :size="17" /></button>
      </template>

      <div class="pull-refresh-indicator" :class="{ visible: pullRefreshVisible, ready: pullRefreshReady || pullRefreshing }">
        <LoaderCircle v-if="pullRefreshing" class="spin" :size="15" />
        <RotateCcw v-else :size="15" />
        <span>{{ pullRefreshLabel }}</span>
      </div>

      <div
        class="content"
        :style="{ transform: pullDistance ? `translateY(${Math.min(pullDistance, 76)}px)` : '' }"
        @touchstart.passive="onPullTouchStart"
        @touchmove="onPullTouchMove"
        @touchend="onPullTouchEnd"
        @touchcancel="onPullTouchCancel"
      >
        <header v-if="showPageHeading && activeView!=='documents' && !(mobileHeader && activeView==='expenses')" class="page-heading" :class="{ 'subpage-header': activeView==='messages'||(activeView === 'locations' && expandedProfileSection), 'subscriptions-heading': activeView==='subscriptions', 'wardrobe-heading': activeView==='wardrobe', 'messages-heading': activeView==='messages' }">
          <button v-if="!mobileHeader && backLabel" class="back-button" type="button" :aria-label="backLabel" @click="goBack"><ChevronLeft :size="22" /></button>
          <div>
            <h1 v-if="!mobileHeader">{{ viewTitle }}</h1>
            <p v-if="activeView === 'locations' && expandedProfileSection === 'feedback'">让每一个问题都有后续</p>
            <p v-else-if="activeView !== 'subscriptions' && activeView !== 'expenses' && (activeView !== 'locations' || !expandedProfileSection)">{{ viewDescription }}</p>
          </div>
          <button v-if="activeView==='overview'&&dashboard&&currentFamily" class="notification-button home-settings-button" type="button" aria-haspopup="dialog" aria-label="自定义首页" @click="homeOpen=true"><Settings :size="18" aria-hidden="true"/></button>
          <div v-if="activeView!=='overview' && activeView!=='expenses' && !(mobileHeader && activeView==='expiry') && (activeView!=='locations'||expandedProfileSection)" class="page-heading-actions">
            <button v-if="['inventory','expiry','wardrobe'].includes(activeView)" class="heading-text-button reset-filter-button" type="button" aria-label="重置筛选" :title="activeView==='wardrobe'?'重置筛选，保留排序与当前档案':'重置筛选，保留排序'" :disabled="loading||!canResetCurrentFilters" @click="resetCurrentFilters"><RotateCcw :size="12"/><span>重置</span></button>
            <button v-if="activeView==='messages'" class="notification-button" type="button" aria-label="提醒显示设置" title="提醒显示设置" aria-haspopup="dialog" :aria-expanded="messageSettingsOpen" @click="messageSettingsOpen=true"><Settings :size="18"/></button>
            <button v-if="activeView==='messages'" class="heading-text-button" type="button" :disabled="refreshing||loading" @click="refreshCurrentView()"><RotateCcw :size="14"/>刷新</button>
            <button
              v-else-if="activeView === 'inventory'"
              class="heading-text-button"
              type="button"
              @click="setView('history')"
            >
              <Database :size="16" />
              <span>历史物品</span>
            </button>
            <button
              v-else-if="activeView === 'history'"
              class="heading-text-button"
              type="button"
              @click="setView('inventory')"
            >
              <Boxes :size="16" />
              <span>返回库存</span>
            </button>
            <span v-else class="date-label">{{ formatLongDate(new Date()) }}</span>
          </div>
        </header>

        <p v-if="error && (dashboard || activeView==='messages')" class="inline-error" role="alert">
          <TriangleAlert :size="16" />{{ error }} <button type="button" @click="refreshCurrentView()">重试</button>
        </p>

        <section v-if="stockReceipt && stockReceipt.familyId===selectedFamilyId" class="stock-receipt" role="status">
          <div><strong>{{ stockReceipt.name }} 已入库</strong><p>已保存到当前家庭库存{{ stockReceipt.categoryId==='category-medicine'?'，可继续确认实际包装':'' }}。</p></div>
          <button type="button" class="secondary-action" @click="viewStockReceipt">查看库存</button>
          <button v-if="stockReceipt.categoryId==='category-medicine'" type="button" class="primary-button" @click="closePhotoIntake();openMedicine(stockReceipt.batchId,stockReceipt.name)">确认包装</button>
          <button type="button" class="icon-button" aria-label="关闭入库结果" @click="stockReceipt=null"><X :size="18" /></button>
        </section>

        <WardrobeOverviewCard v-if="activeView==='overview'&&session&&!families.length&&!loading" ref="wardrobeOverview" :key="profileUid" :owner-id="profileUid" @open="setView('wardrobe')"/>
        <DocumentsOverviewCard v-if="activeView==='overview'&&session&&!families.length&&!loading" ref="documentsOverview" :key="'documents:'+profileUid" :owner-id="profileUid" @open="setView('documents')"/>
        <WardrobePage v-if="activeView==='wardrobe'" ref="wardrobePage" :resume="wardrobePosition" :key="profileUid" :owner-id="profileUid" :selected-family-id="selectedFamilyId" :families="families"/>
        <DocumentsPage v-else-if="activeView==='documents'" ref="documentsPage" :key="profileUid" :owner-id="profileUid"/>
        <MessagesPage v-else-if="activeView==='messages'"
          v-model:settings-open="messageSettingsOpen"
          :intake-drafts="pendingIntakes.items"
          :intake-page="pendingIntakes.page" :intake-total="pendingIntakes.total" :intake-page-size="20" :intake-pending="pendingIntakesLoading||loading" :intake-error="pendingIntakesError" @retry-intakes="loadPendingIntakes()" @update:intake-page="next=>loadPendingIntakes(next,next===pendingIntakes.page+1)"
          :dashboard="messagePreferences.filteredDashboard.value"
          :reminder-muted="messagePreferences.preferences.value.muted"
          :has-ignored-reminders="Object.keys(messagePreferences.preferences.value.ignored).length>0"
          :deleting-intake-id="deletingIntakeId"
          @open-device="openDevice"
          @delete-intake="deleteMessageDraft"
          @ignore-reminder="messagePreferences.ignore"
          @toggle-reminder="messagePreferences.toggle"
          @restore-reminders="messagePreferences.restore"
          :feedback-updates="unreadFeedback"
          @open-feedback="openFeedback"
          @show-subscriptions="setView('subscriptions')"
          @show-expiry="openAssetList('expiry')"
          @show-low-stock="openAssetList('inventory', true)"
          @open-medicine="item=>{openMedicine(item.batchId,item.name)}"
          @open-intake="openPhotoIntake"
        />
        <RecycleBinPage v-else-if="activeView==='locations'&&expandedProfileSection==='trash'" :user-id="profileUid" />
        <BackupSettingsPanel v-else-if="activeView==='locations' && expandedProfileSection==='backup'" @changed="refreshAfterRestore" />
        <PageSkeleton v-else-if="loading || (!dashboard && families.length && !error)" :overview="activeView === 'overview'" />

        <div v-else-if="error && !dashboard" class="page-state error-state">
          <TriangleAlert :size="28" />
          <strong>{{ error }}</strong>
          <button type="button" @click="loadApp">重新加载</button>
        </div>

        <LocalAccountPanel v-else-if="activeView==='locations' && expandedProfileSection==='account' && session?.authMode==='local'" />
        <div v-else-if="!families.length && activeView!=='locations'" class="page-state no-family-state">
          <ShieldCheck :size="32" />
          <strong>尚未加入家庭分组</strong>
          <button v-if="activeView!=='overview'" type="button" class="secondary-action" @click="setView('wardrobe')">打开我的衣橱</button>
          <span v-if="session?.isAdmin">
            当前账号是应用管理员，可以先创建一个家庭分组，再添加家庭成员。
          </span>
          <span v-else-if="session?.authMode==='local'">
            请联系应用管理员，在“账号安全 → 本地账号管理”中为你分配家庭权限。
          </span>
          <span v-else>
            请将用户 ID「{{ profileUid }}」提供给家庭管理员，由管理员在“我的 / 家庭分组”中添加你。
          </span>
          <button
            v-if="session?.isAdmin"
            class="primary-button"
            type="button"
            @click="openManagement('create-family')"
          >
            <Plus :size="17" />
            创建第一个家庭
          </button>
          <button v-if="session?.isAdmin || (session?.authenticated===false && session?.uid==='local-owner')" class="secondary-action" type="button" @click="router.push('/me/backup')">从备份恢复数据</button>
          <button v-if="session?.authMode==='local'" class="secondary-action" type="button" @click="router.push('/me/account')">账号安全</button>
        </div>

        <SubscriptionsPage :edit-requested="typeof route.query.edit==='string'?route.query.edit:undefined" @edit-handled="consumeSubscriptionEdit" :create-requested="route.query.add==='subscription'" @create-handled="consumeSubscriptionCreate" ref="subscriptionPage" v-else-if="activeView==='subscriptions'" :key="selectedFamilyId" :family-id="selectedFamilyId" :can-manage="canManageFamily" :can-configure-push="Boolean(session?.isAdmin)" @changed="loadDashboard(false)" />
        <ExpensesPage v-else-if="activeView==='expenses'" :family-id="selectedFamilyId" :can-manage="canManageFamily" :description="viewDescription" />

        <template v-else-if="dashboard || activeView==='locations'">
          <p v-if="assetError && ['inventory','expiry'].includes(activeView)" class="inline-error" role="alert">{{assetError}} <button type="button" @click="()=>guarded(()=>loadAssetList())">重试</button></p>
          <OverviewPage
            v-if="dashboard && activeView === 'overview'"
            :dashboard="dashboard"
            :recent-items="dashboard.recent"
            :intake-drafts="intakeDrafts"
            :intake-counts="intakeCounts"
            @show-pending="openMessages" @open-device="openDevice"
            :filtered="false"
            :quick-action-busy-id="quickActionBusyId"
            @navigate="openOverviewLink"
            @operate="openOperation"
            @quick-consume="quickConsume"
            @restock-low-stock="restockFromLowStock" @open-group="groupDialog=$event"
            @show-low-stock="openAssetList('inventory', true)"
            @shortcut="runShortcut"
            :key="JSON.stringify([profileUid,selectedFamilyId])"
          >
            <template #wardrobe><WardrobeOverviewCard ref="wardrobeOverview" :key="profileUid" :owner-id="profileUid" @open="setView('wardrobe')"/></template>
            <template #documents><DocumentsOverviewCard ref="documentsOverview" :key="'documents:'+profileUid" :owner-id="profileUid" @open="setView('documents')"/></template>
          </OverviewPage>

          <InventoryPage
            v-else-if="activeView === 'inventory'"
            :class="{'dense-assets':denseAssets}"
            :page-data="assetData" :page-pending="assetPending" :page-error="assetError" @update:page="changeAssetPage"
            v-model:asset-type="assetType"
            v-model:include-children="includeLocationChildren"
            v-model:sort="inventorySort"
            :compact="mobileHeader"
            @history="setView('history')"
            :can-manage-subscriptions="Boolean(canManageFamily)"
            :subscription-busy-id="subscriptionBusyId"
            @edit-subscription="openSubscription"
            @renew-subscription="item=>changeSubscription(item,'renew')"
            @delete-subscription="item=>changeSubscription(item,'delete')"
            @restock="restockFromLowStock"
            v-model:view="inventoryView"
            v-model:device-status="deviceStatus"
            :selected-product="inventoryProduct"
            :selected-unit="inventoryUnit" :selected-product-name="selectedInventoryName"
            @select-product="selectInventoryProduct"
            :filtered="Boolean(assetType!=='all'||selectedLocationId||selectedStoragePlaceId||inventoryStock||inventoryProduct||deviceStatus)"
            :locations="currentFamily?.locations || []"
            :selected-location-id="selectedLocationId"
            :storage-places="currentLocationStoragePlaces"
            :selected-storage-place-id="selectedStoragePlaceId"
            :low-groups="visibleLowGroups" @open-group="groupDialog=$event"
            :low-stock-only="inventoryStock === 'low'"
            :quick-action-busy-id="quickActionBusyId"
            @open-intake="openIntake()" @open-add="addOpen=true"
            @clear-stock-filter="clearInventoryStock"
            @clear-filters="resetCurrentFilters"
            @operate="openOperation"
            @restock-stock="restockStock"
            @quick-consume="quickConsume"
            @select-location="selectLocation"
            @select-storage-place="selectStoragePlace"
          >
            <ListTools v-if="assetTools.preferenceKey" replenishment @replenishment="groupDialog=''" v-bind="assetTools" v-model:dense="denseAssets"
              @apply="applyAssetPreset" @batches="inventoryView='batches'" @changed="guarded(()=>loadDashboard(false))"/>
          </InventoryPage>

          <PageSkeleton v-else-if="activeView === 'history' && historyPending && !historyLoaded" />
          <HistoryPage
            v-else-if="activeView === 'history'"
            :items="inventoryHistory"
            :page="historyPage" :total="historyTotal" :page-size="20" @update:page="changeHistoryPage"
            :error="historyError"
            :filtered="false"
            :refreshing="historyPending"
            @refresh="loadInventoryHistory"
            @restock="restockFromHistory"
            @medicine="item => openMedicine(item.batchId,item.name)"
          />

          <ExpiryPage
            v-else-if="activeView === 'expiry'"
            :class="{'dense-assets':denseAssets}"
            :page-data="assetData" :page-pending="assetPending" :page-error="assetError" @update:page="changeAssetPage"
            v-model:asset-type="assetType"
            v-model:sort="expirySort"
            :can-manage-subscriptions="Boolean(canManageFamily)"
            :subscription-busy-id="subscriptionBusyId"
            @edit-subscription="openSubscription"
            @renew-subscription="item=>changeSubscription(item,'renew')"
            @delete-subscription="item=>changeSubscription(item,'delete')"
            :filtered="Boolean(assetType!=='all'||selectedLocationId||selectedStoragePlaceId)"
            @clear-filters="resetCurrentFilters"
            :quick-action-busy-id="quickActionBusyId"
            @operate="openOperation"
            @restock-stock="restockStock"
            @quick-consume="quickConsume"
          >
            <ListTools v-if="assetTools.preferenceKey" v-bind="assetTools" v-model:dense="denseAssets"
              @apply="applyAssetPreset" @batches="inventoryView='batches'" @changed="guarded(()=>loadDashboard(false))"/>
          </ExpiryPage>

          <IntakeTasksView
            v-else-if="activeView === 'intakes'"
            :intake-drafts="intakeDrafts"
            :page="intakePage" :total="intakeTotal" :page-size="20" :status="intakeStatusFilter" @update:page="changeIntakePage" @update:status="changeIntakeStatus"
            :ocr-status="ocrStatus"
            :session="session"
            :refreshing="intakePending" :intake-error="intakeError" @retry-intakes="()=>guarded(loadIntakes)"
            @open-runtime="router.push('/me/runtime')"
            @open-manual="openIntake"
            @open-photo-intake="openPhotoIntake"
          />

          <ProfilePage
            @open-documents="setView('documents')"
            :mobile-navigation="mobileNavigation"
            @update:mobile-navigation="updateMobileNavigation"
            @open-guide="setupGuideOpen = true"
            v-else
            :profile-name="profileName"
            :profile-uid="profileUid"
            :profile-role-label="profileRoleLabel"
            :session="session"
            :current-family="currentFamily"
            :families="families"
            :family-members="familyMembers"
            :can-manage-family="canManageFamily"
            :expanded-profile-section="expandedProfileSection"
            :expanded-family-tree-id="expandedFamilyTreeId"
            :selected-family-id="selectedFamilyId"
            :dashboard="dashboard"
            :refreshing="refreshing"
            :ocr-status="ocrStatus"
            :ai-status="aiStatus"
            :system-status="systemStatus"
            :runtime-pending="runtimePending"
            :runtime-error="runtimeError"
            @toggle-profile-section="toggleProfileSection"
            @toggle-family-tree="toggleFamilyTree"
            @open-management="openManagement"
            @open-member="openMemberDialog"
            @remove-member="removeMemberFromFamily"
            @remove-location="removeLocation"
            @remove-storage-place="removeStoragePlace"
            @refresh-runtime="loadRuntimeStatus"
          />
        </template>
      </div>

    <ReplenishmentModal v-if="groupDialog!==null && currentFamily" :family-id="currentFamily.id" :initial-id="groupDialog"
      @close="groupDialog=null" @changed="guarded(()=>loadDashboard(false))" @restock="restockStock"/>
    <HomeSettings v-if="homeOpen&&currentFamily&&dashboard" :family-id="currentFamily.id" :family-name="currentFamily.name" :preferences="dashboard.homePreferences" @close="homeOpen=false" @saved="applyHome"/>
    <AddItemModal :open="addOpen" :can-manage-subscriptions="Boolean(canManageFamily)" :category-names="categories.map(category=>category.name)" @close="addOpen=false" @select="selectAddType" />
    <SetupGuideModal v-if="setupGuideOpen" :session="session" :user-id="profileUid" @close="setupGuideOpen=false" @family-created="handleGuideFamilyCreated" />

    <ReceiptIntake v-if="receiptOpen && currentFamily" :family="currentFamily" :categories="categories" @close="receiptOpen=false" @completed="handlePhotoCompleted()" />
    <PhotoIntakeModal
      :open="photoIntakeOpen" :start-scan="startScan" :preset="photoPreset" :key="selectedFamilyId"
      :family="currentFamily"
      :categories="categories"
      :selected-location-id="selectedLocationId"
      :intake-id="photoIntakeId"
      @close="closePhotoIntake"
      @updated="refreshProcessingState"
      @completed="handlePhotoCompleted"
      @storage-place-created="handleStoragePlaceCreated"
      @next-saved="handlePhotoNextSaved"
    />

    <ManualIntakeModal
      :family-id="selectedFamilyId"
      :key="intakeSequence"
      v-model:remember="rememberIntake"
      :previous-name="lastIntake"
      :open="intakeOpen"
      :form="intakeForm"
      :categories="categories"
      :locations="currentFamily?.locations || []"
      :submitting="submitting"
      :error="modalError"
      @close="attemptCloseIntake"
      @submit="submitIntake"
      @switch-photo="switchToPhotoIntake"
      @storage-place-created="handleStoragePlaceCreated"
    />

    <ManagementModal
      v-model:photo-file="managePhotoFile" v-model:remove-photo="manageRemovePhoto" :photo-url="managePhotoUrl"
      v-model:name="manageName"
      v-model:kind="manageKind"
      v-model:parent-id="manageParentId"
      :parent-locations="manageParentLocations"
      :editing-location-id="manageMode==='rename-location'?manageTargetId:''"
      :open="manageOpen"
      :mode="manageMode"
      :current-family-name="families.find(family=>family.id===manageFamilyId)?.name"
      :parent-location-name="manageParentLocationName"
      :submitting="submitting"
      :error="modalError"
      @close="closeManagement"
      @submit="submitManagement"
    />

    <MemberDialog
      :gateway-mode="session?.authMode==='gateway'"
      :local-mode="session?.authMode==='local'"
      :open="memberOpen"
      :family="memberTargetFamily"
      :form="memberForm"
      :submitting="submitting"
      :error="modalError"
      @close="closeMemberDialog"
      @submit="addMemberToFamily"
    />

    <InventoryDetailModal :family-id="selectedFamilyId" @changed="guarded(()=>loadDashboard(false))" :open="stockDetailOpen" :item="stockDetailItem" @close="stockDetailOpen=false" @operate="operateFromDetail" @edit="editFromDetail" @restock="restockFromDetail" @asset="assetFromDetail" />
    <DeviceDetailModal :open="deviceOpen" :batch-id="deviceBatchId" :locations="currentFamily?.locations || []" @close="deviceOpen=false" @edit="editDeviceInfo" @storage-place-created="handleStoragePlaceCreated" @changed="loadDashboard()" @delete="deletePhysicalProduct" />
    <MedicineLifecycleModal :open="medicineOpen" :batch-id="medicineBatchId" :name="medicineName" :locations="currentFamily?.locations || []" @close="medicineOpen=false" @changed="loadDashboard()" @edit="editMedicineBatch" @navigate="medicineBatchId=$event" @delete="deletePhysicalProduct(medicineBatchId,medicineName)" />

    <InventoryOperationModal v-if="operationForm"
      :open="operationOpen"
      :item="operationItem"
      :operation-type="operationType"
      :form="operationForm"
      :available-transfer-locations="availableTransferLocations"
      :submitting="submitting"
      :error="modalError"
      @close="closeOperation"
      @submit="submitOperation"
      @select-operation="selectOperation"
      @asset="leaveOperation(() => { if(operationItem) { operationOpen=false; openDevice(operationItem.batchId) } })"
      @edit-info="leaveOperation(openEditFromOperation)"
      @restock="leaveOperation(restockFromOperation)"
      @manage-locations="router.push('/me/families')"
      @delete="operationItem && deletePhysicalProduct(operationItem.batchId,operationItem.name)"
      @storage-place-created="handleStoragePlaceCreated"
    />

    <InventoryEditModal
      :open="editOpen"
      :item="editItem"
      :form="editForm"
      :categories="categories"
      :storage-places="editItemStoragePlaces"
      :locations="currentFamily?.locations||[]"
      :submitting="submitting"
      :error="modalError"
      @close="closeEditInventory"
      @submit="submitEditInventory"
      @storage-place-created="handleStoragePlaceCreated"
    />

    <ConfirmDialog
      :open="!!confirmState"
      :title="confirmState?.title || ''"
      :message="confirmState?.message || ''"
      :confirm-text="confirmState?.confirmText"
      :danger="confirmState?.danger"
      @confirm="resolveConfirm(true)"
      @cancel="resolveConfirm(false)"
    />



    <div v-if="toast" class="toast" :class="`toast-${toast.type}`"
      @mouseenter="pauseToast('hover')" @mouseleave="resumeToast('hover')"
      @focusin="pauseToast('focus')" @focusout="resumeToast('focus')" :role="toast.type === 'error' ? 'alert' : 'status'">
      <CircleX v-if="toast.type === 'error'" :size="18" aria-hidden="true" />
      <Info v-else-if="toast.type === 'info'" :size="18" aria-hidden="true" />
      <CheckCircle2 v-else :size="18" aria-hidden="true" />
      <span>{{ toast.text }}</span>
      <button v-if="toast.actionLabel" class="toast-action-btn" type="button" @click="triggerToastAction">
        {{ toast.actionLabel }}
      </button>
      <button class="toast-close" type="button" aria-label="关闭提示" @click="clearToast"><X :size="16"/></button>
    </div>
  </AppShell>
</template>
