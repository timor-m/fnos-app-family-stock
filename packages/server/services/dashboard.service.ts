import {lowGroups} from "./replenishment.service";
import {locationIds,resolveLocation,legacyPlaceId} from './location-tree.service';
import {homeStats,readHome} from './home.service';
import {maintenanceReminders} from './maintenance.service';
import {assetReminders} from "./asset.service";
import {inventorySelect,hydrateInventory,type InventoryRow} from "./inventory-read.service";
import {listSubscriptions,subscriptionReminders} from "./subscription.service";
import {medicineAvailableStock} from "./medicine-summary.service";
import { getDatabase } from "../database/client";
import { getFamilyRole } from "../utils/access-control";
import type { RequestUser } from "../utils/request-user";

type SummaryRow = {
  productCount: number;
  activeBatchCount: number;
  totalQuantity: number;
  expiringCount: number;
  expiredCount: number;
  lowStockCount: number;
  pendingCount: number;
};

type LowStockRow = {
  productId: string;
  categoryId: string;
  name: string;
  brand: string | null;
  specification: string | null;
  quantity: number;
  unit: string;
  threshold: number;
};

type DashboardOptions = {
  inventoryLimit?: number;
  inventoryOffset?: number;
  search?: string;
  storagePlaceId?: string;
  includeChildren?: boolean;
  stock?: "low";
  productId?: string;
  unit?: string;
};

function clampPageLimit(value: number | undefined) {
  if (!Number.isFinite(value || 0)) return 20;
  return Math.max(1, Math.min(20, Math.floor(value || 20)));
}

function clampPageOffset(value: number | undefined) {
  if (!Number.isFinite(value || 0)) return 0;
  return Math.max(0, Math.floor(value || 0));
}

function matchesInventorySearch(row: InventoryRow & { coverImageUrl: string | null }, search: string) {
  if (!search) return true;
  return [row.name, row.medicineGenericName, row.brand, row.specification, row.categoryName, row.locationName, row.storagePlaceName]
    .filter(Boolean)
    .some((value) => value!.toLowerCase().includes(search));
}

