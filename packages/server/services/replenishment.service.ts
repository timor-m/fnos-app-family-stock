import { createError } from 'h3';
import { getDatabase } from '../database/client';
import { requireFamilyAccess } from '../utils/access-control';
import { createId } from '../utils/identifier';
import type { RequestUser } from '../utils/request-user';
import { getMedicineSummary } from './medicine-summary.service';
import {
  sourceKey,
  summarizeGroup,
  type StockSource,
  type ReplenishmentGroup,
  type Conversion,
} from '../../shared/replenishment';

const key = (familyId: string) => 'replenishment:' + familyId;

function readGroups(familyId: string): ReplenishmentGroup[] {
  const row = getDatabase().prepare('SELECT value_json FROM app_settings WHERE setting_key=?').get(key(familyId));
  return row ? JSON.parse(String(row.value_json)) : [];
}

// Keep separate units for the same product. Retain exhausted units for zero-stock reminders.
function stockSources(familyId: string, ids?: string[]) {
  const sources = new Map<string, StockSource>();
  const rows = getDatabase()
    .prepare(
      `
    SELECT p.id productId,p.name,p.category_id categoryId,p.brand,p.specification,p.low_stock_threshold lowStockThreshold,
           COALESCE(b.unit,p.default_unit) unit,b.id batchId,b.expiration_date expiry,
           CASE WHEN b.status='active' THEN b.current_quantity ELSE 0 END quantity
    FROM products p LEFT JOIN inventory_batches b ON b.product_id=p.id
    WHERE p.family_id=? AND p.deleted_at IS NULL AND p.tracking_mode='stock'
      ${ids ? 'AND p.id IN (SELECT value FROM json_each(?))' : ''}
    ORDER BY p.name,p.id,unit
  `,
    )
    .all(familyId, ...(ids ? [JSON.stringify(ids)] : [])) as Array<
    StockSource & { batchId: string; expiry: string | null }
  >;
  for (const { batchId, expiry, ...row } of rows) {
    const k = sourceKey(row);
    if (row.categoryId === 'category-medicine' && row.quantity) {
      row.quantity = getMedicineSummary(batchId, expiry).availableStockQuantity;
    }
    row.quantity = Number((row.quantity + (sources.get(k)?.quantity ?? 0)).toFixed(9));
    sources.set(k, row);
  }
  return sources;
}

export function listReplenishment(user: RequestUser, familyId: string) {
  requireFamilyAccess(user, familyId);
  const sources = stockSources(familyId);
  return { products: [...sources.values()], groups: readGroups(familyId).map((g) => summarizeGroup(g, sources)) };
}

export function lowGroups(familyId: string) {
  const groups = readGroups(familyId);
  if (!groups.length) return [];
  const sources = stockSources(
    familyId,
    groups.flatMap((g) => g.members.map((m) => m.productId)),
  );
  return groups
    .map((g) => summarizeGroup(g, sources))
    .filter((g) => g.low)
    .map(({ id, name, quantity, unit, threshold }) => ({ groupId: id, name, quantity, unit, threshold }));
}

export function pushGroupRows(familyIds: string[]) {
  const families = getDatabase()
    .prepare(
      `
    SELECT f.id,f.name FROM families f JOIN app_settings s ON s.setting_key='replenishment:'||f.id
    ${familyIds.length ? 'WHERE f.id IN (SELECT value FROM json_each(?))' : ''}
  `,
    )
    .all(...(familyIds.length ? [JSON.stringify(familyIds)] : [])) as Array<{ id: string; name: string }>;
  return families.flatMap((f) =>
    lowGroups(f.id).map((g) => ({
      familyName: f.name,
      name: '补货分组 · ' + g.name,
      quantity: g.quantity,
      threshold: g.threshold,
      unit: g.unit,
    })),
  );
}

function invalid(statusMessage: string, statusCode = 400): never {
  throw createError({ statusCode, statusMessage });
}

export function changeReplenishment(user: RequestUser, body: Record<string, unknown>, remove = false) {
  const familyId = body?.familyId;
  if (typeof familyId !== 'string') invalid('请选择家庭');
  requireFamilyAccess(user, familyId);
  const db = getDatabase();
  db.exec('BEGIN IMMEDIATE');
  try {
    storeGroup(familyId, readGroups(familyId), body, remove);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return listReplenishment(user, familyId);
}

// Called inside the stock-in transaction, after the product and batch exist.
export function joinOnStockIn(familyId: string, productId: string, unit: string, selection: unknown) {
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) invalid('请重新选择补货分组');
  const pick = selection as Record<string, unknown>;
  const groups = readGroups(familyId);
  const group = groups.find((g) => g.id === pick.id);
  if (pick.id !== undefined && (!group || group.version !== pick.version))
    invalid('分组已变更，请重新选择补货分组', 409);
  if (pick.sourceUnit !== unit) invalid('库存单位已变化，请重新核对换算');
  const members = group?.members ?? [];
  if (members.some((m) => m.productId === productId && m.unit === unit)) return;
  storeGroup(
    familyId,
    groups,
    {
      id: group?.id,
      version: group?.version,
      name: group?.name ?? pick.name,
      unit: group?.unit ?? pick.unit,
      threshold: group?.threshold ?? pick.threshold,
      members: [...members, { productId, unit, specification: pick.specification, factor: pick.factor }],
    },
    false,
  );
}

function storeGroup(
  familyId: string,
  groups: ReplenishmentGroup[],
  body: Record<string, unknown>,
  remove: boolean,
) {
  const db = getDatabase();

  const index = groups.findIndex((g) => g.id === body.id);
  const current = groups[index];
  if ((remove || body.id !== undefined) && (!current || current.version !== body.version)) {
    invalid('分组已变更，请重新打开后再操作', 409);
  }
  if (remove) groups.splice(index, 1);
  else {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const unit = typeof body.unit === 'string' ? body.unit.trim() : '';
    const threshold = body.threshold;
    if (
      !name ||
      name.length > 40 ||
      !unit ||
      unit.length > 12 ||
      typeof threshold !== 'number' ||
      !Number.isFinite(threshold) ||
      threshold < 0 ||
      threshold > 1e9
    )
      invalid('请检查分组名称、单位和补货阈值');
    if (groups.some((g) => g !== current && g.name.toLowerCase() === name.toLowerCase()))
      invalid('该家庭已有同名分组', 409);
    if (!Array.isArray(body.members) || (!body.members.length && !current)) invalid('请至少选择一种物品');
    const sources = stockSources(
      familyId,
      body.members.map((m) => String(m?.productId)),
    );
    const members: Conversion[] = body.members.map((m) => {
      const k = m && sourceKey(m);
      const source = sources.get(k);
      if (!source || source.specification !== m.specification) invalid('物品重复或规格已变更，请重新选择', 409);
      sources.delete(k);
      if (typeof m.factor !== 'number' || !Number.isFinite(m.factor) || m.factor < 1e-9 || m.factor > 1e9)
        invalid('请填写有效的换算数量');
      return {
        productId: source.productId,
        unit: source.unit,
        specification: source.specification,
        factor: m.factor,
      };
    });
    const group = {
      id: current?.id ?? createId('group'),
      version: (current?.version ?? 0) + 1,
      name,
      unit,
      threshold,
      members,
    };
    if (current) groups[index] = group;
    else groups.push(group);
  }
  db.prepare(
    `INSERT INTO app_settings(setting_key,value_json) VALUES(?,?)
      ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=CURRENT_TIMESTAMP`,
  ).run(key(familyId), JSON.stringify(groups));
}
