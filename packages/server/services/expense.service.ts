import { getDatabase } from '../database/client.ts';
import { locationIds, locationPathSql } from './location-tree.service.ts';
import type { RequestUser } from '../utils/request-user.ts';
import { listFamiliesForUser } from './catalog.service.ts';
import type { ExpenseBreakdownRow, ExpenseCurrencyTotal, ExpenseFilters, ExpenseRecord, ExpenseStats, ExpenseType } from '../../shared/expenses.ts';
import { expenseTypeLabels } from '../../shared/expenses.ts';

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T00:00:00`).getTime());
}
function list(value: unknown) {
  return typeof value === 'string' ? [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))].slice(0, 100) : [];
}
function dateRange(query: Record<string, unknown>, today: string) {
  const range = typeof query.range === 'string' ? query.range : 'month';
  if (range === 'all') return { range, from: '', to: '' };
  if (range === 'custom' && isDate(query.from) && isDate(query.to) && query.from <= query.to) return { range, from: query.from, to: query.to };
  const end = new Date(`${today}T12:00:00Z`);
  const start = new Date(end);
  if (range === 'lastMonth') {
    start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - 1); end.setUTCDate(0);
  } else if (range === 'year') start.setUTCMonth(0, 1);
  else if (range === '30d') start.setUTCDate(start.getUTCDate() - 29);
  else if (range === '90d') start.setUTCDate(start.getUTCDate() - 89);
  else start.setUTCDate(1);
  return { range: ['month','lastMonth','year','30d','90d'].includes(range) ? range : 'month', from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}
function numberBound(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
}
export function parseExpenseFilters(query: Record<string, unknown>, today = new Date().toISOString().slice(0, 10)): ExpenseFilters {
  const measure = query.measure === 'recurring_estimate' ? 'recurring_estimate' : 'actual';
  const direction = query.direction === 'asc' ? 'asc' : 'desc';
  const sort = ['occurredAt','amount','name'].includes(String(query.sort)) ? String(query.sort) : 'occurredAt';
  const min = numberBound(query.amountMin);
  const max = numberBound(query.amountMax);
  return {
    familyId: typeof query.familyId === 'string' ? query.familyId : '',
    ...dateRange(query, today), measure, direction, sort,
    types: list(query.types), categoryIds: list(query.categoryIds), locationIds: list(query.locationIds),
    brands: list(query.brands), currencies: list(query.currencies), amountMinCents: min, amountMaxCents: max,
    q: typeof query.q === 'string' ? query.q.trim().slice(0, 80) : ''
  };
}

type Adapter = (user: RequestUser, filters: ExpenseFilters) => ExpenseRecord[];
function familyId(user: RequestUser, filters: ExpenseFilters) {
  const families = listFamiliesForUser(user);
  return families.find(family => family.id === filters.familyId)?.id || families[0]?.id || 'default-family';
}

const adapters: Record<ExpenseType, Adapter> = {
  goods(user, filters) { return inventory(user, filters, 'goods'); },
  medicine(user, filters) { return inventory(user, filters, 'medicine'); },
  device(user, filters) { return inventory(user, filters, 'device'); },
  wardrobe(user, filters) {
    const rows = getDatabase().prepare(`SELECT i.id, i.name, i.price_cents AS price, i.created_at AS createdAt, p.owner_user_id AS ownerId, p.name AS profileName, i.category_key AS categoryKey, COALESCE(b.name,'') AS brand, i.location_id AS locationId, CASE WHEN EXISTS(SELECT 1 FROM family_members lm WHERE lm.family_id=l.family_id AND lm.user_id=?) THEN ${locationPathSql('l')} ELSE '' END AS locationName FROM wardrobe_items i JOIN wardrobe_profiles p ON p.id=i.profile_id LEFT JOIN wardrobe_brands b ON b.id=i.brand_id LEFT JOIN locations l ON l.id=i.location_id WHERE i.deleted_at IS NULL AND p.deleted_at IS NULL AND (p.owner_user_id=? OR EXISTS(SELECT 1 FROM wardrobe_profile_shares s JOIN family_members fm ON fm.family_id=s.family_id AND fm.user_id=? JOIN family_members owner ON owner.family_id=s.family_id AND owner.user_id=p.owner_user_id WHERE s.profile_id=p.id))`).all(user.id, user.id, user.id) as Array<{id:string;name:string;price:number|null;createdAt:string;profileName:string;categoryKey:string;brand:string;locationId:string|null;locationName:string}>;
    return rows.map(row => ({ id:`wardrobe:${row.id}`, sourceType:'wardrobe' as const, sourceId:row.id, name:row.name, occurredAt:row.createdAt.slice(0,10), amountCents:row.price ?? 0, currency:'CNY', quantity:1, unit:'件', familyId:familyId(user, filters), categoryId:row.categoryKey, categoryName:'衣橱', locationId:row.locationId || '', locationName:row.locationName, brand:row.brand, status:'active' }));
  },
  subscription(user, filters) {
    const id = familyId(user, filters);
    if (filters.measure === 'actual') {
      const rows = getDatabase().prepare(`SELECT id,subscription_id AS subscriptionId,subscription_name AS name,category_key AS categoryKey,amount_cents AS amount,currency,paid_at AS paidAt FROM subscription_payments WHERE family_id=?`).all(id) as Array<{id:string;subscriptionId:string;name:string;categoryKey:string;amount:number;currency:string;paidAt:string}>;
      return rows.map(row => ({
        id:`payment:${row.id}`, sourceType:'subscription' as const, sourceId:row.subscriptionId, name:row.name, occurredAt:row.paidAt,
        amountCents:row.amount, currency:row.currency, quantity:1, unit:'次', familyId:id,
        categoryId:row.categoryKey, categoryName:'订阅与会员', locationId:'', locationName:'', brand:'', status:'paid'
      }));
    }
    const rows = getDatabase().prepare(`SELECT id,name,amount_cents AS amount,currency,cycle,next_payment_date AS due,status FROM subscriptions WHERE family_id=?`).all(id) as Array<{id:string;name:string;amount:number;currency:string;cycle:string;due:string;status:string}>;
    const factor:Record<string,number> = {weekly:52,monthly:12,quarterly:4,yearly:1};
    return rows.filter(row => row.status === 'active' && factor[row.cycle]).map(row => ({
      id:`subscription:${row.id}`, sourceType:'subscription' as const, sourceId:row.id, name:row.name, occurredAt:row.due,
      amountCents:Math.round(row.amount * factor[row.cycle]), currency:row.currency, quantity:1, unit:'年',
      familyId:id, categoryId:'subscription', categoryName:'订阅与会员', locationId:'', locationName:'', brand:'', status:row.status
    }));
  }
};
function inventory(user: RequestUser, filters: ExpenseFilters, kind: 'goods' | 'medicine' | 'device') {
  const id = familyId(user, filters);
  const rows = getDatabase().prepare(`SELECT b.id,p.name,p.family_id AS familyId,p.category_id AS categoryId,c.name AS categoryName,c.system_key AS categoryKey,COALESCE(p.brand,'') AS brand,b.purchased_at AS purchasedAt,b.current_quantity AS quantity,b.unit_price AS price,b.unit,b.status,b.location_id AS locationId,COALESCE(${locationPathSql('l')},'未分配') AS locationName FROM inventory_batches b JOIN products p ON p.id=b.product_id JOIN category_templates c ON c.id=p.category_id LEFT JOIN locations l ON l.id=b.location_id WHERE p.family_id=? AND p.deleted_at IS NULL AND b.unit_price IS NOT NULL`).all(id) as Array<{id:string;name:string;familyId:string;categoryId:string;categoryName:string;categoryKey:string;brand:string;purchasedAt:string|null;quantity:number;price:number;unit:string;status:string;locationId:string;locationName:string}>;
  const quantityByBatch = new Map<string, number>();
  for (const row of rows) {
    const transaction = getDatabase().prepare("SELECT COALESCE(SUM(quantity),0) AS quantity FROM inventory_transactions WHERE batch_id=? AND transaction_type='stock_in'").get(row.id) as {quantity:number};
    quantityByBatch.set(row.id, Number(transaction.quantity));
  }
  const assetIds = new Set((getDatabase().prepare('SELECT batch_id FROM inventory_assets').all() as Array<{batch_id:string}>).map(row => row.batch_id));
  return rows.filter(row => kind === 'device' ? assetIds.has(row.id) : kind === 'medicine' ? row.categoryKey === 'medicine' && !assetIds.has(row.id) : row.categoryKey !== 'medicine' && !assetIds.has(row.id)).map(row => ({
    id:`inventory:${row.id}`, sourceType:kind,
    sourceId:row.id, name:row.name, occurredAt:row.purchasedAt || '', amountCents:Math.round(row.price * (quantityByBatch.get(row.id) || 0) * 100), currency:'CNY', quantity:quantityByBatch.get(row.id) || 0, unit:row.unit,
    familyId, categoryId:row.categoryId, categoryName:row.categoryName, locationId:row.locationId, locationName:row.locationName, brand:row.brand, status:row.status
  }));
}

function filterRecords(user: RequestUser, filters: ExpenseFilters) {
  const all: ExpenseRecord[] = [];
  for (const type of Object.keys(adapters) as ExpenseType[]) {
    if (filters.measure === 'recurring_estimate' && type !== 'subscription') continue;
    all.push(...adapters[type](user, filters));
  }
  const q = filters.q.toLowerCase();
  const selectedLocations = new Set(filters.locationIds.flatMap(id => [id, ...locationIds(id)]));
  const result = all.filter(row => {
    if (!row.occurredAt) return false;
    if (filters.from && row.occurredAt < filters.from) return false;
    if (filters.to && row.occurredAt > filters.to) return false;
    if (filters.types.length && !filters.types.includes(row.sourceType)) return false;
    if (filters.categoryIds.length && !filters.categoryIds.includes(row.categoryId)) return false;
    if (filters.locationIds.length && !selectedLocations.has(row.locationId)) return false;
    if (filters.brands.length && !filters.brands.includes(row.brand)) return false;
    if (filters.currencies.length && !filters.currencies.includes(row.currency)) return false;
    if (filters.amountMinCents !== null && row.amountCents < filters.amountMinCents) return false;
    if (filters.amountMaxCents !== null && row.amountCents > filters.amountMaxCents) return false;
    return !q || `${row.name} ${row.brand} ${row.categoryName}`.toLowerCase().includes(q);
  });
  const factor = filters.direction === 'asc' ? 1 : -1;
  result.sort((a, b) => {
    if (filters.sort === 'amount') return (a.amountCents - b.amountCents) * factor || a.id.localeCompare(b.id);
    if (filters.sort === 'name') return a.name.localeCompare(b.name, 'zh-CN') * factor || a.id.localeCompare(b.id);
    return a.occurredAt.localeCompare(b.occurredAt) * factor || a.id.localeCompare(b.id);
  });
  return result;
}
function sum(rows: ExpenseRecord[]): ExpenseCurrencyTotal[] {
  const map = new Map<string, ExpenseCurrencyTotal>();
  for (const row of rows) {
    const value = map.get(row.currency) ?? { currency: row.currency, amountCents: 0, count: 0 };
    value.amountCents += row.amountCents; value.count += 1; map.set(row.currency, value);
  }
  return [...map.values()];
}
function breakdown(rows: ExpenseRecord[], key: (row: ExpenseRecord) => {id: string; label: string}): ExpenseBreakdownRow[] {
  const map = new Map<string, ExpenseBreakdownRow>();
  for (const row of rows) {
    const group = key(row), value = map.get(group.id) ?? { ...group, amountCents: 0, count: 0, missingPriceCount: 0 };
    value.amountCents += row.amountCents; value.count += 1;
    map.set(group.id, value);
  }
  return [...map.values()].sort((a, b) => b.amountCents - a.amountCents || a.label.localeCompare(b.label));
}
export function getExpenseStats(user: RequestUser, query: Record<string, unknown>, today?: string): ExpenseStats {
  const filters = parseExpenseFilters(query, today);
  const entries = filterRecords(user, filters);
  const allCurrencies = new Set<string>();
  for (const type of Object.keys(adapters) as ExpenseType[]) {
    for (const row of adapters[type](user, filters)) allCurrencies.add(row.currency);
  }
  const totals = sum(entries);
  const allRows = filterRecords(user, { ...filters, from: '', to: '', range: 'all', types: [], categoryIds: [], locationIds: [], brands: [], currencies: [], amountMinCents: null, amountMaxCents: null, q: '' });
  const family = listFamiliesForUser(user).find(item => item.id === familyId(user, filters));
  const locationOptions = (family?.locations ?? []).map(location => ({id: location.id, label: location.name, nodeName: location.nodeName, parentId: location.parentId}));
  const trendMap = new Map<string, ExpenseRecord[]>();
  for (const row of entries) {
    const key = row.occurredAt.slice(0, 7);
    trendMap.set(key, [...(trendMap.get(key) ?? []), row]);
  }
  return {
    currencies: [...allCurrencies].sort(),
    types: Object.entries(expenseTypeLabels).map(([id, label]) => ({id, label})),
    categories: [...new Map(allRows.map(row => [row.categoryId, {id: row.categoryId, label: row.categoryName, type: row.sourceType}])).values()],
    locations: locationOptions,
    brands: [...new Set(allRows.map(row => row.brand).filter(Boolean))].sort(),
    total: totals,
    byType: breakdown(entries, row => ({id: row.sourceType, label: expenseTypeLabels[row.sourceType]})),
    byCategory: breakdown(entries, row => ({id: row.categoryId, label: row.categoryName})),
    byLocation: breakdown(entries, row => ({id: row.locationId, label: row.locationName || '未分配'})),
    trend: [...trendMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, rows]) => ({label, totals: sum(rows)})),
    entries: entries.slice(0, 100), recordTotal: entries.length,
    missingPriceCount: entries.filter(row => row.amountCents === 0).length
  };
}
