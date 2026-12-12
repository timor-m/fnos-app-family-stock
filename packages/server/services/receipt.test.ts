import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && context.parentURL && !/\.(ts|js|json)$/.test(specifier)) {
      const url = new URL(specifier + ".ts", context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
    return next(specifier, context);
  },
});

test("receipt review excludes discounts, supports weights and rolls back all rows on a bad location", async () => {
  const dir = mkdtempSync(join(tmpdir(), "stock-receipt-"));
  process.env.STORAGE_DIR = dir;
  process.env.NODE_ENV = "test";
  const { getDatabase, closeDatabaseForRestore } = await import("../database/client.ts");
  const { parseReceipt, submitReceipt } = await import("./receipt.service.ts");
  const user = {
    id: "local-owner",
    displayName: "测试",
    isGatewayAuthenticated: false,
    isGatewayAdmin: false,
  };
  const db = getDatabase();
  try {
    const rows = parseReceipt([
      "牛奶 2 盒 39.80",
      "橘子 0.5 kg 10.00 5.00",
      "折扣 1 5.00",
      "退款 1 20.00",
      "合计 2 44.80",
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].quantity, 0.5);
    assert.equal(rows[1].amount, 5);
    const items = rows.map((r) => ({ ...r, locationId: "default-location", categoryId: "category-food" }));
    const submit = () => submitReceipt(user, "default-family", "a".repeat(64), items);
    const count = () => db.prepare("SELECT count(*) n FROM inventory_batches").get()!.n;
    items[1].locationId = "unknown";
    assert.throws(submit);
    assert.equal(count(), 0);
    items[1].locationId = "default-location";
    assert.equal(submit().length, 2);
    assert.throws(submit);
    assert.throws(() => submitReceipt({ ...user, id: "unrelated" }, "default-family", "b".repeat(64), items));
    assert.equal(count(), 2);
  } finally {
    closeDatabaseForRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("external barcode is opt in and exposes only public fields", async () => {
  const { externalBarcode } = await import("./barcode-provider.ts");
  const original = globalThis.fetch;
  delete process.env.STOCK_BARCODE_URL;
  try {
    assert.equal(await externalBarcode("00123456"), null);
    process.env.STOCK_BARCODE_URL = "https://example.test/lookup";
    globalThis.fetch = async (url) => {
      assert.equal(String(url), "https://example.test/lookup?barcode=00123456");
      return Response.json({ name: "牛奶", expirationDate: "2027-12-01" });
    };
    assert.deepEqual(await externalBarcode("00123456"), { name: "牛奶", brand: "", specification: "" });
  } finally {
    globalThis.fetch = original;
    delete process.env.STOCK_BARCODE_URL;
  }
});

test("receipt columns are read left to right and repeated products retain separate lines", async () => {
  const { receiptText, parseReceipt } = await import("./receipt.service.ts");
  const cell = (text: string, x: number, y: number) => ({
    text,
    box: [
      [x, y],
      [x + 5, y + 10],
    ],
  });
  const lines = receiptText([
    cell("2", 50, 1),
    cell("12.00", 90, 0),
    cell("牛奶", 0, 0),
    cell("牛奶 1 6.00", 0, 30),
  ]);
  assert.deepEqual(lines, ["牛奶 2 12.00", "牛奶 1 6.00"]);
  assert.equal(parseReceipt(lines).length, 2);
});
