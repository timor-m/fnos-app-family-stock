import { createHash } from "node:crypto";
import { createError } from "h3";
import { getDatabase } from "../database/client";
import { requireFamilyAccess } from "../utils/access-control";
import type { RequestUser } from "../utils/request-user";
import { createManualStockIn, parseManualStockInInput } from "./inventory.service";

export function receiptKey(familyId: string, digest: string) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw createError({ statusCode: 400, statusMessage: "小票编号无效" });
  return (
    "receipt-" +
    createHash("sha256")
      .update(JSON.stringify([familyId, digest]))
      .digest("hex")
  );
}

// OCR often returns a separate box per column. Group on vertical centres before parsing.
export function receiptText(lines: { text: string; box?: number[][] }[]) {
  const groups: { y: number; height: number; cells: { x: number; text: string }[] }[] = [];
  if (lines.some((l) => !l.box?.length)) return lines.map((l) => l.text);
  for (const line of lines) {
    const ys = line.box!.map((point) => point[1]);
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const height = Math.max(...ys) - Math.min(...ys);
    const group = groups.find((g) => Math.abs(g.y - y) <= Math.min(height, g.height) * 0.55);
    const cell = { x: Math.min(...line.box!.map((point) => point[0])), text: line.text };
    if (group) group.cells.push(cell);
    else groups.push({ y, height, cells: [cell] });
  }
  return groups
    .sort((a, b) => a.y - b.y)
    .map((g) =>
      g.cells
        .sort((a, b) => a.x - b.x)
        .map((c) => c.text)
        .join(" "),
    );
}

export function parseReceipt(lines: string[]) {
  return lines
    .flatMap((line) => {
      if (/合计|实收|收款|找零|折扣|优惠|退款|支付|总计|税额|应付|小计/.test(line)) return [];
      const m = line
        .trim()
        .match(
          /^(.+?)\s+(\d+(?:\.\d+)?)\s*(kg|g|千克|克|件|盒|包|瓶)?\s+(?:\d+\.\d{1,2}\s+)?[¥￥]?(\d+(?:\.\d{1,2})?)$/i,
        );
      if (!m || Number(m[2]) <= 0) return [];
      return [{ name: m[1], quantity: Number(m[2]), unit: m[3] || "件", amount: Number(m[4]) }];
    })
    .slice(0, 100);
}

export function submitReceipt(
  user: RequestUser,
  familyId: string,
  digest: string,
  rows: Record<string, unknown>[],
) {
  requireFamilyAccess(user, familyId);
  const db = getDatabase(),
    id = receiptKey(familyId, digest);
  if (!Array.isArray(rows) || !rows.length || rows.length > 100)
    throw createError({ statusCode: 400, statusMessage: "请提交 1 到 100 项商品" });
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT id FROM intake_drafts WHERE id=?").get(id))
      throw createError({ statusCode: 409, statusMessage: "此小票已入库，请查看库存" });
    const results = rows.map((row, index) => {
      try {
        const input = parseManualStockInInput({ ...row, familyId, coverImageId: null });
        if (input.categoryId === "category-medicine" && !input.expirationDate)
          throw new Error("请填写药品到期日期");
        if (
          input.productId &&
          !db
            .prepare("SELECT id FROM products WHERE id=? AND family_id=? AND deleted_at IS NULL")
            .get(input.productId, familyId)
        )
          throw new Error("商品已不可用");
        return createManualStockIn(input, user, { manageTransaction: false });
      } catch (error) {
        throw createError({
          statusCode: 400,
          statusMessage:
            "第 " + (index + 1) + " 项：" + (error instanceof Error ? error.message : "请检查商品资料"),
        });
      }
    });
    db.prepare(
      `INSERT INTO intake_drafts(id,family_id,created_by,status,processing_stage,user_values_json)
      VALUES (?,?,?,'completed','completed',?)`,
    ).run(id, familyId, user.id, JSON.stringify({ name: "购物小票 · " + rows.length + " 项", results }));
    db.exec("COMMIT");
    return results;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
