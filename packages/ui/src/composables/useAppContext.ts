import { computed, ref, watch } from "vue";
import {readListPage} from '../utils/list-loading';
import { request } from "../utils/api";
import type {
  PageResult,
  Category,
  Dashboard,
  Family,
  FamilyMember,
  AiStatus,
  IntakeDraft,
  InventoryHistoryItem,
  OcrStatus,
  SessionUser,
  SystemStatus
} from "../types/api";

const loading = ref(true);
const refreshing = ref(false);
const serverOnline = ref(true);
const error = ref("");
const families = ref<Family[]>([]);
const familyMembers = ref<Record<string, FamilyMember[]>>({});
const categories = ref<Category[]>([]);
const dashboard = ref<Dashboard | null>(null);
const inventoryHistory = ref<InventoryHistoryItem[]>([]);
const intakeDrafts = ref<IntakeDraft[]>([]);
const historyPage=ref(1),historyTotal=ref(0);
const intakePage=ref(1),intakeTotal=ref(0),intakeStatusFilter=ref('all'),intakePending=ref(false),intakeError=ref('');
const intakeCounts=ref<{pendingCount:number;actionCount:number;processingCount:number}|null>(null);
const ocrStatus = ref<OcrStatus | null>(null);
const aiStatus = ref<AiStatus | null>(null);
const systemStatus = ref<SystemStatus | null>(null);
const session = ref<SessionUser | null>(null);
const selectedFamilyId = ref("");
const selectedLocationId = ref("");
const selectedStoragePlaceId = ref("");
const inventoryProduct = ref("");
const inventoryUnit = ref("");
const inventoryStock = ref<"" | "low">("");
const dataVersion = ref(0);
const historyPending = ref(false);
const historyLoaded = ref(false);
const historyError = ref("");
let dashboardSequence = 0;
let dashboardController: AbortController | null = null;
let historySequence = 0;
let intakeSequence = 0;
let accountGeneration=0;
watch(selectedFamilyId, () => {
  intakeSequence++;intakeError.value='';intakePending.value=false;
}, {flush:'sync'});

const inventoryPageSize = 20;

const currentFamily = computed(
  () => families.value.find((family) => family.id === selectedFamilyId.value) || families.value[0] || null
);

const currentLocationName = computed(() => {
  if (!selectedLocationId.value) return "全部地点";
  return currentFamily.value?.locations.find((location) => location.id === selectedLocationId.value)?.name || "全部地点";
});

const canManageFamily = computed(() => {
  return session.value?.isAdmin || ["owner", "admin"].includes(currentFamily.value?.role || "");
});

const profileName = computed(() => session.value?.username || "本地用户");
const profileUid = computed(() => session.value?.uid || "local-owner");
const profileRoleLabel = computed(() => (canManageFamily.value ? "管理员" : "普通成员"));

window.addEventListener('family-stock-session-changing',()=>{
  accountGeneration++;
  dashboardController?.abort();dashboardSequence++;historySequence++;intakeSequence++;
  families.value=[];familyMembers.value={};categories.value=[];dashboard.value=null;inventoryHistory.value=[];
  intakeDrafts.value=[];session.value=null;ocrStatus.value=null;aiStatus.value=null;systemStatus.value=null;
  selectedFamilyId.value='';selectedLocationId.value='';selectedStoragePlaceId.value='';
  inventoryProduct.value='';inventoryUnit.value='';inventoryStock.value='';error.value='';loading.value=true;
  historyLoaded.value=false;historyError.value='';
  historyPage.value=1;historyTotal.value=0;intakePage.value=1;intakeTotal.value=0;intakeStatusFilter.value='all';intakeCounts.value=null;intakePending.value=false;intakeError.value='';
});

function notifyDataChanged() {
  dataVersion.value += 1;
}

async function loadSession() {
  const generation=accountGeneration;const data=await request<SessionUser>('session');if(generation===accountGeneration)session.value=data;
}

async function loadFamilies(preferredFamilyId?: string) {
  const generation=accountGeneration;const familyData = await request<Family[]>("families");
  if(generation!==accountGeneration)return;
  families.value = familyData;
  const nextFamilyId =
    preferredFamilyId && familyData.some((family) => family.id === preferredFamilyId)
      ? preferredFamilyId
      : selectedFamilyId.value && familyData.some((family) => family.id === selectedFamilyId.value)
        ? selectedFamilyId.value
        : familyData[0]?.id || "";
  selectedFamilyId.value = nextFamilyId;
}

async function loadCategories() {
  const generation=accountGeneration;const data=await request<Category[]>('categories');if(generation!==accountGeneration)return [];categories.value=data;
  return categories.value;
}

async function loadDashboard(options: { search?: string; showRefreshing?: boolean } = {}) {
  const initialPreferences = dashboard.value?.homePreferences;
  const sequence = ++dashboardSequence;
  dashboardController?.abort();
  dashboardController = new AbortController();
  const familyId = selectedFamilyId.value;
  if (!familyId) {
    dashboard.value = null;
    refreshing.value = false;
    return;
  }

  if (options.showRefreshing !== false) refreshing.value = true;
  try {
    const params = new URLSearchParams({ familyId: selectedFamilyId.value });
    params.set("inventoryLimit", String(inventoryPageSize));
    params.set("inventoryOffset", "0");
    if (options.search) params.set("search", options.search);
    if (selectedLocationId.value) params.set("locationId", selectedLocationId.value);
    if (selectedStoragePlaceId.value) params.set("storagePlaceId", selectedStoragePlaceId.value);
    if(inventoryProduct.value)params.set("productId",inventoryProduct.value);
    if(inventoryUnit.value)params.set("unit",inventoryUnit.value);
    if (inventoryStock.value) params.set("stock", inventoryStock.value);
    const nextDashboard = await request<Dashboard>(`dashboard?${params.toString()}`, { signal: dashboardController.signal });
    if (sequence !== dashboardSequence || familyId !== selectedFamilyId.value) return;
    // A personal layout saved while this refresh was in flight takes precedence.
    if (dashboard.value?.homePreferences && dashboard.value.homePreferences !== initialPreferences) {
      nextDashboard.homePreferences = dashboard.value.homePreferences;
    }
    dashboard.value = nextDashboard;
  } catch (err) {
    if (sequence === dashboardSequence && familyId === selectedFamilyId.value) throw err;
  } finally {
    if (sequence === dashboardSequence) refreshing.value = false;
  }
}

