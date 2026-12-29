<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { ChevronRight, Layers, Plus, Trash2 } from '@lucide/vue';
import ModalFrame from './form/ModalFrame.vue';
import { useConfirm } from '../composables/useConfirm';
import { request } from '../utils/api';
import {
  sourceKey,
  suggestFactor,
  type ReplenishmentData,
  type GroupSummary,
  type StockSource,
} from '../../../shared/replenishment';

const props = defineProps<{ familyId: string; initialId: string }>();
const emit = defineEmits<{ close: []; changed: []; restock: [item: StockSource] }>();
const { askConfirm } = useConfirm();
const data = ref<ReplenishmentData>({ groups: [], products: [] });
const busy = ref(false),
  error = ref(''),
  editing = ref(false),
  active = ref('');
const current = computed(() => data.value.groups.find((g) => g.id === active.value));
const sources = computed(() => new Map(data.value.products.map((p) => [sourceKey(p), p])));
const details = computed(() => current.value?.members.map((m) => ({ m, p: sources.value.get(sourceKey(m)) })));
const name = ref(''),
  unit = ref(''),
  threshold = ref<number | ''>(''),
  query = ref('');
const factors = ref<Record<string, number | ''>>({});
const chosen = computed(() => data.value.products.filter((p) => sourceKey(p) in factors.value));
const valid = computed(
  () => chosen.value.length > 0 && chosen.value.every((p) => Number(factors.value[sourceKey(p)]) > 0),
);
const total = computed(() =>
  Number(chosen.value.reduce((sum, p) => sum + p.quantity * Number(factors.value[sourceKey(p)]), 0).toFixed(9)),
);
const matching = computed(() =>
  data.value.products.filter(
    (p) =>
      !(sourceKey(p) in factors.value) &&
      [p.name, p.brand, p.specification, p.unit]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
  ),
);
const title = computed(() =>
  editing.value ? (current.value ? '编辑补货分组' : '新建补货分组') : current.value?.name || '补货分组',
);
const label = (p: StockSource) => [p.brand, p.name, p.specification].filter(Boolean).join(' · ');
watch(
  unit,
  () => {
    for (const p of chosen.value) factors.value[sourceKey(p)] = suggestFactor(p, unit.value) ?? '';
  },
  { flush: 'sync' },
);
function edit(group?: GroupSummary) {
  error.value = '';
  query.value = '';
  factors.value = {};
  name.value = group?.name ?? '';
  unit.value = group?.unit ?? '';
  threshold.value = group?.threshold ?? '';
  for (const m of group?.members ?? []) {
    const p = sources.value.get(sourceKey(m));
    if (p) factors.value[sourceKey(p)] = p.specification === m.specification ? m.factor : '';
  }
  editing.value = true;
}
function back() {
  error.value = '';
  if (editing.value) editing.value = false;
  else if (active.value) active.value = '';
  else emit('close');
}
async function load() {
  busy.value = true;
  error.value = '';
  try {
    data.value = await request<ReplenishmentData>(
      'replenishment?' + new URLSearchParams({ familyId: props.familyId }),
    );
    active.value = props.initialId;
    if (!current.value) active.value = '';
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(load);
async function save(remove = false) {
  if (busy.value) return;
  const group = current.value;
  if (
    remove &&
    (!group ||
      !(await askConfirm({
        title: '删除补货分组？',
        message: '仅删除「' + group.name + '」的分组和提醒，保留物品及库存。',
        confirmText: '删除',
        danger: true,
      })))
  )
    return;
  busy.value = true;
  error.value = '';
  try {
    const body = {
      familyId: props.familyId,
      id: group?.id,
      version: group?.version,
      name: name.value,
      unit: unit.value,
      threshold: threshold.value,
      members: chosen.value.map((p) => ({
        productId: p.productId,
        unit: p.unit,
        specification: p.specification,
        factor: factors.value[sourceKey(p)],
      })),
    };
    data.value = await request<ReplenishmentData>('replenishment', {
      method: remove ? 'DELETE' : 'POST',
      body: JSON.stringify(body),
    });
    editing.value = false;
    active.value = '';
    emit('changed');
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <ModalFrame
    open
    :title="title"
    :busy="busy"
    description="按家庭合计库存，达到或低于阈值时提醒"
    panel-class="stock-form-modal"
    @close="emit('close')"
  >
    <form class="stock-modal-form" @submit.prevent="editing && valid && save()">
      <div :key="editing ? 'edit' : active" class="stock-modal-content replenishment">
        <template v-if="editing">
          <label class="field"
            ><span>分组名称</span><input v-model.trim="name" required maxlength="40" placeholder="例如：大米"
          /></label>
          <div class="pair">
            <label class="field"
              ><span>统计单位</span><input v-model.trim="unit" required maxlength="12" placeholder="kg、升、包"
            /></label>
            <label class="field"
              ><span>补货阈值</span
              ><input
                v-model.number="threshold"
                required
                type="number"
                min="0"
                max="1000000000"
                step="any"
                inputmode="decimal"
                placeholder="例如：5"
            /></label>
          </div>
          <p v-if="current?.incomplete" class="form-warning">请核对变更后的规格。保存后将移除不可用的物品。</p>
          <div class="line heading">
            <strong>已选 {{ chosen.length }} 项</strong
            ><strong v-if="valid && unit">合计 {{ total }} {{ unit }}</strong>
          </div>
          <small>按规格预填，可手动修改。更换统计单位后需重新核对。</small>
          <div v-for="p in chosen" :key="sourceKey(p)" class="member">
            <div class="line">
              <strong>{{ label(p) }}</strong
              ><button
                type="button"
                class="remove"
                :aria-label="'移除 ' + label(p)"
                @click="delete factors[sourceKey(p)]"
              >
                <Trash2 :size="16" />
              </button>
            </div>
            <label class="conversion"
              >1 {{ p.unit }} =
              <input
                v-model.number="factors[sourceKey(p)]"
                type="number"
                required
                step="any"
                min="0.000000001"
                max="1000000000"
                inputmode="decimal"
                :aria-label="label(p) + ' 换算数量'"
                placeholder="请填写"
              />{{ unit || '统计单位' }}</label
            >
            <small>现有 {{ p.quantity }} {{ p.unit }}</small>
          </div>
          <label class="field"
            ><span>从库存选择</span
            ><input v-model="query" type="search" placeholder="搜索物品名称、品牌或规格" @keydown.enter.prevent
          /></label>
          <button
            v-for="p in matching"
            :key="sourceKey(p)"
            type="button"
            class="line row"
            @click="factors[sourceKey(p)] = suggestFactor(p, unit) ?? ''"
          >
            <span
              >{{ label(p) }}<small>现有 {{ p.quantity }} {{ p.unit }}</small></span
            ><Plus :size="17" />
          </button>
          <small v-if="!matching.length">没有其他匹配的库存物品</small>
        </template>
        <template v-else-if="current">
          <div class="line heading">
            <strong>{{ current.incomplete ? '待核对' : current.quantity + ' ' + current.unit }}</strong
            ><span :class="{ 'status-chip warning': current.low }"
              >{{ current.low ? '待补货 · ' : '' }}阈值 {{ current.threshold }} {{ current.unit }}</span
            >
          </div>
          <p v-if="!current.members.length" class="muted">暂无物品，已暂停提醒。可编辑分组添加物品。</p>
          <p v-if="current.incomplete" class="form-warning">
            有物品不可用或规格变更，已暂停分组提醒。请编辑后核对换算。
          </p>
          <div v-for="{ m, p } in details" :key="sourceKey(m)" class="line member">
            <template v-if="p">
              <span
                >{{ label(p)
                }}<small
                  >{{ p.quantity }} {{ p.unit }} ·
                  {{
                    p.specification === m.specification
                      ? '每' + m.unit + '折合 ' + m.factor + ' ' + current.unit
                      : '规格已变更'
                  }}</small
                ></span
              >
              <button type="button" class="secondary-action" @click="emit('restock', p)">补货</button>
            </template>
            <small v-else>物品已不可用</small>
          </div>
        </template>
        <template v-else>
          <p v-if="busy" class="muted">正在加载…</p>
          <div v-else-if="!data.groups.length && !error" class="empty-state compact">
            <Layers :size="28" /><strong>还没有补货分组</strong
            ><small>把不同品牌、规格的大米放在一起，按总重量提醒补货。</small>
          </div>
          <button v-for="g in data.groups" :key="g.id" type="button" class="line row" @click="active = g.id">
            <span
              ><strong>{{ g.name }}</strong
              ><small>{{ g.members.length }} 项 · 阈值 {{ g.threshold }} {{ g.unit }}</small></span
            >
            <span class="amount" :class="{ warn: g.low || g.incomplete }"
              >{{ g.incomplete ? '待核对' : g.quantity + ' ' + g.unit }}<small v-if="g.low">待补货</small></span
            ><ChevronRight :size="16" />
          </button>
        </template>
      </div>
      <footer class="modal-footer" :class="{ 'detail-actions': current && !editing }">
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button v-if="current && !editing" class="remove" type="button" :disabled="busy" @click="save(true)">
          删除分组
        </button>
        <button type="button" class="secondary-action cancel-button" :disabled="busy" @click="back">
          {{ editing ? '取消' : current ? '返回' : '关闭' }}
        </button>
        <button
          v-if="editing"
          class="primary-button"
          :disabled="busy || !valid || !unit || !name || threshold === ''"
          type="submit"
        >
          保存分组
        </button>
        <button v-else-if="error && !current" type="button" class="primary-button" @click="load">重试</button>
        <button v-else class="primary-button" type="button" :disabled="busy" @click="edit(current)">
          {{ current ? '编辑分组' : '新建分组' }}
        </button>
      </footer>
    </form>
  </ModalFrame>
</template>
<style scoped>
.replenishment {
  overflow-wrap: anywhere;
  font-size: var(--type-body);
}
.line,
.conversion {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.field {
  margin: 0 0 14px;
  min-width: 0;
}
.row,
.member {
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
.row,
.remove {
  background: none;
  border: 0;
  cursor: pointer;
  color: var(--text);
}
.row {
  width: 100%;
  text-align: left;
  border-bottom: 1px solid var(--line);
}
.row:hover {
  color: var(--green);
}
.row svg,
.secondary-action {
  flex: none;
}
.amount {
  margin-left: auto;
  text-align: right;
  color: var(--green);
  font-weight: 600;
}
small {
  display: block;
  color: var(--muted);
  font-size: var(--type-caption);
  margin-top: 4px;
  line-height: 1.5;
}
.remove,
.warn,
.warn small {
  color: var(--red);
}
.remove {
  min-height: 36px;
  min-width: 36px;
}
.modal-footer.detail-actions {
  grid-template-columns: 1fr auto auto;
}
.modal-footer.detail-actions .remove {
  margin-right: auto;
  padding-inline: 0;
  justify-self: start;
}
.replenishment > small + .field {
  margin-top: 14px;
}
.heading {
  background: var(--green-soft);
  color: var(--green);
  border-radius: 9px;
  padding: 12px;
}
.conversion {
  justify-content: flex-start;
  margin: 4px 0;
}
.conversion input {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  padding: 8px;
  width: 112px;
  min-width: 0;
  font-size: 16px;
}
.member + .field {
  margin-top: 16px;
}
.modal-footer .form-error {
  width: 100%;
}
</style>
