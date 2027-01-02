<script setup lang="ts">
import { useExpiryCalculation } from "../composables/useExpiryCalculation";
import IntakeGroupField from './IntakeGroupField.vue';
import type {GroupSelection} from '../../../shared/replenishment';
import TrackingModeField from './TrackingModeField.vue';
import AssetFields from "./AssetFields.vue";
import type {AssetInput} from "../../../shared/assets";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { Camera, LoaderCircle, PackagePlus, Pencil, TriangleAlert } from "@lucide/vue";
import MedicineIntakeFields from "./MedicineIntakeFields.vue";
import type {MedicineProfile} from "../../../shared/medicine";
import ChannelField from "./form/ChannelField.vue";
import ChoiceChips from "./form/ChoiceChips.vue";
import DateField from "./form/DateField.vue";
import ShelfLifeField from "./form/ShelfLifeField.vue";
import ExpiryDateField from "./form/ExpiryDateField.vue";
import FormField from "./form/FormField.vue";
import ModalFrame from "./form/ModalFrame.vue";
import PriceInput from "./form/PriceInput.vue";
import UnitField from "./form/UnitField.vue";
import WhereField from "./form/WhereField.vue";
import QuantityInput from "./QuantityInput.vue";
import type { Category, Location } from "../types/api";

type ManualIntakeForm = {
  replenishment?:GroupSelection|null;
  asset?:AssetInput;
  medicine:MedicineProfile;
  medicineBatchNumber:string;
  productId?: string;
  separateBatch?: boolean;
  stockQuantity?: number | null;
  stockUnit?: string;
  name: string;
  brand: string;
  categoryId: string;
  locationId: string;
  storagePlaceId: string;
  quantity: number;
  unit: string;
  specification: string;
  purchasedAt: string;
  productionDate: string;
  shelfLifeValue: string;
  shelfLifeUnit: string;
  expirationDate: string;
  unitPrice: string;
  channel: string;
  trackingMode?:'stock'|'record';
  lowStockThreshold: string;
};

const props = defineProps<{
  open: boolean;
  familyId?:string;
  previousName?: string;
  form: ManualIntakeForm;
  categories: Category[];
  locations: Location[];
  submitting: boolean;
  error: string;
}>();

const emit = defineEmits<{
  close: [];
  submit: [another: boolean];
  "switch-photo": [automaticExpiry: boolean];
  "storage-place-created": [];
}>();

const remember = defineModel<boolean>('remember',{default:false});
const content = ref<HTMLElement>();
function submit(event: SubmitEvent) {
  emit('submit',event.submitter?.getAttribute('value')==='continue');
}
watch(()=>props.error,async error=>{
  if(!error)return;
  await nextTick();
  content.value?.querySelector('.form-error')?.scrollIntoView({block:'nearest'});
});
const intakeNameInput = ref<HTMLInputElement | null>(null);
const extraOpen = ref(false);

const selectedCategory = computed(
  () => props.categories.find((category) => category.id === props.form.categoryId) || null
);
const expiry = useExpiryCalculation(() => props.form, () => !!selectedCategory.value?.fields.expirationEnabled);
const categoryOptions = computed(() => props.categories.map((category) => ({ value: category.id, label: category.name })));

function extraHasValue() {
  const form = props.form;
  return Boolean(form.brand || form.specification || form.unitPrice || form.channel);
}

async function focusFirstField() {
  if (!props.open) return;
  extraOpen.value = !props.form.productId && extraHasValue();
  await nextTick();
  if (props.form.productId) {
    const quantity = content.value?.querySelector<HTMLInputElement>('.quantity-unit-row input');
    quantity?.focus({preventScroll:true});
    quantity?.select();
  } else intakeNameInput.value?.focus({preventScroll:true});
}
onMounted(focusFirstField);
watch(() => props.open, focusFirstField);

function onExtraToggle(event: Event) {
  extraOpen.value = (event.target as HTMLDetailsElement).open;
}
</script>

