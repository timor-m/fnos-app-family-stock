<script setup lang="ts">
import { computed } from "vue";
import { computeQuickExpiryDate } from "../../utils/format";
import DateField from "./DateField.vue";

const props = withDefaults(defineProps<{
  modelValue: string;
  source?: "auto" | "manual" | "package" | "saved";
  estimate?: string;
  baseDate?: string;
  span?: boolean;
  required?:boolean;
  error?:string;
}>(), {
  baseDate: "",
  span: false
});

const emit = defineEmits<{
  restore: [];
  "update:modelValue": [value: string];
}>();

const presets = [
  { label: "+3月", months: 3 },
  { label: "+6月", months: 6 },
  { label: "+1年", months: 12 },
  { label: "+2年", months: 24 }
];

const activeMonths = computed(() => {
  const match = presets.find((preset) => computeQuickExpiryDate(props.baseDate, preset.months) === props.modelValue);
  return match?.months ?? 0;
});

function apply(months: number) {
  emit("update:modelValue", computeQuickExpiryDate(props.baseDate, months));
}
</script>

<template>
  <div class="field" :class="{ 'span-2': span }">
    <span>到期日期 <em v-if="required">*</em>
      <small v-if="source && (modelValue || estimate)" class="expiry-source">{{ {auto:"自动计算",manual:"手动指定",package:"包装识别",saved:"已保存"}[source] }}</small>
    </span>
    <div class="expiry-quick-presets expiry-quick-presets-first">
      <button
        v-for="preset in presets"
        :key="preset.months"
        type="button"
        :class="{ active: activeMonths === preset.months }"
        @click="apply(preset.months)"
      >
        {{ preset.label }}
      </button>
    </div>
    <DateField :model-value="modelValue" aria-label="到期日期" @update:model-value="emit('update:modelValue', $event)" />
    <small v-if="estimate && source === 'auto'" class="expiry-note">已计入生产当天，可手动修改</small>
    <small v-else-if="estimate" class="expiry-note">
      <span v-if="estimate !== modelValue">按保质期推算为 {{ estimate }}{{ source === 'package' ? '，请核对包装' : '' }}</span>
      <button type="button" @click="emit('restore')">{{ source === 'package' ? '使用推算日期' : '恢复自动' }}</button>
    </small>
    <small v-if="error" class="inline-field-error" role="alert">{{error}}</small>
  </div>
</template>

<style scoped>
.expiry-source { margin-inline-start: 6px; color: var(--green); font-weight: 500; }
.expiry-note { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; color: var(--muted); }
.expiry-note button { background: transparent; border: 0; padding: 4px 0; color: var(--green); cursor: pointer; text-decoration: underline; }
</style>
