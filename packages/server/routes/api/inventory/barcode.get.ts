import { suggestBarcode } from "../../../services/barcode-settings";
import { defineEventHandler, getQuery, createError } from "h3";
import { getDatabase } from "../../../database/client";
import { requireFamilyAccess } from "../../../utils/access-control";
import { getRequestUser } from "../../../utils/request-user";
import { ok } from "../../../utils/api-response";

export default defineEventHandler(async (event) => {
  const { familyId, barcode } = getQuery(event);
  if (typeof familyId !== "string" || typeof barcode !== "string" || !/^\d{8,14}$/.test(barcode))
    throw createError({ statusCode: 400, statusMessage: "请检查商品条码" });
  const user = getRequestUser(event);
  requireFamilyAccess(user, familyId);
  const db = getDatabase();
  const item = db
    .prepare(
      `SELECT id AS productId,name,category_id AS categoryId,
    coalesce(brand,'') brand,coalesce(specification,'') specification,
    default_unit AS unit,cover_image_id AS imageId FROM products
    WHERE family_id=? AND barcode=? AND deleted_at IS NULL`,
    )
    .get(familyId, barcode);
  if (!item) {
    const result = await suggestBarcode(user.id, barcode).catch(() => undefined);
    requireFamilyAccess(getRequestUser(event), familyId);
    return ok({ item: null, ...result, offline: !result });
  }
  const stock = db
    .prepare(
      `SELECT unit,sum(current_quantity) AS quantity FROM inventory_batches
    WHERE product_id=? AND status='active' GROUP BY unit`,
    )
    .all(item.productId);
  return ok({ item: { ...item, stock } });
});