<template>
  <ModalFrame :busy="submitting"
    :open="open"
    :title="form.productId ? '补货' : '文字录入'"
    :description="form.productId ? '沿用商品资料，按实际到期日和价格填写' : '名称、数量、放到哪'"
    title-id="intake-title"
    panel-class="stock-form-modal"
    @close="emit('close')"
  >
    <form class="intake-form stock-modal-form" @submit.prevent="submit">
      <div ref="content" class="stock-modal-content">
      <p v-if="previousName" class="previous-saved" role="status"><span>{{previousName}}</span>已入库，继续录入下一件</p>
      <div v-if="!form.productId" class="intake-mode-switch" role="tablist" aria-label="录入方式">
        <button class="active" type="button" role="tab" aria-selected="true">
          <Pencil :size="16" />
          文字录入
        </button>
        <button type="button" role="tab" aria-selected="false" :disabled="submitting" @click="emit('switch-photo', expiry.source === 'auto')">
          <Camera :size="16" />
          拍照录入
        </button>
      </div>

      <div v-if="form.productId" class="restock-summary">
        <strong>{{form.name}}</strong>
        <span>{{[selectedCategory?.name,form.brand,form.specification].filter(Boolean).join(' · ')}}</span>
        <button type="button" class="inline-link-btn" @click="form.productId = ''">改为新建商品</button>
      </div>

      <div class="form-grid">
        <FormField v-if="!form.productId" label="商品名称" required span>
          <input ref="intakeNameInput" v-model.trim="form.name" required maxlength="80" placeholder="例如：布洛芬缓释胶囊 / 净水器滤芯" />
        </FormField>

        <div v-if="!form.productId" class="field span-2">
          <span>品类 <em>*</em></span>
          <ChoiceChips v-model="form.categoryId" :options="categoryOptions" aria-label="品类" />
        </div>

        <WhereField
          :locations="locations"
          :location-id="form.locationId"
          :place-id="form.storagePlaceId"
          @update:location-id="form.locationId = $event"
          @update:place-id="form.storagePlaceId = $event"
          @created="emit('storage-place-created')"
        />

        <label class="remember-intake">
          <input type="checkbox" v-model="remember" :disabled="submitting" />
          下次记住品类和位置
        </label>
        <div class="quantity-unit-row">
          <FormField label="数量" required>
            <QuantityInput v-model="form.quantity" required :min="0.01" />
          </FormField>
          <UnitField v-model="form.unit" required />
        </div>

        <TrackingModeField v-if="!form.productId && selectedCategory?.key!=='medicine'" v-model="form.trackingMode" />
        <FormField v-if="form.trackingMode!=='record'" label="低库存提醒" span>
          <input v-model="form.lowStockThreshold" min="0" step="0.01" type="number" inputmode="decimal" placeholder="库存不高于此数量时提醒，选填" />
        </FormField>
        <IntakeGroupField v-if="familyId" v-model="form.replenishment" :family-id="familyId" :item="form" :disabled="submitting" />
        <template v-if="form.productId && selectedCategory?.key !== 'medicine' && !form.asset?.managed">
          <small v-if="form.stockQuantity != null && form.unit === form.stockUnit" class="span-2">
            当前 {{ form.stockQuantity }} {{ form.unit }} · 本次增加 {{ form.quantity }} {{ form.unit }} · 合计 {{ Number((form.stockQuantity + Number(form.quantity)).toFixed(9)) }} {{ form.unit }}
          </small>
          <label class="remember-intake span-2">
            <input type="checkbox" v-model="form.separateBatch" />
            单独建批（相同批次默认累加）
          </label>
        </template>

        <MedicineIntakeFields v-if="selectedCategory?.key === 'medicine'" v-model="form.medicine" v-model:batch-number="form.medicineBatchNumber" />
        <template v-if="selectedCategory?.fields.expirationEnabled">
          <FormField label="生产日期">
            <DateField v-model="form.productionDate" aria-label="生产日期" />
          </FormField>
          <ShelfLifeField v-model="form.shelfLifeValue" v-model:unit="form.shelfLifeUnit" />
        </template>
        <ExpiryDateField
          v-if="selectedCategory?.fields.expirationEnabled"
          :model-value="form.expirationDate"
          :source="expiry.source"
          :estimate="expiry.estimate"
          @update:model-value="expiry.specify"
          @restore="expiry.restore"
          :base-date="form.productionDate || form.purchasedAt"
          span
        />

        <details class="extra-fields" :open="extraOpen" @toggle="onExtraToggle">
          <summary>{{ extraOpen ? "收起补充信息" : form.productId ? "购买日期和价格" : "补充品牌和价格（可跳过）" }}</summary>
          <div class="form-grid">
            <FormField v-if="!form.productId" label="品牌">
              <input v-model.trim="form.brand" maxlength="50" placeholder="选填" />
            </FormField>
            <FormField v-if="!form.productId" label="规格">
              <input v-model.trim="form.specification" maxlength="40" placeholder="例如：20粒装" />
            </FormField>
            <FormField label="购买日期">
              <DateField v-model="form.purchasedAt" aria-label="购买日期" />
            </FormField>
            <FormField label="单价">
              <PriceInput v-model="form.unitPrice" />
            </FormField>
            <ChannelField v-model="form.channel" span />
          </div>
        </details>
      </div>

      <AssetFields v-if="form.asset" v-model="form.asset" :category-key="selectedCategory?.key" :quantity="Number(form.quantity)" />

      <p v-if="error" class="form-error" role="alert"><TriangleAlert :size="16" />{{ error }}</p>

      </div>
      <footer class="modal-footer intake-footer">
        <button class="cancel-button" type="button" :disabled="submitting" @click="emit('close')">取消</button>
        <button class="primary-button" type="submit" :disabled="submitting || !form.categoryId || !form.locationId">
          <LoaderCircle v-if="submitting" class="spin" :size="18" />
          <PackagePlus v-else :size="18" />
          {{ submitting ? "正在保存" : "确认入库" }}
        </button>
        <button type="submit" value="continue" class="secondary-action continue-intake"
          :disabled="submitting || !form.categoryId || !form.locationId">入库并继续</button>
      </footer>
    </form>
  </ModalFrame>
</template>

<style scoped>
.intake-form .previous-saved,.restock-summary {
  display:flex;gap:4px;align-items:center;margin:0 0 12px;padding:10px;
  border-radius:8px;background:var(--green-soft);color:var(--green);font-size:var(--type-label);
}
.previous-saved {white-space:nowrap}
.previous-saved span {min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.restock-summary {display:grid;justify-items:start;overflow-wrap:anywhere}
.restock-summary strong {font-size:14px;color:var(--text)}
.restock-summary .inline-link-btn {min-height:36px}
.remember-intake {grid-column:1/-1;display:flex;align-items:center;gap:7px;min-height:36px;color:var(--muted);font-size:var(--type-label);cursor:pointer}
.intake-form .remember-intake input {width:16px;height:16px;min-height:0;margin:0;accent-color:var(--green)}
.intake-footer .continue-intake {color:var(--green);background:var(--green-soft);border-color:transparent;min-height:40px}
@media (max-width:760px) {
  .intake-form .modal-footer.intake-footer {grid-template-columns:minmax(48px,.6fr) 1fr 1.12fr;gap:6px}
  .intake-form .modal-footer.intake-footer button {padding-inline:4px;font-size:13px;white-space:nowrap}
  .intake-footer .primary-button svg {display:none}
}
</style>
