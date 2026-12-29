import {joinOnStockIn} from "./replenishment.service";
import {resolveLocation,locationPathSql} from './location-tree.service';
import {recordRecycleEvent} from './trash.service';
import {initializeStockAsset,parseAssetInput} from "./asset.service";
import type {AssetInput} from "../../shared/assets";
import {pageWindow} from "../utils/pagination";
import {parseMedicineProfile} from "./medicine-profile";
import {isMedicineDate,type MedicineProfile} from "../../shared/medicine";
import { createError } from "h3";
import { getDatabase } from "../database/client";
import { getFamilyRole } from "../utils/access-control";
import { createId } from "../utils/identifier";
import type { RequestUser } from "../utils/request-user";

export type ManualStockInInput = {
  replenishment?: unknown;
  restockMode?: "auto" | "separate";
  targetBatchId?: string | null;
  updateThreshold?: boolean;
  asset?: AssetInput;
  medicine?: MedicineProfile;
  medicineBatchNumber?: string | null;
  productId?: string | null;
  familyId: string;
  locationId: string;
  storagePlaceId?: string | null;
  categoryId: string;
  name: string;
  brand?: string | null;
  barcode?: string | null;
  specification?: string | null;
  ingredients?: string | null;
  quantity: number;
  unit: string;
  purchasedAt?: string | null;
  productionDate?: string | null;
  shelfLifeValue?: number | null;
  shelfLifeUnit?: "day" | "month" | "year" | null;
  expirationDate?: string | null;
  unitPrice?: number | null;
  channel?: string | null;
  trackingMode?: 'stock' | 'record';
  lowStockThreshold?: number | null;
  coverImageId?: string | null;
};

export type InventoryBatchUpdateInput = {
  locationId?: string;
  updateProduct?: boolean;
  categoryId: string;
  storagePlaceId?: string | null;
  name: string;
  brand?: string | null;
  specification?: string | null;
  ingredients?: string | null;
  unit: string;
  purchasedAt?: string | null;
  productionDate?: string | null;
  shelfLifeValue?: number | null;
  shelfLifeUnit?: "day" | "month" | "year" | null;
  expirationDate?: string | null;
  unitPrice?: number | null;
  channel?: string | null;
  trackingMode?: 'stock' | 'record';
  lowStockThreshold?: number | null;
};

export type StockOperationInput =
  | {
      operationType: "consume" | "discard";
      quantity: number;
      reason: string | null;
    }
  | {
      operationType: "transfer";
      quantity: number;
      toLocationId: string;
      toStoragePlaceId?: string | null;
      reason: string | null;
    }
  | {
      operationType: "adjust";
      targetQuantity: number;
      reason: string;
    };

type BatchOperationRow = {
  batchId: string;
  productId: string;
  familyId: string;
  locationId: string;
  storagePlaceId: string | null;
  currentQuantity: number;
  unit: string;
  purchasedAt: string | null;
  productionDate: string | null;
  shelfLifeValue: number | null;
  shelfLifeUnit: string | null;
  expirationDate: string | null;
  unitPrice: number | null;
  channel: string | null;
  status: string;
};

type InventoryHistoryRow = {
  transactionId: string;
  transactionType: string;
  initialQuantity: number;
  unit: string;
  reason: string | null;
  finalizedAt: string;
  operatorUserId: string;
  operatorName: string | null;
  batchId: string;
  batchStatus: string;
  currentQuantity: number;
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

function optionalText(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed || null;
}

function trackingMode(value:unknown,categoryId:string):'stock'|'record'|undefined {
  if(value===undefined)return categoryId==='category-medicine'?'stock':undefined;
  if(value!=='stock'&&value!=='record')throw createError({statusCode:400,statusMessage:'记录方式无效'});
  if(value==='record'&&categoryId==='category-medicine')throw createError({statusCode:400,statusMessage:'药品请使用消耗与包装管理'});
  return value;
}

function validateDate(value: string | null, fieldName: string) {
  if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: `${fieldName}格式无效`
    });
  }
}

