<script setup lang="ts">
import { computed, watch } from "vue";
import {
  ArrowRightLeft,
  CircleMinus,
  ClipboardCheck,
  LoaderCircle,
  MapPin,
  PackagePlus,
  Pencil,
  RotateCcw,
  Trash2,
  TriangleAlert
} from "@lucide/vue";
import ChoiceChips from "./form/ChoiceChips.vue";
import ModalFrame from "./form/ModalFrame.vue";
import WhereField from "./form/WhereField.vue";
import QuantityInput from "./QuantityInput.vue";
import { expiryLabel, formatQuantity } from "../utils/format";
import type { InventoryItem, Location } from "../types/api";

type OperationType = "consume" | "discard" | "transfer" | "adjust";
type OperationForm = {
  quantity: number;
  targetQuantity: number;
  toLocationId: string;
  toStoragePlaceId: string;
  reason: string;
};

const props = defineProps<{
  open: boolean;
  item: InventoryItem | null;
  operationType: OperationType;
  form: OperationForm;
  availableTransferLocations: Location[];
  submitting: boolean;
  error: string;
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "submit"): void;
  (event: "select-operation", type: OperationType): void;
  (event: "edit-info"): void;
  (event: "restock"): void;
  (event: "delete"): void;
  (event: "asset"): void;
  (event: "manage-locations"): void;
  (event: "storage-place-created"): void;
}>();

const operationTitle = computed(() => {
  const labels: Record<OperationType, string> = {
    consume: "消耗库存",
    discard: "丢弃库存",
    transfer: "转移库存",
    adjust: "盘点调整"
  };
  return labels[props.operationType];
});

const targetStoragePlaces = computed(
  () => props.availableTransferLocations.find((location) => location.id === props.form.toLocationId)?.storagePlaces || []
);

watch(
  () => props.form.toLocationId,
  () => {
    if (
      props.operationType === "transfer" && props.form.toStoragePlaceId &&
      !targetStoragePlaces.value.some((place) => place.id === props.form.toStoragePlaceId)
    ) {
      props.form.toStoragePlaceId = "";
    }
  }
);

const missingTarget = computed(() => props.operationType === "transfer" && !props.availableTransferLocations.length);
const submitDisabled = computed(() => {
  return props.submitting ||
    (props.operationType === "transfer" && (!props.availableTransferLocations.length || !props.form.toLocationId));
});

const halfQuantity = computed(() => {
  if (!props.item) return 0.01;
  return Math.max(0.01, Number((props.item.quantity / 2).toFixed(2)));
});

const discardReasons = ["过期", "变质", "破损", "送人"];

watch(
  () => [props.open, props.operationType, props.availableTransferLocations.map((location) => location.id).join(",")] as const,
  () => {
    if (!props.open || props.operationType !== "transfer" || props.form.toLocationId) return;
    if (props.availableTransferLocations.length === 1) {
      props.form.toLocationId = props.availableTransferLocations[0].id;
    }
  }
);

function setQuantity(quantity: number) {
  props.form.quantity = quantity;
}

function clearStock() {
  props.form.targetQuantity = 0;
  if (!props.form.reason) props.form.reason = "盘点清零";
}

</script>

