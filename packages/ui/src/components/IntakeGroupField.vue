<script setup lang="ts">
import { ref, watch } from 'vue';
import { Layers, X } from '@lucide/vue';
import GroupPicker from './GroupPicker.vue';
import type { GroupSelection, PickerItem } from '../../../shared/replenishment';
const props = defineProps<{
  familyId: string;
  item: PickerItem & { trackingMode?: string };
  disabled?: boolean;
}>();
const selection = defineModel<GroupSelection | null>();
const open = ref(false),
  needsReview = ref(false);
watch(
  [
    () => props.item.unit,
    () => props.item.specification,
    () => props.item.productId,
    () => props.item.trackingMode,
  ],
  () => {
    const g = selection.value;
    if (
      g &&
      (props.item.trackingMode === 'record' ||
        g.sourceUnit !== props.item.unit ||
        g.specification !== (props.item.specification?.trim() || null))
    ) {
      selection.value = null;
      needsReview.value = props.item.trackingMode !== 'record';
    }
    open.value = false;
  },
);
</script>
<template>
  <div v-if="item.trackingMode !== 'record'" class="span-2 intake-group">
    <button type="button" :disabled="disabled || !item.unit" @click="open = true">
      <Layers :size="15" />{{
        selection
          ? selection.name + ' · 1 ' + item.unit + ' = ' + selection.factor + ' ' + selection.unit
          : needsReview
            ? '规格或单位已变更，重新选择补货分组'
            : '加入补货分组'
      }}
    </button>
    <button
      v-if="selection"
      type="button"
      aria-label="取消加入分组"
      :disabled="disabled"
      @click="selection = null"
    >
      <X :size="16" />
    </button>
    <GroupPicker
      v-if="open"
      mode="intake"
      :initial="selection"
      :family-id="familyId"
      :items="[item]"
      @close="open = false"
      @selected="
        selection = $event;
        needsReview = false;
        open = false;
      "
    />
  </div>
</template>
<style scoped>
.intake-group,
.intake-group button {
  display: flex;
  align-items: center;
  gap: 6px;
}
.intake-group button {
  background: none;
  border: none;
  padding: 0 4px;
  min-height: 32px;
  cursor: pointer;
  color: var(--green);
  font-size: var(--type-caption);
  overflow-wrap: anywhere;
  text-align: left;
}
</style>
