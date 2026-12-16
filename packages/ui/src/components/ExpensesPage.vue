<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, ChevronUp, RotateCcw } from '@lucide/vue';
import LocationTreePicker from './form/LocationTreePicker.vue';
import { request } from '../utils/api';
import FormSelect from './form/FormSelect.vue';
import DateField from './form/DateField.vue';
import ListPagination from './ListPagination.vue';
import ModalFrame from './form/ModalFrame.vue';
import { expenseMeasures, expenseRanges, expenseSorts, type ExpenseStats } from '../../../shared/expenses';

const props = defineProps<{ familyId: string; canManage: boolean; description: string }>();
const range = ref('month'), measure = ref('actual'), type = ref(''), category = ref(''), location = ref(''), currency = ref(''), brand = ref(''), sort = ref('occurredAt'), direction = ref<'asc'|'desc'>('desc'), search = ref('');
const amountMin = ref(''), amountMax = ref('');
const more = ref(false), loading = ref(false), error = ref(''), data = ref<ExpenseStats | null>(null);
let sequence = 0, debounce: ReturnType<typeof setTimeout> | undefined;
const ranges = Object.entries(expenseRanges).map(([value, label]) => ({value, label}));
const measures = Object.entries(expenseMeasures).map(([value, label]) => ({value, label}));
const sorts = Object.entries(expenseSorts).map(([value, label]) => ({value, label}));
const totalText = computed(() => (data.value?.total || []).map(item => `${item.currency} ${(item.amountCents / 100).toFixed(2)}`).join(' / ') || '暂无金额');
const activeCount = computed(() => [range.value !== 'month', type.value, category.value, location.value, currency.value, brand.value, amountMin.value, amountMax.value, search.value, measure.value !== 'actual'].filter(Boolean).length);
const dateError = computed(() => range.value === 'custom' && (!/^\d{4}-\d{2}-\d{2}$/.test(from.value) || !/^\d{4}-\d{2}-\d{2}$/.test(to.value) || from.value > to.value));
const from = ref(''), to = ref('');
const emptyMessage = computed(() => data.value?.recordTotal ? '' : '当前条件暂无费用记录');
function reset() {
  type.value = category.value = location.value = currency.value = brand.value = amountMin.value = amountMax.value = search.value = '';
  measure.value = 'actual'; range.value = 'month'; from.value = to.value = '';
}
function params() {
  const query = new URLSearchParams({familyId: props.familyId, range: range.value, measure: measure.value, sort: sort.value, direction: direction.value, q: search.value});
  for (const [key, value] of Object.entries({types: type.value, categoryIds: category.value, locationIds: location.value, currencies: currency.value, brands: brand.value, amountMin: amountMin.value, amountMax: amountMax.value})) if (value) query.set(key, value);
  if (range.value === 'custom') { query.set('from', from.value); query.set('to', to.value); }
  return query;
}
async function load() {
  if (dateError.value) return;
  const seq = ++sequence;
  loading.value = true; error.value = '';
  try {
    const result = await request<ExpenseStats>(`expenses?${params()}`);
    if (seq === sequence) data.value = result;
  } catch (cause) {
    if (seq === sequence) error.value = cause instanceof Error ? cause.message : '读取费用统计失败';
  } finally { if (seq === sequence) loading.value = false; }
}
watch(() => props.familyId, () => { data.value = null; reset(); void load(); }, { immediate: true });
watch([range, measure, type, category, location, currency, brand, sort, direction], () => void load());
watch(type, () => {
  if (category.value && !data.value?.categories.some(item => item.id === category.value && (!type.value || item.type === type.value))) category.value = '';
});
watch([amountMin, amountMax, search], () => { clearTimeout(debounce); debounce = setTimeout(() => void load(), 300); });
watch([from, to], () => { if (range.value === 'custom') void load(); });
const typeOptions = computed(() => [{value:'',label:'全部类型'}, ...(data.value?.types || []).map(item => ({value:item.id,label:item.label}))]);
const categoryOptions = computed(() => [{value:'',label:'全部品类'}, ...(data.value?.categories || []).filter(item => !type.value || item.type === type.value).map(item => ({value:item.id,label:item.label}))]);
const locations = computed(() => (data.value?.locations || []).filter(item => item.id).map(item => ({id:item.id,name:item.label,nodeName:item.nodeName,parentId:item.parentId})));
const currencyOptions = computed(() => [{value:'',label:'全部币种'}, ...(data.value?.currencies || []).map(item => ({value:item,label:item}))]);
const brandOptions = computed(() => [{value:'',label:'全部品牌'}, ...(data.value?.brands || []).map(item => ({value:item,label:item}))]);
function amount(cents: number) { return (cents / 100).toFixed(2); }
</script>
<template>
  <section class="expenses-page" aria-label="费用统计">
    <div class="expense-heading"><p>{{ description }}</p><button class="secondary-action expense-reset" type="button" :disabled="!activeCount" @click="reset"><RotateCcw :size="14" aria-hidden="true"/><span>清除条件</span></button></div>
    <div class="expense-filters">
      <FormSelect v-model="range" aria-label="统计时间" :options="ranges" />
      <FormSelect v-model="type" aria-label="物品类型" :options="typeOptions" />
      <FormSelect v-model="measure" aria-label="统计口径" :options="measures" />
      <button class="secondary-action" type="button" :aria-expanded="more" @click="more = !more">更多筛选<span v-if="activeCount">{{ activeCount }}</span><ChevronUp v-if="more" :size="14"/><ChevronDown v-else :size="14"/></button>
    </div>
    <div v-if="range === 'custom'" class="expense-custom-range"><DateField v-model="from" aria-label="开始日期"/><DateField v-model="to" aria-label="结束日期"/></div>
    <ModalFrame :open="more" title="费用筛选" description="类型是物品大类，品类是该类型下的具体分类。" compact panel-class="stock-form-modal" @close="more = false">
      <div class="expense-more-form stock-modal-content">
        <div class="field"><span>品类</span><FormSelect v-model="category" aria-label="费用品类" :options="categoryOptions" /></div>
        <div class="field"><span>地点</span><LocationTreePicker v-model="location" aria-label="费用地点" :locations="locations" empty-label="全部地点"/><small class="muted">选择上级位置时包含其下所有位置。</small></div>
        <div class="field"><span>币种</span><FormSelect v-model="currency" aria-label="费用币种" :options="currencyOptions" /></div>
        <div class="field"><span>品牌</span><FormSelect v-model="brand" aria-label="费用品牌" :options="brandOptions" /></div>
        <label class="field"><span>最低金额</span><input v-model="amountMin" type="number" min="0" inputmode="decimal" aria-label="最低金额" /></label>
        <label class="field"><span>最高金额</span><input v-model="amountMax" type="number" min="0" inputmode="decimal" aria-label="最高金额" /></label>
        <label class="field"><span>搜索费用记录</span><input v-model="search" type="search" placeholder="名称、品牌、品类" aria-label="搜索费用记录" /></label>
      </div>
    </ModalFrame>
    <p v-if="error" class="form-error" role="alert">{{ error }}<button class="secondary-action" type="button" @click="load">重试</button></p>
    <div v-if="data" class="expense-summary">
      <div class="expense-total"><span>{{ expenseRanges[range as keyof typeof expenseRanges] }} · {{ expenseMeasures[measure as keyof typeof expenseMeasures] }}</span><strong>{{ totalText }}</strong><small>共 {{ data.recordTotal }} 条记录 · 各币种分别统计</small></div>
      <p v-if="data.missingPriceCount" class="muted">有 {{ data.missingPriceCount }} 条记录未填写价格，未计入金额。</p>
    </div>
    <div v-if="data&&(data.byType.length||data.byCategory.length)" class="expense-analysis">
      <section v-if="data.byType.length" class="data-section"><h3>按类型</h3><div v-for="row in data.byType" :key="row.id" class="expense-bar"><span>{{ row.label }}</span><i><i :style="{width: (row.amountCents / Math.max(...data.byType.map(item => item.amountCents), 1) * 100) + '%'}"/></i><span>{{ amount(row.amountCents) }} · {{ row.count }} 条</span></div></section>
      <section v-if="data.byCategory.length" class="data-section"><h3>按品类</h3><div v-for="row in data.byCategory.slice(0, 10)" :key="row.id" class="expense-bar"><span>{{ row.label }}</span><i><i :style="{width: (row.amountCents / Math.max(...data.byCategory.map(item => item.amountCents), 1) * 100) + '%'}"/></i><span>{{ amount(row.amountCents) }} · {{ row.count }} 条</span></div></section>
    </div>
    <section v-if="data" class="data-section expense-entries">
      <div class="expense-list-heading"><h3>费用明细</h3><div><FormSelect v-model="sort" aria-label="费用排序" :options="sorts"/><button class="secondary-action" type="button" @click="direction = direction === 'desc' ? 'asc' : 'desc'">{{ direction === 'desc' ? '降序' : '升序' }}</button></div></div>
      <div v-for="item in data.entries" :key="item.id" class="expense-entry"><div><strong>{{ item.name }}</strong><small>{{ item.occurredAt }} · {{ item.categoryName }} · {{ item.locationName || '未分配' }}</small></div><span>{{ item.currency }} {{ amount(item.amountCents) }}</span></div>
      <p v-if="!data.entries.length" class="expense-empty" role="status">{{ emptyMessage }}</p>
      <p v-else-if="data.recordTotal > data.entries.length" class="muted">当前显示前 {{ data.entries.length }} 条，共 {{ data.recordTotal }} 条。</p>
      <ListPagination :page="1" :total="data.recordTotal" :page-size="100" :pending="loading" label="费用明细分页" />
    </section>
  </section>
