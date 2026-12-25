<script setup lang="ts">
import { ref, onBeforeUnmount, onMounted, watch, nextTick } from "vue";
import { request, apiUrl } from "../utils/api";
import QuickCamera from "./QuickCamera.vue";
import { openEmbeddedCamera } from "../utils/camera";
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
let startingScanner: Promise<void> | undefined;
const active = ref(false),
  message = ref(""),
  text = ref(""),
  match = ref<Product>();
const video = ref<HTMLVideoElement>(),
  field = ref<HTMLInputElement>();
let controls: { stop: () => void } | undefined,
  sequence = 0;
function stop() {
  cameraOpen.value = false;
  querying.value = false;
  sequence++;
  controls?.stop();
  controls = undefined;
  active.value = false;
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
async function lookup(value: string) {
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
  const familyId = props.familyId;
  code.value = raw;
  // A camera scan first updates the parent model, which invalidates the old request.
  await nextTick();
  if (familyId !== props.familyId || code.value !== raw || querying.value) return;
  querying.value = true;
  const token = ++sequence;
  message.value = "正在查询…";
  try {
    const result = await request<{ item?: Product; suggestion?: Suggestion; offline: boolean; notice?: string }>(
      "inventory/barcode?" + new URLSearchParams({ familyId: props.familyId, barcode: raw }),
    );
    if (token !== sequence) return;
    match.value = result.item;
    suggestion.value = result.suggestion;
    message.value = result.notice || (result.offline
      ? "外部查询失败，可手动填写"
      : result.item || result.suggestion
        ? ""
        : "家庭中暂无该商品，请填写下方资料");
  } catch {
    if (token === sequence) message.value = "查询失败，可重试或手动填写";
  } finally {
    if (token === sequence) querying.value = false;
  }
}
async function scan(file?: File) {
  stop();
  const token = sequence;
  active.value = !file;
  message.value = text.value = "";
  let url = "";
  try {
    const { BrowserMultiFormatReader } = await import("@zxing/browser");
    if (token !== sequence) return;
    const reader = new BrowserMultiFormatReader();
    if (file) {
      url = URL.createObjectURL(file);
      const result = await reader.decodeFromImageUrl(url);
      if (token === sequence) await lookup(result.getText());
    } else {
      const opening = reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } } },
        video.value,
        (result) => {
          if (result && token === sequence) void lookup(result.getText());
        },
      );
      const pending = opening.then(stream => {
        if (token !== sequence) stream.stop();
        else controls = stream;
      });
      startingScanner = pending;
      try { await pending; }
      finally { if (startingScanner === pending) startingScanner = undefined; }
    }
  } catch {
    if (token !== sequence) return;
    stop();
    message.value = file ? "未识别到条码，请换图或手输" : "相机不可用，请从相册选图或手输";
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}
async function openPicker(event: Event) {
  const embedded = openEmbeddedCamera(event);
  stop();
  if (!embedded) return;
  const token = sequence;
  // ZXing may still be acquiring the same camera. Release its late stream first.
  if (startingScanner) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        startingScanner.catch(() => undefined),
        new Promise<void>(resolve => { timer = setTimeout(resolve, 1000); }),
      ]);
    } finally { clearTimeout(timer); }
  }
  if (token === sequence) cameraOpen.value = true;
}
function readPhoto(file: File) {
  if (!cameraOpen.value) return;
  void scan(file);
}
function choose(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file) void scan(file);
}
onMounted(() => {
  if (!props.start) return;
  field.value?.scrollIntoView?.({ block: "center" });
  if (window.matchMedia?.("(pointer: coarse)").matches) void scan();
  else void nextTick(() => field.value?.focus({preventScroll:true}));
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
      <button type="button" class="secondary-action" @click="active ? stop() : scan()">
        <ScanBarcode :size="16" />{{ active ? "停止" : "扫码" }}
      </button>
      <label>选图<input type="file" accept="image/*" aria-label="选择条码图片" @click="openPicker" @change="choose" /></label>
    </div>
    <Teleport to="body">
      <QuickCamera v-if="cameraOpen" @close="stop" @confirm="readPhoto" />
    </Teleport>
    <video v-if="active" ref="video" muted playsinline autoplay />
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
video {
  width: 100%;
  max-height: 30vh;
  background: var(--surface-soft);
}
.lookup {
  overflow-wrap: anywhere;
  min-width: 0;
}
small:empty {
  display: none;
}
</style>