export function getDashboard(user: RequestUser, familyId: string, locationId?: string, options: DashboardOptions = {}) {
  const db = getDatabase();
  const inventoryLimit = clampPageLimit(options.inventoryLimit);
  const inventoryOffset = clampPageOffset(options.inventoryOffset);
  const search = (options.search || "").trim().toLowerCase();
  if (!getFamilyRole(user, familyId)) {
    return {
      summary: {
        productCount: 0,
        activeBatchCount: 0,
        totalQuantity: 0,
        expiringCount: 0,
        expiredCount: 0,
        lowStockCount: 0,
        pendingCount: 0
      },
      subscriptionReminders: [],
      subscriptions: [],
      depletedLowStock: [],
      inventoryGroups: [],
      medicineReview: [],
      warrantyReminders: [],
      maintenanceReminders:[],
      expiring: [],
      lowStock: [],
      recent: [],
      inventory: [],
      inventoryCount: 0,
      inventoryOffset,
      inventoryLimit,
      inventoryHasMore: false,
      locationBatchCounts: {}
    };
  }
  const filters: string[] = [];
  const locationParams: string[] = [familyId];
  const selected=locationId&&options.storagePlaceId?resolveLocation(locationId,options.storagePlaceId):options.storagePlaceId?legacyPlaceId(options.storagePlaceId):locationId;
  if(selected){filters.push('AND b.location_id IN (SELECT value FROM json_each(?))');locationParams.push(JSON.stringify(locationIds(selected,options.includeChildren!==false)));}
  const locationFilter = filters.join(" ");

  const inventoryRows = db.prepare(`${inventorySelect}
    WHERE p.family_id = ? AND p.deleted_at IS NULL AND b.status = 'active' ${locationFilter}
    ORDER BY CASE WHEN b.expiration_date IS NULL THEN 1 ELSE 0 END, b.expiration_date, b.created_at DESC, b.id
  `).all(...locationParams) as InventoryRow[];
  const inventory = hydrateInventory(inventoryRows);
  const searchedInventory = inventory.filter((row) => matchesInventorySearch(row, search));
  const lowStockRows = (db.prepare(`
    SELECT
      p.id AS productId,
      p.category_id AS categoryId,
      p.name,
      p.brand,
      p.specification,
      COALESCE(SUM(CASE WHEN b.status = 'active' THEN b.current_quantity ELSE 0 END), 0) AS quantity,
      p.default_unit AS unit,
      p.low_stock_threshold AS threshold
    FROM products p
    LEFT JOIN inventory_batches b ON b.product_id = p.id
    WHERE p.family_id = ?
      AND p.deleted_at IS NULL
      AND p.low_stock_threshold IS NOT NULL
    GROUP BY p.id
    ORDER BY quantity ASC, p.name
  `).all(familyId) as LowStockRow[]).map(row=>({...row,quantity:row.categoryId==='category-medicine'?medicineAvailableStock(row.productId):row.quantity})).filter(row=>row.quantity<=row.threshold);
  const lowStockGroups = lowGroups(familyId);
  const lowStockIds = new Set(lowStockRows.map((row) => row.productId));
  const listedInventory = options.stock === "low"
    ? searchedInventory.filter((row) => lowStockIds.has(row.productId))
    : searchedInventory;
  const groups=new Map<string,{productId:string;name:string;brand:string|null;specification:string|null;medicineGenericName:string|null;unit:string;quantity:number;batchCount:number;locations:string[];earliestExpiry:string|null;medicine:boolean}>();
  for(const row of listedInventory){
    const key=JSON.stringify([row.productId,row.unit]);
    const group=groups.get(key)||{productId:row.productId,name:row.name,brand:row.brand,specification:row.specification,medicineGenericName:row.medicineGenericName,unit:row.unit,quantity:0,batchCount:0,locations:[],earliestExpiry:null,medicine:row.categoryKey==='medicine'};
    group.quantity=Number((group.quantity+Number(row.quantity)).toFixed(9));group.batchCount++;
    const location=[row.locationName,row.storagePlaceName].filter(Boolean).join(' · ');
    if(!group.locations.includes(location))group.locations.push(location);
    const expiry='managementExpirationDate' in row?row.managementExpirationDate:row.expirationDate;
    if(expiry&&(!group.earliestExpiry||expiry<group.earliestExpiry))group.earliestExpiry=expiry;
    groups.set(key,group);
  }
  const matchingInventory=listedInventory.filter(row=>(!options.productId||row.productId===options.productId)&&(!options.unit||row.unit===options.unit));
  const inventoryPage = matchingInventory.slice(inventoryOffset, inventoryOffset + inventoryLimit);
  const productIds = new Set(inventory.map((row) => row.productId));
  const expiring = inventory.filter(
    (row) => row.daysRemaining !== null && row.daysRemaining >= 0 && row.daysRemaining <= 30
  );
  const expired = inventory.filter((row) => row.daysRemaining !== null && row.daysRemaining < 0);
  const locationCountRows = db.prepare(`
    SELECT b.location_id AS locationId, COUNT(*) AS batchCount
    FROM inventory_batches b
    JOIN products p ON p.id = b.product_id
    WHERE p.family_id = ?
      AND p.deleted_at IS NULL
      AND b.status = 'active'
    GROUP BY b.location_id
  `).all(familyId) as Array<{ locationId: string; batchCount: number }>;
  const locationBatchCounts = Object.fromEntries(
    (db.prepare('SELECT id FROM locations WHERE family_id=?').all(familyId) as Array<{id:string}>).map(node=>{const ids=new Set(locationIds(node.id));return [node.id,locationCountRows.filter(row=>ids.has(row.locationId)).reduce((sum,row)=>sum+Number(row.batchCount),0)];})
  );

  const pendingRow = db.prepare(`
    SELECT COUNT(*) AS pendingCount
    FROM intake_drafts
    WHERE family_id = ?
      AND status IN ('queued', 'ocr_processing', 'rule_parsing', 'ai_processing', 'needs_review', 'failed')
  `).get(familyId) as Pick<SummaryRow, "pendingCount">;

  const summary: SummaryRow = {
    productCount: productIds.size,
    activeBatchCount: inventory.length,
    totalQuantity: inventory.reduce((total, row) => total + Number(row.quantity), 0),
    expiringCount: expiring.length,
    expiredCount: expired.length,
    lowStockCount: lowStockRows.length + lowStockGroups.length,
    pendingCount: Number(pendingRow.pendingCount)
  };

  return {
    summary,
    homePreferences:readHome(user,familyId),
    homeStats:homeStats(inventory),
    warrantyReminders:assetReminders(user,familyId,locationId),
    maintenanceReminders:maintenanceReminders(user,familyId,locationId),
    subscriptions:listSubscriptions(user,familyId).filter(item=>item.status==='active'),
    subscriptionReminders:subscriptionReminders([familyId]),
    medicineReview: inventory.filter(row=>'medicine' in row && (!row.medicine.configured || row.medicine.unknownCount>0 || row.medicine.unknownExpiryCount>0)),
    expiring: [...expired, ...expiring].sort((a, b) => a.daysRemaining! - b.daysRemaining!),
    depletedLowStock: options.stock === "low" && !locationId && !options.storagePlaceId
      ? lowStockRows.filter(row => !productIds.has(row.productId) && [row.name, row.brand, row.specification].some(value => value?.toLowerCase().includes(search)))
      : [],
    lowStockGroups,
    lowStock: lowStockRows.slice(0, 8).map((row) => ({
      ...row,
      quantity: Number(row.quantity),
      threshold: Number(row.threshold)
    })),
    recent: [...inventory]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 8),
    inventory: inventoryPage,
    inventoryGroups:[...groups.values()],
    inventoryCount: matchingInventory.length,
    inventoryOffset,
    inventoryLimit,
    inventoryHasMore: inventoryOffset + inventoryPage.length < matchingInventory.length,
    locationBatchCounts
  };
}