async function loadInventoryHistory(options:{page?:number;q?:string;append?:boolean}={}) {
  const sequence = ++historySequence;
  const familyId = selectedFamilyId.value;
  if (!familyId) { inventoryHistory.value = []; historyPending.value = false; return; }
  historyPending.value = true;
  historyError.value = "";
  try {
    const params = new URLSearchParams({ familyId });
    if (selectedLocationId.value) params.set("locationId", selectedLocationId.value);
    params.set('page',String(options.page??historyPage.value));params.set('pageSize','20');if(options.q)params.set('q',options.q);
    const result = await readListPage<InventoryHistoryItem,PageResult<InventoryHistoryItem>>(page=>{const query=new URLSearchParams(params);query.set('page',String(page));return request<PageResult<InventoryHistoryItem>>(`inventory/history?${query}`);},options.page??historyPage.value,inventoryHistory.value,item=>item.transactionId,options.append);
    if (sequence !== historySequence || familyId !== selectedFamilyId.value) return;
    inventoryHistory.value = result.items;historyPage.value=result.page;historyTotal.value=result.total;
    historyLoaded.value = true;
  } catch (err) {
    if (sequence === historySequence && familyId === selectedFamilyId.value) {
      historyError.value = err instanceof Error ? err.message : "历史物品加载失败";
    }
  } finally { if (sequence === historySequence) historyPending.value = false; }
}

async function loadIntakes(options:{page?:number;status?:string;append?:boolean}={}) {
  const sequence = ++intakeSequence;
  const familyId = selectedFamilyId.value;
  if (!familyId) { intakeDrafts.value = [];intakeTotal.value=0;intakeCounts.value=null;intakeError.value='';intakePending.value=false; return; }
  intakePending.value=true;intakeError.value='';
  try {
    const params=new URLSearchParams({familyId,page:String(options.page??intakePage.value),pageSize:'20',status:options.status??intakeStatusFilter.value});
    type IntakePage=PageResult<IntakeDraft>&{meta:{pendingCount:number;actionCount:number;processingCount:number}};
    const result=await readListPage<IntakeDraft,IntakePage>(page=>{const query=new URLSearchParams(params);query.set('page',String(page));return request<IntakePage>(`intakes?${query}`);},options.page??intakePage.value,intakeDrafts.value,item=>item.id,options.append);
    if(sequence!==intakeSequence||familyId!==selectedFamilyId.value)return;
    intakeDrafts.value=result.items;intakePage.value=result.page;intakeTotal.value=result.total;intakeCounts.value=result.meta;
    if(dashboard.value&&result.meta)dashboard.value.summary.pendingCount=result.meta.pendingCount;
  } catch(err) {
    if(sequence===intakeSequence&&familyId===selectedFamilyId.value){
      intakeError.value=err instanceof Error?err.message:'录入任务加载失败';throw err;
    }
  } finally {if(sequence===intakeSequence)intakePending.value=false;}
}

async function loadOcrStatus() {
  const generation=accountGeneration;const data=await request<OcrStatus>('ocr/status');if(generation===accountGeneration)ocrStatus.value=data;
}

async function loadAiStatus() {
  const generation=accountGeneration;const data=await request<AiStatus>('ai/status');if(generation===accountGeneration)aiStatus.value=data;
}

async function loadSystemStatus() {
  const generation=accountGeneration;const data=await request<SystemStatus>('system');if(generation===accountGeneration)systemStatus.value=data;
}

async function loadFamilyMembers(familyId: string) {
  if (!familyId || !(session.value?.isAdmin || ['owner','admin'].includes(families.value.find(family=>family.id===familyId)?.role||''))) return;
  const generation=accountGeneration;const data=await request<FamilyMember[]>(`families/${familyId}/members`);if(generation!==accountGeneration)return;
  familyMembers.value = {
    ...familyMembers.value,
    [familyId]: data
  };
}

async function refreshProcessingState() {
  if (!selectedFamilyId.value) return;
  await Promise.all([intakePending.value?Promise.resolve():loadIntakes(), loadOcrStatus(), loadAiStatus()]);
}

function clearFamilyScopedState() {
  intakeError.value='';
  inventoryProduct.value="";inventoryUnit.value="";
  selectedLocationId.value = "";
  selectedStoragePlaceId.value = "";
  familyMembers.value = {};
}

export function useAppContext() {
  return {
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
    dataVersion,
    currentFamily,
    currentLocationName,
    canManageFamily,
    profileName,
    profileUid,
    profileRoleLabel,
    inventoryPageSize,
    notifyDataChanged,
    loadSession,
    loadFamilies,
    loadCategories,
    loadDashboard,
    loadInventoryHistory,
    loadIntakes,
    loadOcrStatus,
    loadAiStatus,
    loadSystemStatus,
    loadFamilyMembers,
    refreshProcessingState,
    clearFamilyScopedState
  };
}
