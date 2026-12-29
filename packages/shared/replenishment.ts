export type StockSource = {
  productId: string;
  categoryId: string;
  name: string;
  brand: string | null;
  specification: string | null;
  unit: string;
  quantity: number;
  lowStockThreshold: number | null;
};
export type GroupSelection = {
  id?: string;
  version?: number;
  name: string;
  unit: string;
  threshold: number;
  factor: number;
  sourceUnit: string;
  specification: string | null;
};
export type PickerItem = {
  productId?: string;
  name: string;
  brand?: string | null;
  specification?: string | null;
  unit: string;
};
export type Conversion = Pick<StockSource, 'productId' | 'unit' | 'specification'> & { factor: number };
export type ReplenishmentGroup = {
  id: string;
  version: number;
  name: string;
  unit: string;
  threshold: number;
  members: Conversion[];
};
export type GroupSummary = ReplenishmentGroup & { quantity: number; incomplete: boolean; low: boolean };
export type ReplenishmentData = { groups: GroupSummary[]; products: StockSource[] };
export const sourceKey = (row: Pick<StockSource, 'productId' | 'unit'>) =>
  JSON.stringify([row.productId, row.unit]);

const measures = new Map<string, [string, number]>([
  ['kg', ['g', 1000]],
  ['千克', ['g', 1000]],
  ['公斤', ['g', 1000]],
  ['斤', ['g', 500]],
  ['g', ['g', 1]],
  ['克', ['g', 1]],
  ['l', ['ml', 1000]],
  ['升', ['ml', 1000]],
  ['ml', ['ml', 1]],
  ['毫升', ['ml', 1]],
]);

// Only infer a single, unambiguous package size. Never guess a multiplier.
export function suggestFactor(source: Pick<StockSource, 'unit' | 'specification'>, target: string) {
  const from = source.unit.trim().toLowerCase(),
    to = target.trim().toLowerCase();
  if (!to) return;
  if (from === to) return 1;
  const dest = measures.get(to);
  const direct = measures.get(from);
  if (direct) return dest && direct[0] === dest[0] ? direct[1] / dest[1] : undefined;
  const match = source.specification
    ?.trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*([a-z\u4e00-\u9fff]+)(?:\s*[/／]\s*([a-z\u4e00-\u9fff]+))?$/);
  if (!match || (match[3] && match[3] !== from) || !Number(match[1])) return;
  if (match[2] === to) return Number(match[1]);
  const size = measures.get(match[2]);
  if (size && dest && size[0] === dest[0]) return (Number(match[1]) * size[1]) / dest[1];
}

export function summarizeGroup(group: ReplenishmentGroup, sources: Map<string, StockSource>): GroupSummary {
  let total = 0,
    incomplete = false;
  for (const member of group.members) {
    const product = sources.get(sourceKey(member));
    if (!product || product.specification !== member.specification) incomplete = true;
    else total += product.quantity * member.factor;
  }
  const quantity = Number(total.toFixed(9));
  return {
    ...group,
    quantity,
    incomplete,
    low: group.members.length > 0 && !incomplete && quantity <= group.threshold,
  };
}