export function parseManualStockInInput(body: Record<string, unknown>): ManualStockInInput {
  const name = optionalText(body.name);
  const familyId = optionalText(body.familyId);
  const locationId = optionalText(body.locationId);
  const categoryId = optionalText(body.categoryId);
  const unit = optionalText(body.unit);
  const quantity = Number(body.quantity);
  const unitPrice = body.unitPrice === "" || body.unitPrice === null || body.unitPrice === undefined
    ? null
    : Number(body.unitPrice);
  const lowStockThreshold =
    body.lowStockThreshold === "" || body.lowStockThreshold === null || body.lowStockThreshold === undefined
      ? null
      : Number(body.lowStockThreshold);
  const purchasedAt = optionalText(body.purchasedAt);
  const productionDate = optionalText(body.productionDate);
  const expirationDate = optionalText(body.expirationDate);
  const shelfLifeValue =
    body.shelfLifeValue === "" || body.shelfLifeValue === null || body.shelfLifeValue === undefined
      ? null
      : Number(body.shelfLifeValue);
  const shelfLifeUnit = optionalText(body.shelfLifeUnit);

  if (!name || !familyId || !locationId || !categoryId || !unit) {
    throw createError({
      statusCode: 400,
      statusMessage: "商品名称、家庭、地点、品类和单位不能为空"
    });
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: "入库数量必须大于 0"
    });
  }

  if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
    throw createError({
      statusCode: 400,
      statusMessage: "商品价格格式无效"
    });
  }

  if (lowStockThreshold !== null && (!Number.isFinite(lowStockThreshold) || lowStockThreshold < 0)) {
    throw createError({
      statusCode: 400,
      statusMessage: "低库存阈值格式无效"
    });
  }

  validateDate(purchasedAt, "购买日期");
  validateDate(productionDate, "生产日期");
  validateDate(expirationDate, "到期日期");
  if(categoryId === "category-medicine" && expirationDate && !isMedicineDate(expirationDate)) throw createError({statusCode:400,statusMessage:"药品有效期不是有效的日历日期"});
  if (shelfLifeValue !== null && (!Number.isInteger(shelfLifeValue) || shelfLifeValue <= 0)) {
    throw createError({
      statusCode: 400,
      statusMessage: "保质期数值格式无效"
    });
  }
  if (shelfLifeValue !== null && !["day", "month", "year"].includes(shelfLifeUnit || "")) {
    throw createError({
      statusCode: 400,
      statusMessage: "保质期单位无效"
    });
  }

  return {
    ...(body.replenishment != null ? {replenishment:body.replenishment} : {}),
    restockMode: body.restockMode === "auto" || body.restockMode === "separate" ? body.restockMode : undefined,
    targetBatchId: optionalText(body.targetBatchId),
    updateThreshold: body.updateThreshold === true && body.lowStockThreshold !== undefined,
    asset: parseAssetInput(body.asset),
    medicine: categoryId === "category-medicine" && body.medicine !== undefined ? parseMedicineProfile(body.medicine) : undefined,
    medicineBatchNumber: categoryId === "category-medicine" ? optionalText(body.medicineBatchNumber)?.slice(0,200) : null,
    productId: optionalText(body.productId),
    familyId,
    locationId,
    storagePlaceId: optionalText(body.storagePlaceId),
    categoryId,
    name,
    brand: optionalText(body.brand),
    barcode: optionalText(body.barcode),
    specification: optionalText(body.specification),
    ingredients: optionalText(body.ingredients),
    quantity,
    unit,
    purchasedAt,
    productionDate,
    shelfLifeValue,
    shelfLifeUnit: shelfLifeUnit as "day" | "month" | "year" | null,
    expirationDate,
    unitPrice,
    channel: optionalText(body.channel),
    trackingMode:trackingMode(body.trackingMode,categoryId),
    lowStockThreshold,
    coverImageId: optionalText(body.coverImageId)
  };
}

export function parseInventoryBatchUpdateInput(body: Record<string, unknown>): InventoryBatchUpdateInput {
  const name = optionalText(body.name);
  const categoryId = optionalText(body.categoryId);
  const unit = optionalText(body.unit);
  const unitPrice = body.unitPrice === "" || body.unitPrice === null || body.unitPrice === undefined
    ? null
    : Number(body.unitPrice);
  const lowStockThreshold =
    body.lowStockThreshold === "" || body.lowStockThreshold === null || body.lowStockThreshold === undefined
      ? null
      : Number(body.lowStockThreshold);
  const purchasedAt = optionalText(body.purchasedAt);
  const productionDate = optionalText(body.productionDate);
  const expirationDate = optionalText(body.expirationDate);
  const shelfLifeValue =
    body.shelfLifeValue === "" || body.shelfLifeValue === null || body.shelfLifeValue === undefined
      ? null
      : Number(body.shelfLifeValue);
  const shelfLifeUnit = optionalText(body.shelfLifeUnit);

  if (!name || !categoryId || !unit) {
    throw createError({
      statusCode: 400,
      statusMessage: "商品名称、品类和单位不能为空"
    });
  }

  if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
    throw createError({
      statusCode: 400,
      statusMessage: "商品价格格式无效"
    });
  }

  if (lowStockThreshold !== null && (!Number.isFinite(lowStockThreshold) || lowStockThreshold < 0)) {
    throw createError({
      statusCode: 400,
      statusMessage: "低库存阈值格式无效"
    });
  }

  validateDate(purchasedAt, "购买日期");
  validateDate(productionDate, "生产日期");
  validateDate(expirationDate, "到期日期");
  if(categoryId === "category-medicine" && expirationDate && !isMedicineDate(expirationDate)) throw createError({statusCode:400,statusMessage:"药品有效期不是有效的日历日期"});
  if (shelfLifeValue !== null && (!Number.isInteger(shelfLifeValue) || shelfLifeValue <= 0)) {
    throw createError({
      statusCode: 400,
      statusMessage: "保质期数值格式无效"
    });
  }
  if (shelfLifeValue !== null && !["day", "month", "year"].includes(shelfLifeUnit || "")) {
    throw createError({
      statusCode: 400,
      statusMessage: "保质期单位无效"
    });
  }

  return {
    updateProduct:body.updateProduct!==false,
    categoryId,
    locationId: optionalText(body.locationId) || undefined,
    storagePlaceId: optionalText(body.storagePlaceId),
    name,
    brand: optionalText(body.brand),
    specification: optionalText(body.specification),
    ingredients: optionalText(body.ingredients),
    unit,
    purchasedAt,
    productionDate,
    shelfLifeValue,
    shelfLifeUnit: shelfLifeUnit as "day" | "month" | "year" | null,
    expirationDate,
    unitPrice,
    channel: optionalText(body.channel),
    trackingMode:trackingMode(body.trackingMode,categoryId),
    lowStockThreshold
  };
}

