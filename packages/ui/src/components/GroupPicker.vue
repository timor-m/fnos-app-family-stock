<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { Plus } from '@lucide/vue';
import ModalFrame from './form/ModalFrame.vue';
import { request } from '../utils/api';
import {
  sourceKey,
  suggestFactor,
  type GroupSelection,
  type PickerItem,
  type ReplenishmentData,
} from '../../../shared/replenishment';

const props = defineProps<{
  familyId: string;
  items: PickerItem[];
  mode: 'intake' | 'detail' | 'bulk';
  initial?: GroupSelection | null;
}>();
const emit = defineEmits<{ close: []; selected: [selection: GroupSelection]; changed: [] }>();
const data = ref<ReplenishmentData>({ groups: [], products: [] });
const busy = ref(false),
  error = ref(''),
  loaded = ref(false);
const choice = ref(''),
  name = ref(''),
  unit = ref(''),
  threshold = ref<number | ''>('');
const factors = ref<Array<number | ''>>([]);
const group = computed(() => data.value.groups.find((g) => g.id === choice.value));
const creating = computed(() => choice.value === 'new');
const target = computed(() => (creating.value ? unit.value : group.value?.unit || ''));
const keyOf = (p: PickerItem) => sourceKey({ productId: p.productId || '', unit: p.unit });
const label = (p: PickerItem) => [p.brand, p.name || '新物品', p.specification].filter(Boolean).join(' · ');
const keys = new Set(props.items.map(keyOf));
const sources = computed(() => new Map(data.value.products.map((p) => [keyOf(p), p])));
const items = computed(() =>
  props.mode === 'intake' ? props.items : props.items.map((p) => sources.value.get(keyOf(p))).filter((p) => !!p),
);
const missing = computed(() => items.value.length !== props.items.length);
const joined = computed(() => new Set(group.value?.members.map(sourceKey)));
const additions = computed(() => items.value.filter((p) => !joined.value.has(keyOf(p))));
const removing = computed(() => props.mode === 'detail' && !!group.value && !additions.value.length);
const ready = computed(
  () =>
    !busy.value &&
    !missing.value &&
    !!choice.value &&
    (removing.value ||
      (additions.value.length > 0 &&
        (!creating.value || (!!name.value && !!unit.value && threshold.value !== '')) &&
        additions.value.every((_, i) => Number(factors.value[i]) > 0))),
);
watch(
  [choice, target],
  () => {
    factors.value = additions.value.map(
      (p) => suggestFactor({ unit: p.unit, specification: p.specification || null }, target.value) ?? '',
    );
    error.value = '';
  },
  { flush: 'sync' },
);
async function load() {
  busy.value = true;
  error.value = '';
  try {
    data.value = await request<ReplenishmentData>(
      'replenishment?' + new URLSearchParams({ familyId: props.familyId }),
    );
    loaded.value = true;
    const g = props.initial;
    if (g && !g.id) {
      name.value = g.name;
      unit.value = g.unit;
      threshold.value = g.threshold;
    }
    if (g?.id && data.value.groups.some((item) => item.id === g.id)) choice.value = g.id;
    else if (!data.value.groups.length || (g && !g.id)) choice.value = 'new';
    if (g && g.unit === target.value) factors.value = [g.factor];
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(load);
async function submit() {
  if (!ready.value) return;
  const g = group.value;
  const fields = {
    id: g?.id,
    version: g?.version,
    name: g?.name ?? name.value,
    unit: target.value,
    threshold: g?.threshold ?? Number(threshold.value),
  };
  if (props.mode === 'intake') {
    const p = items.value[0];
    emit('selected', {
      ...fields,
      factor: Number(factors.value[0]),
      sourceUnit: p.unit,
      specification: p.specification?.trim() || null,
    });
    return;
  }
  const existing = g?.members ?? [];
  const members = removing.value
    ? existing.filter((m) => !keys.has(sourceKey(m)))
    : [
        ...existing,
        ...additions.value.map((p, i) => ({
          productId: p.productId,
          unit: p.unit,
          specification: p.specification,
          factor: factors.value[i],
        })),
      ];
  busy.value = true;
  error.value = '';
  try {
    await request('replenishment', {
      method: 'POST',
      body: JSON.stringify({ ...fields, familyId: props.familyId, members }),
    });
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
    nested
    :busy="busy"
    :title="mode === 'detail' ? '管理补货分组' : '加入补货分组'"
    :description="
      items.length === 1 ? label(items[0]) : '已选 ' + items.length + ' 项，同一物品的同单位批次合并统计'
    "
    panel-class="stock-form-modal"
    @close="emit('close')"
  >
    <form class="stock-modal-form" @submit.stop.prevent="submit">
      <div class="stock-modal-content picker">
        <p v-if="!loaded && busy" class="muted">正在读取分组…</p>
        <p v-else-if="missing" class="form-error">所选物品已变化，请返回库存刷新后重试。</p>
        <template v-else-if="loaded">
          <label v-for="g in data.groups" :key="g.id" class="option">
            <input type="radio" name="replenishment" v-model="choice" :value="g.id" />
            <strong>{{ g.name }}</strong>
            <small v-if="g.members.some((m) => keys.has(sourceKey(m)))">{{
              mode === 'bulk' ? '含已加入项' : '已加入'
            }}</small>
            <span>{{ g.unit }}</span>
          </label>
          <button type="button" class="create" :aria-pressed="creating" @click="choice = 'new'">
            <Plus :size="16" />新建补货分组
          </button>
          <div v-if="creating" class="new-group">
            <label class="field"
              ><span>分组名称</span><input v-model.trim="name" maxlength="40" required placeholder="例如：大米"
            /></label>
            <label class="field"
              ><span>统计单位</span><input v-model.trim="unit" maxlength="12" required placeholder="kg、升、包"
            /></label>
            <label class="field"
              ><span>补货阈值</span
              ><input
                v-model.number="threshold"
                type="number"
                inputmode="decimal"
                min="0"
                max="1000000000"
                step="any"
                required
                placeholder="例如：5"
            /></label>
          </div>
          <template v-if="choice">
            <p v-if="removing">移出后不再计入该分组，原库存不变。空分组暂停提醒。</p>
            <p v-else-if="!additions.length">已加入该分组，无需重复添加。</p>
            <template v-else>
              <p>
                请核对换算数量{{ mode === 'intake' ? '，确认入库时一起保存' : '' }}。<span
                  v-if="items.length > additions.length"
                  >已加入的物品会保留原换算。</span
                >
              </p>
              <div v-for="(p, i) in additions" :key="keyOf(p)" class="conversion">
                <strong v-if="items.length > 1">{{ label(p) }}</strong>
                <label
                  >1 {{ p.unit }} =
                  <input
                    v-model.number="factors[i]"
                    type="number"
                    required
                    step="any"
                    min="0.000000001"
                    max="1000000000"
                    inputmode="decimal"
                    :aria-label="label(p) + ' 换算数量'"
                    placeholder="请填写"
                  />{{ target || '统计单位' }}</label
                >
              </div>
            </template>
          </template>
        </template>
      </div>
      <footer class="modal-footer">
        <p v-if="error" role="alert" class="form-error">{{ error }}</p>
        <button class="cancel-button" type="button" :disabled="busy" @click="emit('close')">取消</button>
        <button v-if="!loaded && error" type="button" class="primary-button" @click="load">重试</button>
        <button v-else class="primary-button" :class="{ remove: removing }" type="submit" :disabled="!ready">
          {{ removing ? '确认移出' : creating && mode !== 'intake' ? '新建并加入' : '确认加入' }}
        </button>
      </footer>
    </form>
  </ModalFrame>
</template>
<style scoped>
.picker {
  font-size: var(--type-body);
  overflow-wrap: anywhere;
}
.option,
.create,
.conversion label {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  cursor: pointer;
}
.option,
.conversion {
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.option strong {
  flex: 1;
}
.option input {
  accent-color: var(--green);
  width: 17px;
  height: 17px;
  flex: none;
}
.option span,
.picker p {
  color: var(--muted);
  font-size: var(--type-caption);
}
.option small,
.create {
  color: var(--green);
}
.create {
  background: none;
  border: 0;
  padding: 0;
}
.new-group {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.new-group label:first-child {
  grid-column: 1/-1;
}
.picker p {
  margin: 12px 0 4px;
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
.remove {
  background: var(--danger-button, #a34343);
}
.form-error {
  width: 100%;
}
</style>
