import {locationPathSql} from './location-tree.service';
import {getAssetSummary} from "./asset.service";
import {getAppConfig} from "../utils/runtime-config";
import {getMedicineSummary} from "./medicine-summary.service";

export type InventoryRow = {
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
  trackingMode: 'stock' | 'record';
  lowStockThreshold: number | null;
  daysRemaining: number | null;
  stockedByUserId: string | null;
  stockedByName: string | null;
  stockedAt: string | null;
  createdAt: string;
};

export const inventorySelect = `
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
      ${locationPathSql('l')} AS locationName,
      NULL AS storagePlaceId,
      NULL AS storagePlaceName,
      b.purchased_at AS purchasedAt,
      b.production_date AS productionDate,
      b.shelf_life_value AS shelfLifeValue,
      b.shelf_life_unit AS shelfLifeUnit,
      b.expiration_date AS expirationDate,
      b.unit_price AS unitPrice,
      b.channel,
      p.tracking_mode AS trackingMode,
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
`;

export function hydrateInventory(rows:InventoryRow[]) {
  const gatewayPrefix=getAppConfig().gatewayPrefix.replace(/\/$/, "");
  return rows.map((row) => {
    const result={...row,asset:getAssetSummary(row.batchId),coverImageUrl:row.coverImageId ? `${gatewayPrefix}/api/media/${row.coverImageId}?variant=thumb` : null};
    if(row.categoryKey!=='medicine')return result;
    const medicine=getMedicineSummary(row.batchId,row.expirationDate);
    const managementExpirationDate=medicine.configured?medicine.earliestExpiry:row.expirationDate;
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
    return {...result,medicine,managementExpirationDate,daysRemaining:managementExpirationDate?Math.round((Date.parse(managementExpirationDate)-Date.parse(today))/86400000):null};
  });
}
