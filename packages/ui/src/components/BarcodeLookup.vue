<script setup lang="ts">
import { ref, onBeforeUnmount, onMounted, watch, nextTick } from "vue";
import { request, apiUrl } from "../utils/api";
import QuickCamera from "./QuickCamera.vue";
import { isEmbeddedAndroid, openEmbeddedCamera } from "../utils/camera";
import { ScanBarcode } from "@lucide/vue";
const props = defineProps<{ familyId: string; start?: boolean }>();
const code = defineModel<string>({ required: true });
type Product = {
  productId: string;
  name: string;
  brand: string;
  categoryId: string;
  specification: string;
  unit: string;
  imageId?: string;
  stock: { quantity: number; unit: string }[];
};
type Suggestion = Pick<Product, "name" | "brand" | "specification">;
const suggestion = ref<Suggestion>();
const emit = defineEmits<{ suggest: [value: Suggestion]; select: [product: Product] }>();
const querying = ref(false);
const cameraOpen = ref(false);
const scanning = ref(false);
const message = ref(""),
  text = ref(""),
  match = ref<Product>();
const field = ref<HTMLInputElement>();
let sequence = 0;
function stop() {
  cameraOpen.value = scanning.value = querying.value = false;
  sequence++;
}
watch(
  [code, () => props.familyId],
  () => {
    stop();
    message.value = text.value = "";
    suggestion.value = undefined;
    match.value = undefined;
  },
  { flush: "sync" },
);
onBeforeUnmount(stop);
defineExpose({ stop });
async function lookup(value: string, detected = false) {
  if (querying.value) return;
  stop();
  text.value = message.value = "";
  suggestion.value = undefined;
  match.value = undefined;
  const scanned = value.trim();
  // GS1 Digital Link encodes the GTIN in the /01/ path segment.
  const raw = scanned.match(/^https?:\/\/[^/]+\/01\/(\d{14})(?:[/?#]|$)/i)?.[1] || scanned;
  if (!/^\d{8,14}$/.test(raw)) {
    text.value = raw;
    message.value = "未找到商品编码，可复制内容或手动填写";
    return;
  }
  const prefix = detected ? "已识别条码 " + raw + "。" : "";
  if (detected) {
    try {
      navigator.vibrate?.(60);
    } catch {
      /* Optional haptics */
    }
  }
  const familyId = props.familyId;
  code.value = raw;
  // A camera scan first updates the parent model, which invalidates the old request.
  await nextTick();
  if (familyId !== props.familyId || code.value !== raw || querying.value) return;
  querying.value = true;
  const token = ++sequence;
  message.value = prefix + "正在查询…";
  try {
    const result = await request<{ item?: Product; suggestion?: Suggestion; offline: boolean; notice?: string }>(
      "inventory/barcode?" + new URLSearchParams({ familyId: props.familyId, barcode: raw }),
    );
    if (token !== sequence) return;
    match.value = result.item;
    suggestion.value = result.suggestion;
    message.value =
      prefix +
      (result.notice ||
        (result.offline
          ? "外部查询失败，可手动填写"
          : result.item || result.suggestion
            ? ""
            : "暂未查到商品资料，条码已保留，请填写下方资料"));
  } catch {
    if (token === sequence) message.value = prefix + "查询失败，可重试或手动填写";
  } finally {
    if (token === sequence) querying.value = false;
  }
}
function openCamera(live: boolean) {
  stop();
  message.value = text.value = "";
  scanning.value = live;
  cameraOpen.value = true;
}
function openPicker(event: Event) {
  if (openEmbeddedCamera(event)) openCamera(false);
  else stop();
}
async function manual() {
  stop();
  await nextTick();
  field.value?.focus();
}
async function readPhoto(file: File) {
  stop();
  const token = sequence;
  message.value = "正在识别图片…";
  text.value = "";
  const current = () => token === sequence;
  try {
    const { decodePhoto } = await import("../utils/barcodeDecoder");
    if (!current()) return;
    const result = await decodePhoto(file, current);
    if (!current()) return;
    if (result) await lookup(result, true);
    else message.value = "未识别到条码，请靠近条码、避开反光后重拍，或手动输入";
  } catch {
    if (current()) message.value = "无法读取条码图片，请换图或手动输入";
  }
}
function choose(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) void readPhoto(file);
}
onMounted(() => {
  if (!props.start) return;
  field.value?.scrollIntoView?.({ block: "center" });
  if (isEmbeddedAndroid() || window.matchMedia?.("(pointer: coarse)").matches) openCamera(true);
  else void nextTick(() => field.value?.focus({ preventScroll: true }));
});
</script>
<template>
  <div class="field span-2 lookup">
    <span>商品条码</span>
    <div class="row">
      <input
        ref="field"
        v-model.trim="code"
        inputmode="numeric"
        aria-label="商品条码"
        maxlength="14"
        pattern="[0-9]{8,14}"
        title="请输入 8 至 14 位数字"
        placeholder="扫码或输入编码"
        @keydown.enter.prevent="lookup(code)"
      />
      <button type="button" class="secondary-action" :disabled="querying" @click="lookup(code)">查询</button>
      <button type="button" class="secondary-action" @click="openCamera(true)">
        <ScanBarcode :size="16" />扫码
      </button>
      <label
        >选图<input type="file" accept="image/*" aria-label="选择条码图片" @click="openPicker" @change="choose"
      /></label>
    </div>
    <Teleport to="body">
      <QuickCamera
        v-if="cameraOpen"
        :scanner="scanning"
        @manual="manual"
        @scan="lookup($event, true)"
        @close="stop"
        @confirm="readPhoto"
      />
    </Teleport>
    <small role="status">{{ message }}</small>
    <output v-if="text">{{ text }}</output>
    <div v-if="suggestion" class="row">
      <span>{{ suggestion.name }} {{ suggestion.brand }} {{ suggestion.specification }}</span>
      <button type="button" class="secondary-action" @click="emit('suggest', suggestion)">补全空白项</button>
    </div>
    <div v-if="match" class="row">
      <img v-if="match.imageId" :src="apiUrl('media/' + match.imageId)" alt="" width="40" height="40" />
      <span
        >{{ match.name }} {{ match.specification }} · 库存
        {{ match.stock.map((s) => s.quantity + s.unit).join("、") || "0" }}</span
      >
      <button type="button" class="secondary-action" @click="emit('select', match)">同款补货</button>
    </div>
  </div>
</template>
<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.row > input,
.row > span {
  flex: 1 1 105px;
  min-width: 0;
}
.row label {
  position: relative;
  overflow: hidden;
  color: var(--green);
  padding: 8px 3px;
}
.row label:focus-within {
  outline: 2px solid var(--green);
}
.row label input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.lookup {
  overflow-wrap: anywhere;
  min-width: 0;
}
small:empty {
  display: none;
}
</style>
