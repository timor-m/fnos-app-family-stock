import type {FamilyDocument} from '../../../shared/documents';
import type {HomePreferences,HomeStats} from '../../../shared/home';
import type {MaintenanceReminder} from '../../../shared/assets';
import type {AssetSummary,WarrantyReminder} from "../../../shared/assets";
import type {WardrobeItem} from '../../../shared/wardrobe';
import type {MedicineSummary} from "../../../shared/medicine";
export type PageResult<T> = {items:T[];total:number;page:number;pageSize:number};
export type AssetEntry = {kind:'physical';item:InventoryItem|InventoryGroup;key:string}|{kind:'subscription';item:Subscription;key:string}|{kind:'depleted';item:LowStockItem;key:string};
export type AssetSort = 'date-asc'|'date-desc'|'name-asc'|'name-desc'|'created-asc'|'created-desc';
export type ExpirySort = Exclude<AssetSort,'created-asc'|'created-desc'>;
export type AssetPage = PageResult<AssetEntry> & {physicalCount:number;subscriptionCount:number};
export type StoragePlace = {
  id: string;
  name: string;
  hasPhoto?: boolean;
  photoVersion?: number;
};

export type Location = {
  parentId?: string | null;
  nodeName?: string;
  hasPhoto?: boolean;
  photoVersion?: number;
  id: string;
  name: string;
  kind: string;
  isDefault: boolean;
  storagePlaces: StoragePlace[];
};

export type Family = {
  legacyStoragePlaceIds?: Record<string,string>;
  id: string;
  name: string;
  role: string;
  memberCount: number;
  locations: Location[];
};

export type FamilyMember = {
  userId: string;
  displayName: string;
  role: "owner" | "admin" | "member";
  joinedAt: string;
};

export type Category = {
  id: string;
  key: string;
  name: string;
  icon: string;
  fields: {
    enabled: string[];
    required: string[];
    defaultUnit: string;
    expirationEnabled: boolean;
  };
};

export type InventoryItem = {
  trackingMode?:'stock'|'record';
  asset?:AssetSummary|null;
  medicineGenericName?:string|null;
  medicine?:MedicineSummary;
  managementExpirationDate?:string|null;
  batchId: string;
  productId: string;
  name: string;
  brand: string | null;
  specification: string | null;
  ingredients: string | null;
  coverImageId: string | null;
  coverImageUrl: string | null;
  categoryName: string;
  categoryKey: string;
  categoryId: string;
  quantity: number;
  unit: string;
  locationId: string;
  locationName: string;
  storagePlaceId: string | null;
  storagePlaceName: string | null;
  purchasedAt: string | null;
  productionDate: string | null;
  shelfLifeValue: number | null;
  shelfLifeUnit: string | null;
  expirationDate: string | null;
  unitPrice: number | null;
  channel: string | null;
  lowStockThreshold: number | null;
  daysRemaining: number | null;
  stockedByUserId: string | null;
  stockedByName: string | null;
  stockedAt: string | null;
  createdAt: string;
};

export type InventoryHistoryItem = {
  transactionId: string;
  transactionType: "consume" | "discard" | "transfer_out" | "adjust";
  initialQuantity: number;
  unit: string;
  reason: string | null;
  finalizedAt: string;
  operatorUserId: string;
  operatorName: string | null;
  batchId: string;
  batchStatus: "depleted" | "discarded";
  currentQuantity: number;
  lowStockThreshold?: number | null;
  productId: string;
  name: string;
  brand: string | null;
  categoryName: string;
  categoryKey: string;
  fromLocationId: string | null;
  fromLocationName: string | null;
  toLocationId: string | null;
  toLocationName: string | null;
  expirationDate: string | null;
  unitPrice: number | null;
  channel: string | null;
};

export type LowStockItem = {
  productId: string;
  categoryId?: string;
  name: string;
  brand: string | null;
  specification?: string | null;
  quantity: number;
  unit: string;
  threshold: number;
};