<template>
  <ModalFrame :busy="submitting"
    :open="open && !!item"
    :title="operationTitle"
    title-id="operation-title"
    panel-class="operation-modal stock-form-modal"
    @close="emit('close')"
  >
    <form v-if="item" class="intake-form stock-modal-form" @submit.prevent="emit('submit')">
      <div class="stock-modal-content">
        <div v-if="item.trackingMode!=='record'" class="operation-segments" role="tablist" aria-label="库存操作">
          <button
            :class="{ active: operationType === 'consume' }"
            :aria-selected="operationType === 'consume'"
            type="button"
            role="tab"
            :disabled="submitting"
            @click="emit('select-operation', 'consume')"
          >
            <CircleMinus :size="17" />消耗
          </button>
          <button
            :class="{ active: operationType === 'discard' }"
            :aria-selected="operationType === 'discard'"
            type="button"
            role="tab"
            :disabled="submitting"
            @click="emit('select-operation', 'discard')"
          >
            <Trash2 :size="17" />丢弃
          </button>
          <button
            :class="{ active: operationType === 'transfer' }"
            :aria-selected="operationType === 'transfer'"
            type="button"
            role="tab"
            :disabled="submitting"
            @click="emit('select-operation', 'transfer')"
          >
            <ArrowRightLeft :size="17" />转移
          </button>
          <button
            :class="{ active: operationType === 'adjust' }"
            :aria-selected="operationType === 'adjust'"
            type="button"
            role="tab"
            :disabled="submitting"
            @click="emit('select-operation', 'adjust')"
          >
            <ClipboardCheck :size="17" />盘点
          </button>
        </div>

        <div v-if="missingTarget" class="transfer-help">
          <span>转移需要另一个房屋地点</span>
          <button type="button" class="secondary-action" @click="emit('manage-locations')"><MapPin :size="15" />管理地点</button>
        </div>
        <div class="operation-summary">
          <div class="item-symbol">
            <img v-if="item.coverImageUrl" :src="item.coverImageUrl" :alt="item.name" loading="lazy" />
            <template v-else>{{ item.name.slice(0, 1) }}</template>
          </div>
          <div>
            <strong>{{ item.name }}</strong>
            <span>
              {{ item.storagePlaceName ? `${item.locationName}·${item.storagePlaceName}` : item.locationName }} · {{ item.categoryName }}
            </span>
          </div>
          <strong>{{ formatQuantity(item.quantity) }} {{ item.unit }}
            <small v-if="item.daysRemaining != null && item.daysRemaining <= 30" class="status-chip"
              :class="item.daysRemaining < 0 ? 'danger' : 'warning'">{{ expiryLabel(item.daysRemaining) }}</small>
          </strong>
          <div class="operation-summary-actions">
            <button v-if="['digital','tool'].includes(item.categoryKey)" class="edit-info-button" type="button" :disabled="submitting" @click="emit('asset')">设备与保修</button>
            <button class="edit-info-button" type="button" :disabled="submitting" @click="emit('restock')">
              <PackagePlus :size="15" />
              同款补货
            </button>
            <button class="edit-info-button" type="button" :disabled="submitting" @click="emit('edit-info')">
              <Pencil :size="15" />
              编辑信息
            </button>
            <details v-if="!['digital','tool'].includes(item.categoryKey)" class="operation-more">
              <summary>更多</summary>
              <button class="edit-info-button" type="button" :disabled="submitting" @click="emit('asset')">设备与保修</button>
            </details>
          </div>
        </div>

        <div v-if="!missingTarget" class="form-grid operation-fields">
          <div v-if="operationType !== 'adjust'" class="field span-2">
            <span>操作数量 <em>*</em></span>
            <QuantityInput v-model="form.quantity" required :min="0.01" :max="item.quantity" />
            <div v-if="item.quantity > 1" class="choice-chips">
              <button type="button" :class="{ active: form.quantity === 1 }" @click="setQuantity(1)">1{{ item.unit }}</button>
              <button
                v-if="halfQuantity !== 1 && halfQuantity !== item.quantity"
                type="button"
                :class="{ active: form.quantity === halfQuantity }"
                @click="setQuantity(halfQuantity)"
              >
                一半
              </button>
              <button type="button" :class="{ active: form.quantity === item.quantity }" @click="setQuantity(item.quantity)">
                全部
              </button>
            </div>
          </div>

          <div v-else class="field span-2">
            <span>盘点后数量 <em>*</em></span>
            <QuantityInput v-model="form.targetQuantity" required :min="0" />
            <div class="choice-chips">
              <button type="button" :class="{ active: form.targetQuantity === 0 }" @click="clearStock">清零并记下原因</button>
            </div>
          </div>

          <WhereField
            v-if="operationType === 'transfer' && availableTransferLocations.length"
            label="搬到哪里"
            :locations="availableTransferLocations"
            :location-id="form.toLocationId"
            :place-id="form.toStoragePlaceId"
            @update:location-id="form.toLocationId = $event"
            @update:place-id="form.toStoragePlaceId = $event"
            @created="emit('storage-place-created')"
          />

          <div class="field span-2">
            <span>
              原因或备注
              <em v-if="operationType === 'discard' || operationType === 'adjust'">*</em>
            </span>
            <ChoiceChips
              v-if="operationType === 'discard'"
              v-model="form.reason"
              :options="discardReasons"
              aria-label="丢弃原因"
            />
            <textarea
              v-model.trim="form.reason"
              aria-label="原因或备注"
              :required="operationType === 'discard' || operationType === 'adjust'"
              maxlength="200"
              rows="2"
              :placeholder="operationType === 'consume' || operationType === 'transfer' ? '选填，可留空' : operationType === 'discard' ? '点选原因，或自己写一句' : '记录本次盘点原因'"
            ></textarea>
          </div>
        </div>

        <button v-if="!missingTarget" type="button" class="secondary-action operation-delete-action" :disabled="submitting" @click="emit('delete')"><Trash2 :size="16" />删除物品</button>
        <p v-if="error" class="form-error"><TriangleAlert :size="16" />{{ error }}</p>

      </div>
        <footer class="modal-footer">
          <button class="cancel-button" type="button" :disabled="submitting" @click="emit('close')">取消</button>
          <button class="primary-button" type="submit" :disabled="submitDisabled">
            <LoaderCircle v-if="submitting" class="spin" :size="18" />
            <RotateCcw v-else-if="operationType === 'adjust'" :size="18" />
            <ArrowRightLeft v-else-if="operationType === 'transfer'" :size="18" />
            <CircleMinus v-else :size="18" />
            {{ submitting ? "正在处理" : operationTitle }}
          </button>
        </footer>
      </form>
  </ModalFrame>
</template>


<style scoped>
.operation-delete-action {
  display: flex;
  margin-left: auto;
  color: var(--red);
  border-color: var(--red);
}
.operation-delete-action:hover {
  background: var(--red-soft);
}
</style>

<style scoped>
.transfer-help {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:8px 10px;background:var(--amber-soft);color:var(--amber);border-radius:8px;font-size:var(--type-label)}
.operation-more summary {cursor:pointer;display:flex;align-items:center;min-height:36px;padding:0 6px;color:var(--green);font-size:var(--type-label)}
.operation-more[open] {flex-basis:100%}
.operation-summary>strong {display:flex;align-items:center;flex-wrap:wrap;gap:6px}
@media(max-width:760px){
 .operation-summary .operation-summary-actions{grid-column:1/-1;gap:6px;align-items:center}
 .operation-summary .edit-info-button{padding-inline:6px}
}
</style>