export function createManualStockIn(
  input: ManualStockInInput,
  user: RequestUser,
  options: { manageTransaction?: boolean } = {}
) {
  const db = getDatabase();
  input={...input,locationId:resolveLocation(input.locationId,input.storagePlaceId),storagePlaceId:null};
  const manageTransaction = options.manageTransaction !== false;
  const location = db.prepare(`
    SELECT 1
    FROM locations
    WHERE id = ? AND family_id = ?
  `).get(input.locationId, input.familyId);
  const category = db.prepare("SELECT 1 FROM category_templates WHERE id = ?").get(input.categoryId);

  if (!getFamilyRole(user, input.familyId) || !location || !category) {
    throw createError({
      statusCode: 404,
      statusMessage: "家庭、地点或品类不存在"
    });
  }

  let existingProductId: string | null = null;
  if (input.productId) {
    const existing = db.prepare(`
      SELECT id
      FROM products
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL
    `).get(input.productId, input.familyId) as { id: string } | undefined;
    if (!existing && (input.barcode || input.restockMode)) throw createError({statusCode:404,statusMessage:"该商品已不可用"});
    if (existing) {
      existingProductId = existing.id;
    }
  } else if (input.barcode) {
    const existingByBarcode = db.prepare(`
      SELECT id
      FROM products
      WHERE family_id = ? AND barcode = ? AND deleted_at IS NULL
    `).get(input.familyId, input.barcode) as { id: string } | undefined;
    if (existingByBarcode) {
      existingProductId = existingByBarcode.id;
    }
  }

  if (existingProductId && input.categoryId !== 'category-medicine' && db.prepare('SELECT 1 FROM medicine_lots l JOIN inventory_batches b ON b.id=l.batch_id WHERE b.product_id=?').get(existingProductId)) {
    throw createError({statusCode:409,statusMessage:'此商品已有药品生命周期记录，补货时不能改变品类'});
  }
  if(existingProductId && input.categoryId==='category-medicine' && db.prepare('SELECT 1 FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id WHERE b.product_id=? AND a.managed=1').get(existingProductId)) throw createError({statusCode:409,statusMessage:'已有单件设备档案，不能直接改为药品管理'});
  const productId = existingProductId || createId("product");
  let batchId = createId("batch");
  let merged = false;
  const hasAsset = input.asset && (input.asset.managed || Object.entries(input.asset).some(
    ([key,value]) => !["managed","status"].includes(key) && Boolean(value)
  ));
  const transactionId = createId("txn");

  if (manageTransaction) {
    db.exec("BEGIN IMMEDIATE");
  }
  try {
    if (existingProductId) {
      const existing=db.prepare("SELECT category_id,name,barcode FROM products WHERE id=? AND family_id=? AND deleted_at IS NULL").get(productId,input.familyId);
      if (!existing || existing.category_id!==input.categoryId || (input.barcode && (existing.barcode!==input.barcode || existing.name!==input.name))) {
        throw createError({statusCode:409,statusMessage:"商品信息不一致，请查询条码并选择同款补货"});
      }
      if (input.updateThreshold) {
        db.prepare("UPDATE products SET low_stock_threshold=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(input.lowStockThreshold ?? null, productId);
      }
      if(input.coverImageId) db.prepare("UPDATE products SET cover_image_id=? WHERE id=? AND cover_image_id IS NULL").run(input.coverImageId,productId);
    } else {
      db.prepare(`
        INSERT INTO products (
          id, family_id, category_id, name, brand, barcode,
          specification, ingredients, default_unit, low_stock_threshold, cover_image_id, tracking_mode
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        productId,
        input.familyId,
        input.categoryId,
        input.name,
        input.brand ?? null,
        input.barcode ?? null,
        input.specification ?? null,
        input.ingredients ?? null,
        input.unit,
        input.trackingMode==='record'?null:input.lowStockThreshold ?? null,
        input.coverImageId ?? null,
        input.trackingMode ?? 'stock'
      );
    }

    // Match under the write lock. A card for a specific batch must never update a sibling.
    if (existingProductId && input.productId && input.restockMode === "auto" &&
        input.categoryId !== "category-medicine" && !hasAsset) {
      const match = db.prepare(`
        SELECT b.id FROM inventory_batches b
        WHERE b.product_id=? AND b.location_id=? AND b.unit=? AND b.status='active' AND b.current_quantity>0
          AND b.expiration_date IS ? AND b.production_date IS ? AND b.shelf_life_value IS ? AND b.shelf_life_unit IS ?
          AND b.unit_price IS ? AND b.channel IS ?
          AND (b.purchased_at IS ? OR (b.unit_price IS NULL AND ? IS NULL))
          AND (? IS NULL OR b.id=?)
          AND NOT EXISTS (SELECT 1 FROM inventory_assets a WHERE a.batch_id=b.id)
        ORDER BY b.rowid DESC LIMIT 1
      `).get(productId,input.locationId,input.unit,input.expirationDate ?? null,input.productionDate ?? null,
        input.shelfLifeValue ?? null,input.shelfLifeUnit ?? null,input.unitPrice ?? null,input.channel ?? null,
        input.purchasedAt ?? null,input.purchasedAt ?? null,input.targetBatchId ?? null,input.targetBatchId ?? null);
      if (match) {
        batchId = String(match.id);
        db.prepare("UPDATE inventory_batches SET current_quantity=ROUND(current_quantity+?,9),updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(input.quantity,batchId);
        merged = true;
      }
    }

    if (!merged) db.prepare(`
      INSERT INTO inventory_batches (
        id, product_id, location_id, current_quantity, unit,
        purchased_at, production_date, shelf_life_value, shelf_life_unit,
        expiration_date, unit_price, channel
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      batchId,
      productId,
      input.locationId,
      input.quantity,
      input.unit,
      input.purchasedAt ?? null,
      input.productionDate ?? null,
      input.shelfLifeValue ?? null,
      input.shelfLifeUnit ?? null,
      input.expirationDate ?? null,
      input.unitPrice ?? null,
      input.channel ?? null
    );

    db.prepare(`
      INSERT INTO inventory_transactions (
        id, family_id, product_id, batch_id, transaction_type,
        quantity, unit, to_location_id, operator_user_id
      )
      VALUES (?, ?, ?, ?, 'stock_in', ?, ?, ?, ?)
    `).run(
      transactionId,
      input.familyId,
      productId,
      batchId,
      input.quantity,
      input.unit,
      input.locationId,
      user.id
    );
    if (input.categoryId === 'category-medicine') {
      db.prepare('UPDATE inventory_batches SET medicine_batch_number=? WHERE id=?').run(input.medicineBatchNumber||null,batchId);
      if (input.medicine && Object.values(input.medicine).some(Boolean)) {
        const existing=db.prepare('SELECT data_json AS json FROM medicine_profiles WHERE product_id=?').get(productId) as {json:string}|undefined;
        const profile={...JSON.parse(existing?.json||'{}'),...Object.fromEntries(Object.entries(input.medicine).filter(([,value])=>value!==''))};
        db.prepare('INSERT INTO medicine_profiles(product_id,data_json) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET data_json=excluded.data_json').run(productId,JSON.stringify(profile));
      }
    }
    if (input.asset && hasAsset) initializeStockAsset(user,batchId,input.asset);
    if (input.replenishment != null) joinOnStockIn(input.familyId, productId, input.unit, input.replenishment);
    if (manageTransaction) {
      db.exec("COMMIT");
    }
  } catch (error) {
    if (manageTransaction) {
      db.exec("ROLLBACK");
    }
    throw error;
  }

  return {
    productId,
    batchId,
    transactionId,
    ...(input.restockMode ? {merged} : {})
  };
}

export function updateInventoryBatchInfo(batchId: string, input: InventoryBatchUpdateInput, user: RequestUser) {
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");

  try {
    const batch = db.prepare(`
      SELECT
        b.id AS batchId,
        b.product_id AS productId,
        b.location_id AS locationId,
        p.family_id AS familyId,
        b.status
      FROM inventory_batches b
      JOIN products p ON p.id = b.product_id
      JOIN family_members fm
        ON fm.family_id = p.family_id AND fm.user_id = ?
      WHERE b.id = ?
        AND p.deleted_at IS NULL
    `).get(user.id, batchId) as { batchId: string; productId: string; locationId: string; familyId: string; status: string } | undefined;

    if (!batch) {
      throw createError({
        statusCode: 404,
        statusMessage: "库存批次不存在"
      });
    }

    if (batch.status !== "active") {
      throw createError({
        statusCode: 409,
        statusMessage: "历史物品不能编辑库存信息"
      });
    }

    if (db.prepare('SELECT 1 FROM medicine_lots l JOIN inventory_batches b ON b.id=l.batch_id WHERE b.product_id=?').get(batch.productId)) {
      const original=db.prepare('SELECT b.unit,c.system_key AS category FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN category_templates c ON c.id=p.category_id WHERE b.id=?').get(batchId) as {unit:string;category:string};
      if (input.unit!==original.unit || input.categoryId!=='category-medicine') throw createError({statusCode:409,statusMessage:'已建立药品包装记录，不能直接改变品类或库存单位'});
    }
    if (input.categoryId==='category-medicine' && db.prepare('SELECT 1 FROM inventory_assets a JOIN inventory_batches b ON b.id=a.batch_id WHERE b.product_id=? AND a.managed=1').get(batch.productId)) throw createError({statusCode:409,statusMessage:'已有单件设备档案，不能直接改为药品管理'});
    const deviceDates=db.prepare('SELECT started_at AS startedAt,ended_at AS endedAt FROM inventory_assets WHERE batch_id=? AND managed=1').get(batchId) as {startedAt:string|null;endedAt:string|null}|undefined;
    if(input.purchasedAt&&deviceDates&&((deviceDates.startedAt&&input.purchasedAt>deviceDates.startedAt)||(deviceDates.endedAt&&input.purchasedAt>deviceDates.endedAt))) throw createError({statusCode:400,statusMessage:'购买日期不能晚于设备启用或结束日期'});
    const category = db.prepare("SELECT 1 FROM category_templates WHERE id = ?").get(input.categoryId);
    if (!category) {
      throw createError({
        statusCode: 404,
        statusMessage: "品类不存在"
      });
    }

    const locationId=resolveLocation(input.locationId||batch.locationId,input.storagePlaceId);
    if(!db.prepare('SELECT 1 FROM locations WHERE id=? AND family_id=?').get(locationId,batch.familyId))throw createError({statusCode:404,statusMessage:'位置不存在'});
    if(deviceDates&&locationId!==batch.locationId)throw createError({statusCode:409,statusMessage:'请在设备详情中移动设备，以保留位置变更记录'});

    if(input.updateProduct!==false) db.prepare(`
      UPDATE products
      SET category_id = ?,
          name = ?,
          brand = ?,
          specification = ?,
          ingredients = ?,
          default_unit = ?,
          low_stock_threshold = CASE WHEN COALESCE(?,tracking_mode)='record' THEN NULL ELSE ? END,
          tracking_mode = COALESCE(?,tracking_mode),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      input.categoryId,
      input.name,
      input.brand ?? null,
      input.specification ?? null,
      input.ingredients ?? null,
      input.unit,
      input.trackingMode ?? null,
      input.lowStockThreshold ?? null,
      input.trackingMode ?? null,
      batch.productId
    );

    db.prepare(`
      UPDATE inventory_batches
      SET location_id = ?,
          unit = ?,
          purchased_at = ?,
          production_date = ?,
          shelf_life_value = ?,
          shelf_life_unit = ?,
          expiration_date = ?,
          unit_price = ?,
          channel = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      locationId,
      input.unit,
      input.purchasedAt ?? null,
      input.productionDate ?? null,
      input.shelfLifeValue ?? null,
      input.shelfLifeUnit ?? null,
      input.expirationDate ?? null,
      input.unitPrice ?? null,
      input.channel ?? null,
      batch.batchId
    );

    db.exec("COMMIT");
    return {
      batchId: batch.batchId,
      productId: batch.productId
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function parseStockOperationInput(body: Record<string, unknown>): StockOperationInput {
  const operationType = optionalText(body.operationType);
  const reason = optionalText(body.reason);

  if (!operationType || !["consume", "discard", "transfer", "adjust"].includes(operationType)) {
    throw createError({
      statusCode: 400,
      statusMessage: "库存操作类型无效"
    });
  }

  if (operationType === "adjust") {
    const targetQuantity = Number(body.targetQuantity);
    if (!Number.isFinite(targetQuantity) || targetQuantity < 0) {
      throw createError({
        statusCode: 400,
        statusMessage: "盘点后的库存不能小于 0"
      });
    }
    if (!reason) {
      throw createError({
        statusCode: 400,
        statusMessage: "盘点调整必须填写原因"
      });
    }
    return {
      operationType,
      targetQuantity,
      reason
    };
  }

  const quantity = Number(body.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw createError({
      statusCode: 400,
      statusMessage: "操作数量必须大于 0"
    });
  }

  if (operationType === "transfer") {
    const toLocationId = optionalText(body.toLocationId);
    if (!toLocationId) {
      throw createError({
        statusCode: 400,
        statusMessage: "请选择目标地点"
      });
    }
    return {
      operationType,
      quantity,
      toLocationId,
      toStoragePlaceId: optionalText(body.toStoragePlaceId),
      reason
    };
  }

  if (operationType === "discard" && !reason) {
    throw createError({
      statusCode: 400,
      statusMessage: "丢弃操作必须填写原因"
    });
  }

  return {
    operationType,
    quantity,
    reason
  };
}

export function applyStockOperation(batchId: string, input: StockOperationInput, user: RequestUser, options: { manageTransaction?: boolean; medicineLifecycle?: boolean } = {}) {
  const db = getDatabase();
  const manageTransaction = options.manageTransaction !== false;
  if (manageTransaction) db.exec("BEGIN IMMEDIATE");

  try {
    const batch = db.prepare(`
      SELECT
        b.id AS batchId,
        b.product_id AS productId,
        p.family_id AS familyId,
        b.location_id AS locationId,
        NULL AS storagePlaceId,
        b.current_quantity AS currentQuantity,
        b.unit,
        b.purchased_at AS purchasedAt,
        b.production_date AS productionDate,
        b.shelf_life_value AS shelfLifeValue,
        b.shelf_life_unit AS shelfLifeUnit,
        b.expiration_date AS expirationDate,
        b.unit_price AS unitPrice,
        b.channel,
        b.status
      FROM inventory_batches b
      JOIN products p ON p.id = b.product_id
      JOIN family_members fm
        ON fm.family_id = p.family_id AND fm.user_id = ?
      WHERE b.id = ? AND p.deleted_at IS NULL
    `).get(user.id, batchId) as BatchOperationRow | undefined;

    if (!batch) {
      throw createError({
        statusCode: 404,
        statusMessage: "库存批次不存在"
      });
    }
    if(input.operationType!=='transfer'&&db.prepare("SELECT 1 FROM products WHERE id=? AND tracking_mode='record'").get(batch.productId))throw createError({statusCode:409,statusMessage:'此物品仅记录位置，请在编辑资料中切换为消耗补货后操作'});
    if (db.prepare('SELECT 1 FROM inventory_assets WHERE batch_id=? AND managed=1').get(batchId)) {
      throw createError({statusCode:409,statusMessage:'请在设备详情中逐件变更状态或移动位置'});
    }
    if (!options.medicineLifecycle && db.prepare("SELECT 1 FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN category_templates c ON c.id=p.category_id WHERE b.id=? AND c.system_key='medicine'").get(batchId)) {
      throw createError({statusCode:409,statusMessage:'请在药品详情中确认实际包装，并记录使用、清理或移动包装'});
    }

    if (batch.status !== "active" || Number(batch.currentQuantity) <= 0) {
      throw createError({
        statusCode: 409,
        statusMessage: "该库存批次已经处理完毕"
      });
    }

    const currentQuantity = Number(batch.currentQuantity);
    let resultingQuantity = currentQuantity;
    let destinationBatchId: string | null = null;
    const transactionIds: string[] = [];

    if (input.operationType === "adjust") {
      const difference = input.targetQuantity - currentQuantity;
      if (difference === 0) {
        throw createError({
          statusCode: 400,
          statusMessage: "盘点数量没有变化"
        });
      }

      resultingQuantity = input.targetQuantity;
      db.prepare(`
        UPDATE inventory_batches
        SET current_quantity = ?,
            status = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(resultingQuantity, resultingQuantity === 0 ? "depleted" : "active", batch.batchId);

      const transactionId = createId("txn");
      db.prepare(`
        INSERT INTO inventory_transactions (
          id, family_id, product_id, batch_id, transaction_type,
          quantity, unit, from_location_id, reason, operator_user_id
        )
        VALUES (?, ?, ?, ?, 'adjust', ?, ?, ?, ?, ?)
      `).run(
        transactionId,
        batch.familyId,
        batch.productId,
        batch.batchId,
        difference,
        batch.unit,
        batch.locationId,
        input.reason,
        user.id
      );
      transactionIds.push(transactionId);
    } else {
      if (input.quantity > currentQuantity) {
        throw createError({
          statusCode: 409,
          statusMessage: `操作数量不能超过当前库存 ${currentQuantity}${batch.unit}`
        });
      }

      resultingQuantity = options.medicineLifecycle ? Number((currentQuantity - input.quantity).toFixed(9)) : currentQuantity - input.quantity;
      const depletedStatus =
        input.operationType === "discard" && resultingQuantity === 0 ? "discarded" : resultingQuantity === 0 ? "depleted" : "active";
      db.prepare(`
        UPDATE inventory_batches
        SET current_quantity = ?,
            status = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(resultingQuantity, depletedStatus, batch.batchId);

      if (input.operationType === "transfer") {
        const toLocationId=resolveLocation(input.toLocationId,input.toStoragePlaceId);
        if (toLocationId === batch.locationId) {
          throw createError({
            statusCode: 400,
            statusMessage: "目标地点不能与当前地点相同"
          });
        }

        const destination = db.prepare(`
          SELECT 1
          FROM locations
          WHERE id = ? AND family_id = ?
        `).get(toLocationId, batch.familyId);
        if (!destination) {
          throw createError({
            statusCode: 404,
            statusMessage: "目标地点不存在"
          });
        }

        destinationBatchId = createId("batch");
        db.prepare(`
          INSERT INTO inventory_batches (
            id, product_id, location_id, current_quantity, unit,
            purchased_at, production_date, shelf_life_value, shelf_life_unit,
            expiration_date, unit_price, channel, status
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
        `).run(
          destinationBatchId,
          batch.productId,
          toLocationId,
          input.quantity,
          batch.unit,
          batch.purchasedAt,
          batch.productionDate,
          batch.shelfLifeValue,
          batch.shelfLifeUnit,
          batch.expirationDate,
          batch.unitPrice,
          batch.channel
        );

        db.prepare(`INSERT INTO inventory_assets(batch_id,origin_batch_id,managed,warranty_start,warranty_until,warranty_provider,warranty_notes)
          SELECT ?,origin_batch_id,0,warranty_start,warranty_until,warranty_provider,warranty_notes FROM inventory_assets WHERE batch_id=? AND managed=0`).run(destinationBatchId,batchId);
        const outTransactionId = createId("txn");
        const inTransactionId = createId("txn");
        db.prepare(`
          INSERT INTO inventory_transactions (
            id, family_id, product_id, batch_id, transaction_type,
            quantity, unit, from_location_id, to_location_id, reason, operator_user_id
          )
          VALUES (?, ?, ?, ?, 'transfer_out', ?, ?, ?, ?, ?, ?)
        `).run(
          outTransactionId,
          batch.familyId,
          batch.productId,
          batch.batchId,
          input.quantity,
          batch.unit,
          batch.locationId,
          toLocationId,
          input.reason,
          user.id
        );
        db.prepare(`
          INSERT INTO inventory_transactions (
            id, family_id, product_id, batch_id, transaction_type,
            quantity, unit, from_location_id, to_location_id, reason, operator_user_id
          )
          VALUES (?, ?, ?, ?, 'transfer_in', ?, ?, ?, ?, ?, ?)
        `).run(
          inTransactionId,
          batch.familyId,
          batch.productId,
          destinationBatchId,
          input.quantity,
          batch.unit,
          batch.locationId,
          toLocationId,
          input.reason,
          user.id
        );
        transactionIds.push(outTransactionId, inTransactionId);
      } else {
        const transactionId = createId("txn");
        db.prepare(`
          INSERT INTO inventory_transactions (
            id, family_id, product_id, batch_id, transaction_type,
            quantity, unit, from_location_id, reason, operator_user_id
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          transactionId,
          batch.familyId,
          batch.productId,
          batch.batchId,
          input.operationType,
          input.quantity,
          batch.unit,
          batch.locationId,
          input.reason,
          user.id
        );
        transactionIds.push(transactionId);
      }
    }

    if (manageTransaction) db.exec("COMMIT");
    return {
      batchId,
      currentQuantity: resultingQuantity,
      destinationBatchId,
      transactionIds
    };
  } catch (error) {
    if (manageTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

// Undo only the caller's latest consumption; a later stock movement makes the old action stale.
export function undoStockConsumption(batchId: string, transactionId: string, user: RequestUser) {
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare(`
      SELECT t.quantity, t.unit, t.family_id AS familyId, t.product_id AS productId,
        b.current_quantity AS currentQuantity, b.location_id AS locationId, b.status,
        t.rowid AS transactionOrder
      FROM inventory_transactions t JOIN inventory_batches b ON b.id=t.batch_id
      JOIN products p ON p.id=b.product_id
      JOIN category_templates c ON c.id=p.category_id
      JOIN family_members fm ON fm.family_id=t.family_id AND fm.user_id=?
      WHERE t.id=? AND t.batch_id=? AND t.operator_user_id=?
        AND p.deleted_at IS NULL AND t.transaction_type='consume' AND c.system_key!='medicine'
    `).get(user.id,transactionId,batchId,user.id) as {
      quantity:number;unit:string;familyId:string;productId:string;currentQuantity:number;
      locationId:string;status:string;transactionOrder:number
    } | undefined;
    if (!row) throw createError({statusCode:404,statusMessage:'可撤销的消耗记录不存在'});
    if (db.prepare('SELECT 1 FROM inventory_assets WHERE batch_id=? AND managed=1').get(batchId)) throw createError({statusCode:409,statusMessage:'设备已开启单件管理，请在设备详情中纠正状态'});
    const latest = db.prepare('SELECT rowid AS n FROM inventory_transactions WHERE batch_id=? ORDER BY rowid DESC LIMIT 1').get(batchId) as {n:number};
    if(latest.n!==row.transactionOrder || !['active','depleted'].includes(row.status))
      throw createError({statusCode:409,statusMessage:'库存已有后续操作，无法撤销这次消耗，请刷新后核对'});
    const quantity=Number((Number(row.currentQuantity)+Number(row.quantity)).toFixed(9));
    db.prepare("UPDATE inventory_batches SET current_quantity=?,status='active',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(quantity,batchId);
    const id=createId('txn');
    db.prepare(`INSERT INTO inventory_transactions(id,family_id,product_id,batch_id,transaction_type,quantity,unit,from_location_id,reason,operator_user_id)
      VALUES(?,?,?,?,'adjust',?,?,?,?,?)`).run(id,row.familyId,row.productId,batchId,row.quantity,row.unit,row.locationId,`撤销消耗 ${transactionId}`,user.id);
    db.exec('COMMIT');
    return {batchId,currentQuantity:quantity,transactionIds:[id]};
  } catch(error) { db.exec('ROLLBACK'); throw error; }
}

type HistoryPageOptions = { page?: number; pageSize?: number; q?: string };
type HistoryPage = { items: InventoryHistoryRow[]; total: number; page: number; pageSize: number };
export function getInventoryHistory(user: RequestUser, familyId: string, locationId: string | undefined, options: HistoryPageOptions): HistoryPage;
export function getInventoryHistory(user: RequestUser, familyId: string, locationId?: string): InventoryHistoryRow[];
export function getInventoryHistory(user: RequestUser, familyId: string, locationId?: string, options?: HistoryPageOptions): HistoryPage | InventoryHistoryRow[] {
  const db = getDatabase();
  if (!getFamilyRole(user, familyId)) {
    if (!options) return [];
    const { offset, ...pagination } = pageWindow(0, options.page, options.pageSize);
    return { items: [], ...pagination };
  }

  const params: Array<string | number> = [familyId];
  const filters: string[] = [];
  if (locationId) { filters.push("AND b.location_id = ?"); params.push(locationId); }
  const q = options?.q?.trim().toLowerCase().slice(0, 200);
  if (q) {
    filters.push("AND (" + ["p.name", "p.brand", "c.name", "from_location.name", "to_location.name", "operator.display_name", "tx.operator_user_id", "tx.reason"].map(column => `INSTR(LOWER(COALESCE(${column}, '')), ?) > 0`).join(" OR ") + ")");
    params.push(...Array(8).fill(q));
  }
  const query = `
    SELECT
      tx.id AS transactionId,
      tx.transaction_type AS transactionType,
      COALESCE(entry.initial_quantity, tx.quantity, 0) AS initialQuantity,
      b.unit,
      tx.reason,
      tx.occurred_at AS finalizedAt,
      tx.operator_user_id AS operatorUserId,
      operator.display_name AS operatorName,
      b.id AS batchId,
      b.status AS batchStatus,
      b.current_quantity AS currentQuantity,
      p.id AS productId,
      p.low_stock_threshold AS lowStockThreshold,
      p.name,
      p.brand,
      c.name AS categoryName,
      c.system_key AS categoryKey,
      tx.from_location_id AS fromLocationId,
      ${locationPathSql('from_location')} AS fromLocationName,
      tx.to_location_id AS toLocationId,
      ${locationPathSql('to_location')} AS toLocationName,
      b.expiration_date AS expirationDate,
      b.unit_price AS unitPrice,
      b.channel
    FROM inventory_batches b
    JOIN products p ON p.id = b.product_id
    JOIN category_templates c ON c.id = p.category_id
    LEFT JOIN inventory_transactions tx
      ON tx.id = (
        SELECT terminal.id
        FROM inventory_transactions terminal
        WHERE terminal.batch_id = b.id
          AND terminal.transaction_type IN ('consume', 'discard', 'transfer_out', 'adjust')
        ORDER BY terminal.occurred_at DESC, terminal.created_at DESC, terminal.rowid DESC
        LIMIT 1
      )
    LEFT JOIN (
      SELECT
        batch_id,
        SUM(CASE
          WHEN transaction_type IN ('stock_in', 'transfer_in') THEN quantity
          ELSE 0
        END) AS initial_quantity
      FROM inventory_transactions
      GROUP BY batch_id
    ) entry ON entry.batch_id = b.id
    LEFT JOIN locations from_location ON from_location.id = tx.from_location_id
    LEFT JOIN locations to_location ON to_location.id = tx.to_location_id
    LEFT JOIN users operator ON operator.id = tx.operator_user_id
    WHERE p.family_id = ?
      AND p.deleted_at IS NULL
      AND b.status IN ('depleted', 'discarded')
      AND tx.id IS NOT NULL
      ${filters.join(" ")}
  `;
  const total = options ? Number((db.prepare(`SELECT COUNT(*) AS total FROM (${query})`).get(...params) as { total: number }).total) : 0;
  const { offset, ...pagination } = pageWindow(total, options?.page, options?.pageSize);
  const rows = db.prepare(query + " ORDER BY tx.occurred_at DESC, tx.created_at DESC, tx.rowid DESC" + (options ? " LIMIT ? OFFSET ?" : ""))
    .all(...params, ...(options ? [pagination.pageSize, offset] : [])) as InventoryHistoryRow[];

  const items = rows.map((row) => ({
    ...row,
    initialQuantity: Number(row.initialQuantity),
    currentQuantity: Number(row.currentQuantity),
    unitPrice: row.unitPrice === null ? null : Number(row.unitPrice)
  }));
  return options ? { items, ...pagination } : items;
}


// Retain batches and media for audit and backups while hiding this product everywhere.
export function deleteInventoryProduct(batchId: string, user: RequestUser) {
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = archiveProduct(batchId, user);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function archiveProduct(batchId: string, user:RequestUser) {
    const db = getDatabase();
    const product = db.prepare(`
      SELECT p.id, p.family_id AS familyId, b.unit, b.location_id AS locationId
      FROM inventory_batches b JOIN products p ON p.id=b.product_id
      JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=?
      WHERE b.id=?
    `).get(user.id, batchId) as {id:string;familyId:string;unit:string;locationId:string}|undefined;
    if (!product) throw createError({statusCode:404,statusMessage:"物品不存在"});
    const changed = db.prepare("UPDATE products SET deleted_at=CURRENT_TIMESTAMP,deleted_by=?,trash_revision=trash_revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL").run(user.id,product.id).changes;
    if (changed) {
      db.prepare(`INSERT INTO inventory_transactions
        (id,family_id,product_id,batch_id,transaction_type,quantity,unit,from_location_id,reason,operator_user_id)
        VALUES(?,?,?,?,'adjust',0,?,?,?,?)`)
        .run(createId("txn"),product.familyId,product.id,batchId,product.unit,product.locationId,"删除误录物品（隐藏全部批次，保留原始记录）",user.id);
    }
    const row=db.prepare('SELECT trash_revision revision,name FROM products WHERE id=?').get(product.id) as {revision:number;name:string};
    if(changed)recordRecycleEvent(user,'inventory',product.id,'delete',{name:row.name,revision:row.revision});
    return {productId:product.id,trash:{kind:'inventory' as const,id:product.id,revision:row.revision}};
}

type BatchSelection = {id:string;quantity:unknown;locationId:unknown;unit:unknown;batchCount:unknown};
export function changeInventoryList(user: RequestUser, familyId:string, items:BatchSelection[], target?:Record<string,unknown>) {
  const db=getDatabase();
  const conflict=()=>createError({statusCode:409,statusMessage:'库存已变化或所选范围不完整，请刷新后重选'});
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of items) {
      if (target) {
        const batch = db.prepare(`SELECT b.current_quantity quantity,b.location_id locationId,b.unit FROM inventory_batches b
          JOIN products p ON p.id=b.product_id JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=?
          WHERE b.id=? AND p.family_id=? AND p.deleted_at IS NULL`).get(user.id,item.id,familyId);
        if (!batch || batch.quantity!==item.quantity || batch.locationId!==item.locationId || batch.unit!==item.unit) throw conflict();
        const input=parseStockOperationInput({operationType:'transfer',quantity:batch.quantity,reason:'批量转移',
          toLocationId:target.toLocationId,toStoragePlaceId:target.toStoragePlaceId});
        applyStockOperation(item.id,input,user,{manageTransaction:false});
      } else {
        // A summary row must cover the entire product, including all locations and units.
        const group=db.prepare(`SELECT MIN(b.id) batchId, COUNT(*) batches, ROUND(SUM(b.current_quantity),9) quantity,
          MIN(b.unit) unit,COUNT(DISTINCT b.unit) units,MAX(COALESCE(a.managed,0)) managed
          FROM inventory_batches b JOIN products p ON p.id=b.product_id
          JOIN family_members fm ON fm.family_id=p.family_id AND fm.user_id=?
          JOIN category_templates c ON c.id=p.category_id LEFT JOIN inventory_assets a ON a.batch_id=b.id
          WHERE p.id=? AND p.family_id=? AND p.deleted_at IS NULL AND c.system_key!='medicine'
          AND b.status='active' AND b.current_quantity>0`).get(user.id,item.id,familyId);
        if (!group?.batchId || group.managed || group.units!==1 || group.unit!==item.unit ||
            group.batches!==item.batchCount || group.quantity!==item.quantity) throw conflict();
        archiveProduct(String(group.batchId),user);
      }
    }
    db.exec('COMMIT');
  } catch(error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