</template>
<style scoped>
.expenses-page{display:grid;gap:14px;min-width:0}.expense-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0}.expense-heading p{margin:0;color:var(--muted);font-size:13px;line-height:1.6}.expense-reset{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;white-space:nowrap}.expense-analysis>section:only-child{grid-column:1/-1}.expense-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.expense-filters>.form-select{flex:0 1 180px;min-width:0;width:auto}.expense-filters>.secondary-action{flex:0 0 auto;min-width:0;width:auto;justify-content:center}
.expense-filters>.form-select{height:var(--filter-control-height)}.expense-filters :deep(.form-select-trigger){height:var(--filter-control-height);min-height:var(--filter-control-height);box-sizing:border-box}.expense-filters>.secondary-action{height:var(--filter-control-height);min-height:var(--filter-control-height)}
.expense-custom-range :deep(.date-field-trigger){height:var(--filter-control-height);min-height:var(--filter-control-height);box-sizing:border-box}.expense-custom-range{display:flex;gap:10px;flex-wrap:wrap}.expense-summary{display:grid;gap:8px;padding:18px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.expense-total{display:grid;gap:8px}.expense-total>span,.expense-total>small{color:var(--muted);font-size:12px}.expense-total>strong{font-size:24px;color:var(--text);overflow-wrap:anywhere}.expense-analysis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.expense-analysis section{padding:16px}.expense-analysis h3,.expense-list-heading h3{margin:0;font-size:14px}.expense-bar{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:12px}.expense-bar>span:first-child{width:80px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.expense-bar>i{flex:1;height:8px;border-radius:5px;background:var(--surface-soft);overflow:hidden}.expense-bar>i>i{display:block;height:100%;background:var(--green)}.expense-bar>span:last-child{min-width:86px;text-align:right;font-variant-numeric:tabular-nums}.expense-entries{padding:16px}.expense-list-heading{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.expense-list-heading>div{display:flex;gap:8px;align-items:center}.expense-entry{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}.expense-entry>div{min-width:0}.expense-entry strong{display:block;font-size:14px;overflow-wrap:anywhere}.expense-entry small{display:block;margin-top:4px;color:var(--muted);font-size:11px}.expense-entry>span{white-space:nowrap;font-weight:600;font-variant-numeric:tabular-nums}.expense-empty{text-align:center;color:var(--muted);padding:30px 0}.expense-more-form{display:grid;gap:14px;padding:16px 18px 18px}.expense-more-form .field{min-width:0}
@media(max-width:760px){.expense-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.expense-filters>.form-select,.expense-filters>.secondary-action{width:100%}.expense-analysis{grid-template-columns:1fr}.expense-total>strong{font-size:21px}.expense-bar{gap:7px}.expense-bar>span:first-child{width:70px}.expense-bar>span:last-child{min-width:78px}.expense-list-heading{align-items:flex-start}.expense-entries{padding:12px}}
</style>
