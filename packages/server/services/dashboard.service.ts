import {listSubscriptions,subscriptionReminders} from "./subscription.service";
import {getMedicineSummary,medicineAvailableStock} from "./medicine-summary.service";
import { getDatabase } from "../database/client";
import { getFamilyRole } from "../utils/access-control";
import type { RequestUser } from "../utils/request-user";
import { getAppConfig } from "../utils/runtime-config";

type SummaryRow = {
  productCount: number;
  activeBatchCount: number;
  totalQuantity: number;
  expiringCount: number;
  expiredCount: number;
  lowStockCount: number;
  pendingCount: number;
};

type InventoryRow = {
  batchId: string;
  productId: string;
  name: string;
  medicineGenericName: string | null;
  brand: string | null;
  specification: string | null;
  ingredients: string | null;
  coverImageId: string | null;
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
  const gatewayPrefix = getAppConfig().gatewayPrefix.replace(/\/$/, "");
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
  if (locationId) {
    filters.push("AND b.location_id = ?");
    locationParams.push(locationId);
  }
  if (options.storagePlaceId) {
    filters.push("AND b.storage_place_id = ?");
    locationParams.push(options.storagePlaceId);
  }
  const locationFilter = filters.join(" ");

  const inventoryRows = db.prepare(`
    SELECT
      b.id AS batchId,
      p.id AS productId,
      p.name,
      CASE WHEN c.system_key='medicine' THEN (SELECT json_extract(mp.data_json, '$.genericName') FROM medicine_profiles mp WHERE mp.product_id=p.id) ELSE NULL END AS medicineGenericName,
      p.brand,
      p.specification,
      p.ingredients,
      p.cover_image_id AS coverImageId,
      c.name AS categoryName,
      c.system_key AS categoryKey,
      c.id AS categoryId,
      b.current_quantity AS quantity,
      b.unit,
      l.id AS locationId,
      l.name AS locationName,
      sp.id AS storagePlaceId,
      sp.name AS storagePlaceName,
      b.purchased_at AS purchasedAt,
      b.production_date AS productionDate,
      b.shelf_life_value AS shelfLifeValue,
      b.shelf_life_unit AS shelfLifeUnit,
      b.expiration_date AS expirationDate,
      b.unit_price AS unitPrice,
      b.channel,
      p.low_stock_threshold AS lowStockThreshold,
      CASE
        WHEN b.expiration_date IS NULL THEN NULL
        ELSE CAST(julianday(date(b.expiration_date)) - julianday(date('now', 'localtime')) AS INTEGER)
      END AS daysRemaining,
      entry_tx.operator_user_id AS stockedByUserId,
      entry_user.display_name AS stockedByName,
      entry_tx.occurred_at AS stockedAt,
      b.created_at AS createdAt
    FROM inventory_batches b
    JOIN products p ON p.id = b.product_id
    JOIN category_templates c ON c.id = p.category_id
    JOIN locations l ON l.id = b.location_id
    LEFT JOIN storage_places sp ON sp.id = b.storage_place_id
    LEFT JOIN inventory_transactions entry_tx
      ON entry_tx.id = (
        SELECT it.id
        FROM inventory_transactions it
        WHERE it.batch_id = b.id
          AND it.transaction_type IN ('stock_in', 'transfer_in')
        ORDER BY it.occurred_at
        LIMIT 1
      )
    LEFT JOIN users entry_user ON entry_user.id = entry_tx.operator_user_id
    WHERE p.family_id = ?
      AND p.deleted_at IS NULL
      AND b.status = 'active'
      ${locationFilter}
    ORDER BY
      CASE WHEN b.expiration_date IS NULL THEN 1 ELSE 0 END,
      b.expiration_date,
      b.created_at DESC
  `).all(...locationParams) as InventoryRow[];

  const inventory = inventoryRows.map((row) => {
    const result={...row,coverImageUrl:row.coverImageId ? `${gatewayPrefix}/api/media/${row.coverImageId}?variant=thumb` : null};
    if(row.categoryKey!=='medicine')return result;
    const medicine=getMedicineSummary(row.batchId,row.expirationDate);
    const managementExpirationDate=medicine.configured?medicine.earliestExpiry:row.expirationDate;
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
    return {...result,medicine,managementExpirationDate,daysRemaining:managementExpirationDate?Math.round((Date.parse(managementExpirationDate)-Date.parse(today))/86400000):null};
  });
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
    locationCountRows.map((row) => [row.locationId, Number(row.batchCount)])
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
    lowStockCount: lowStockRows.length,
    pendingCount: Number(pendingRow.pendingCount)
  };

  return {
    summary,
    subscriptions:listSubscriptions(user,familyId).filter(item=>item.status==='active'),
    subscriptionReminders:subscriptionReminders([familyId]),
    medicineReview: inventory.filter(row=>'medicine' in row && (!row.medicine.configured || row.medicine.unknownCount>0 || row.medicine.unknownExpiryCount>0)),
    expiring: [...expired, ...expiring].sort((a, b) => a.daysRemaining! - b.daysRemaining!),
    depletedLowStock: options.stock === "low" && !locationId && !options.storagePlaceId
      ? lowStockRows.filter(row => !productIds.has(row.productId) && [row.name, row.brand, row.specification].some(value => value?.toLowerCase().includes(search)))
      : [],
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
