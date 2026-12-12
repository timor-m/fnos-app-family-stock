import { createHash, randomUUID } from "node:crypto";
import { writeFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createError, defineEventHandler, readMultipartFormData } from "h3";
import { getDatabase } from "../../../database/client";
import { receiptText, parseReceipt, receiptKey } from "../../../services/receipt.service";
import { ocrProcessManager } from "../../../services/ocr-process.service";
import { getResolvedAiSettings } from "../../../services/ai-settings.service";
import { OpenAiCompatibleProvider } from "../../../services/ai-provider";
import { getRequestUser } from "../../../utils/request-user";
import { requireFamilyAccess } from "../../../utils/access-control";
import { ok } from "../../../utils/api-response";

export default defineEventHandler(async (event) => {
  const parts = await readMultipartFormData(event);
  const familyId = Buffer.from(parts?.find((p) => p.name === "familyId")?.data || []).toString();
  const user = getRequestUser(event);
  requireFamilyAccess(user, familyId);
  const file = parts?.find((p) => p.name === "image");
  if (
    !file?.data.length ||
    file.data.length > 8 * 1024 * 1024 ||
    !/^image\/(jpeg|png|webp)$/.test(file.type || "")
  )
    throw createError({ statusCode: 400, statusMessage: "请选择 8 MB 以内的 JPG、PNG 或 WebP 图片" });
  const db = getDatabase(),
    digest = createHash("sha256").update(file.data).digest("hex");
  if (db.prepare("SELECT id FROM intake_drafts WHERE id=?").get(receiptKey(familyId, digest)))
    throw createError({ statusCode: 409, statusMessage: "该小票已入库，请查看库存" });
  const dir = await mkdtemp(join(tmpdir(), "stock-receipt-"));
  const path = join(dir, "image." + file.type!.split("/")[1]);
  try {
    await writeFile(path, file.data);
    const result = await ocrProcessManager.recognize(randomUUID(), path, "receipt").catch(() => null);
    const lines = receiptText(result?.lines || []);
    let rows = parseReceipt(lines);
    let warning = "";
    if (parts?.some((p) => p.name === "ai" && Buffer.from(p.data).toString() === "true") && lines.length) {
      const config = getResolvedAiSettings();
      const parsed = config.enabled
        ? await new OpenAiCompatibleProvider(config).receiptLines(lines).catch(() => [])
        : [];
      const aiRows = parseReceipt(parsed);
      if (aiRows.length) rows = aiRows;
      else warning = "AI 未返回有效明细，请核对本地识别结果";
    }
    requireFamilyAccess(user, familyId);
    const lookup = db.prepare(`SELECT id productId,name,category_id categoryId,default_unit unit FROM products
      WHERE family_id=? AND deleted_at IS NULL AND instr(name,?)>0 ORDER BY name=? DESC LIMIT 6`);
    return ok({
      digest,
      lines,
      warning,
      rows: rows.map((row) => ({ ...row, matches: lookup.all(familyId, row.name, row.name) })),
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