export type InventoryGroup={trackingMode?:'stock'|'record';coverImageId?:string|null;coverImageUrl?:string|null;lowStockThreshold?:number|null;unitPrice?:number|null;channel?:string|null;completeProduct?:boolean;categoryId?:string;locationId?:string|null;storagePlaceId?:string|null;earliestWarranty?:string|null;deviceCount?:number;inUseCount?:number;idleCount?:number;productId:string;name:string;brand:string|null;specification:string|null;medicineGenericName:string|null;unit:string;quantity:number;batchCount:number;locations:string[];earliestExpiry:string|null;medicine:boolean};
export type AssetType = 'all' | 'physical' | 'subscription';
export type Subscription = {
  categoryKey?: string;
  autoRenew?: boolean;
  reminderDays?: number | null;
  isTrial?: boolean;
  trialEndsOn?: string | null;
  id: string;
  familyId: string;
  name: string;
  amountCents: number;
  currency: string;
  cycle: string;
  nextPaymentDate: string | null;
  renewalDate?: string | null;
  platformUrl: string;
  cancelUrl: string;
  notes: string;
  status: string;
  hasLogo: boolean;
  logoVersion: string;
  version: number;
};
export type Dashboard = {
  homePreferences?:HomePreferences;
  homeStats?:HomeStats;
  warrantyReminders?:WarrantyReminder[];
  maintenanceReminders?:MaintenanceReminder[];
  subscriptions?: Subscription[];
  subscriptionReminders?:Array<{id:string;name:string;amountCents:number;currency:string;nextPaymentDate:string;daysRemaining:number;isTrial?:boolean;autoRenew?:boolean;categoryKey?:string}>;
  depletedLowStock?: LowStockItem[];
  inventoryGroups?:InventoryGroup[];
  medicineReview?: InventoryItem[];
  summary: {
    productCount: number;
    activeBatchCount: number;
    totalQuantity: number;
    expiringCount: number;
    expiredCount: number;
    lowStockCount: number;
    pendingCount: number;
  };
  expiring: InventoryItem[];
  lowStockGroups?: Array<{groupId:string;name:string;quantity:number;unit:string;threshold:number}>;
  lowStock: LowStockItem[];
  recent: InventoryItem[];
  inventory: InventoryItem[];
  inventoryCount: number;
  inventoryOffset: number;
  inventoryLimit: number;
  inventoryHasMore: boolean;
  locationBatchCounts: Record<string, number>;
};

export type IntakeDraft = {
  id: string;
  categoryName: string | null;
  status: string;
  processingStage: string | null;
  userValues: Record<string, unknown>;
  imageCount: number;
  completedJobCount: number;
  failedJobCount: number;
  updatedAt: string;
};

export type OcrInstallSettings = {
  pipMirror: string;
  customPipIndexUrl: string;
  resolvedPipIndexUrl: string;
  editable: boolean;
  mirrors: Array<{key: string; label: string; indexUrl: string}>;
};

export type OcrStatus = {
  worker: {
    state: string;
    ready: boolean;
    running: boolean;
    checkedAt?: string | null;
    engine: string | null;
    modelVersion: string | null;
    rapidocrVersion?: string | null;
    openvinoVersion?: string | null;
    runtimeVersion?: string | null;
    pythonVersion?: string | null;
    errorCode?: string | null;
    errorMessage: string | null;
    pythonBin?: string;
    workerScript?: string;
  };
  queue: {
    queued: number;
    processing: number;
    failed: number;
    runnerStarted?: boolean;
  };
  installer?: {
    state: "idle" | "installing" | "succeeded" | "failed";
    running: boolean;
    startedAt: string | null;
    finishedAt: string | null;
    exitCode: number | null;
    errorMessage: string | null;
    logTail: string[];
    stage?: string;
    logPath?: string;
    installSupported?: boolean;
    setupScript: string;
    venvDir: string;
  };
};

export type SessionUser = {
  authMode?: 'local'|'gateway'|'development';
  mustChangePassword?: boolean;
  authenticated: boolean;
  uid: string | null;
  username: string | null;
  isAdmin: boolean;
};

export type AiStatus = {
  settings: {
    enabled: boolean;
    provider: string;
    model: string;
    apiKeyConfigured: boolean;
  };
  queue: {
    queued: number;
    processing: number;
    failed: number;
    runnerStarted: boolean;
  };
};

export type SystemStatus = {
  appName: string;
  appTitle: string;
  accessMode: "gateway" | "port";
  gatewayPrefix: string;
  appPort: number | null;
  runtime: string;
  nodeVersion: string;
  nodePlatform: string;
  nodeArch: string;
  processUptimeSec: number;
  database: {
    path: string;
    exists: boolean;
    initialized: boolean;
    schemaVersion: number;
  };
  ai: {
    enabled: boolean;
    provider: string;
    configured: boolean;
    model: string;
  };
};

export type GlobalSearchSelection={kind:'physical';item:InventoryItem}|{kind:'subscription';item:Subscription}|{kind:'wardrobe';item:WardrobeItem}|{kind:'documents';item:FamilyDocument};
export type GlobalSearchResults={physical:AssetPage;subscriptions:PageResult<Subscription>;wardrobe:PageResult<WardrobeItem&{profileName:string}>;documents:PageResult<FamilyDocument>};
