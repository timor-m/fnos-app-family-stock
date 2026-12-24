export const expenseMeasures = {
  actual: '实际支出',
  recurring_estimate: '订阅周期预估'
} as const;
export type ExpenseMeasure = keyof typeof expenseMeasures;
export const expenseTypeLabels:Record<string,string> = {
  goods: '普通物品', medicine: '药品', device: '设备', wardrobe: '衣橱', subscription: '订阅与会员'
};
export type ExpenseType = keyof typeof expenseTypeLabels;

export type ExpenseRecord = {
  id: string;
  sourceType: ExpenseType;
  sourceId: string;
  name: string;
  occurredAt: string;
  amountCents: number;
  currency: string;
  quantity: number;
  unit: string;
  familyId: string;
  categoryId: string;
  categoryName: string;
  locationId: string;
  locationName: string;
  brand: string;
  status: string;
};
export type ExpenseFilters = {
  familyId: string;
  from: string;
  to: string;
  range: string;
  measure: ExpenseMeasure;
  types: string[];
  categoryIds: string[];
  locationIds: string[];
  brands: string[];
  currencies: string[];
  amountMinCents: number | null;
  amountMaxCents: number | null;
  q: string;
  sort: string;
  direction: 'asc' | 'desc';
};
export type ExpenseBreakdownRow = {id: string; label: string; amountCents: number; count: number; missingPriceCount: number};
export type ExpenseCurrencyTotal = {currency: string; amountCents: number; count: number};
export type ExpenseStats = {
  currencies: string[];
  types: Array<{id: string; label: string}>;
  categories: Array<{id: string; label: string; type: string}>;
  locations: Array<{id: string; label: string; nodeName: string; parentId: string | null}>;
  brands: string[];
  total: ExpenseCurrencyTotal[];
  byType: ExpenseBreakdownRow[];
  byCategory: ExpenseBreakdownRow[];
  byLocation: ExpenseBreakdownRow[];
  trend: Array<{label: string; totals: ExpenseCurrencyTotal[]}>;
  entries: ExpenseRecord[];
  recordTotal: number;
  missingPriceCount: number;
};
export const expenseRanges:Record<string,string> = {month:'本月',lastMonth:'上月',year:'本年','30d':'近30天','90d':'近90天',all:'全部',custom:'自定义'};
export const expenseSorts:Record<string,string> = {occurredAt:'发生日期',amount:'金额',name:'名称'};
