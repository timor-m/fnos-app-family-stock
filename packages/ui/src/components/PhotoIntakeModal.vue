<script setup lang="ts">
import AssetFields from "./AssetFields.vue";
import {emptyAssetInput} from "../../../shared/assets";
import {useConfirm} from "../composables/useConfirm";
import MedicineIntakeFields from "./MedicineIntakeFields.vue";
import {emptyMedicineProfile,type MedicineProfile} from "../../../shared/medicine";
import { ref as overlayRef, toRef } from "vue";
import { useOverlay } from "../composables/useOverlay";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  FileSearch,
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
  UploadCloud,
  X
} from "@lucide/vue";
import ChannelField from "./form/ChannelField.vue";
import ChoiceChips from "./form/ChoiceChips.vue";
import DateField from "./form/DateField.vue";
import ExpiryDateField from "./form/ExpiryDateField.vue";
import PriceInput from "./form/PriceInput.vue";
import ShelfLifeField from "./form/ShelfLifeField.vue";
import WhereField from "./form/WhereField.vue";
import UnitField from "./form/UnitField.vue";
import QuantityInput from "./QuantityInput.vue";
import { apiUrl, request } from "../utils/api";

import type {StoragePlace} from "../types/api";
type Location = { id: string; name: string; isDefault: boolean; storagePlaces?: StoragePlace[] };
type Family = { id: string; name: string; locations: Location[] };
type Category = {
  key?: string;
  id: string;
  name: string;
  fields: { enabled: string[]; defaultUnit: string; expirationEnabled: boolean };
};
type Candidate = {
  id: string;
  basedOnVersion?: number;
  fieldKey: string;
  value: unknown;
  source: string;
  confidence: number | null;
  evidence: {
    imageId?: string;
    lineIds?: string[];
    sourceText?: string;
    ocrConfidence?: number;
  };
};
type Media = {
  id: string;
  imageRole: ImageRole;
  mimeType: string;
};
type Job = {
  id: string;
  imageId: string;
  jobType?: string;
  status: string;
  stage: string | null;
  attempts: number;
  errorMessage: string | null;
};
type OcrResult = {
  id: string;
  imageId: string;
  engine: string;
  modelVersion: string;
  lines: Array<{
    id?: string;
    text?: string;
    confidence?: number;
  }>;
};
type IntakeDetail = {
  id: string;
  version: number;
  status: string;
  processingStage: string | null;
  locationId: string | null;
  categoryId: string | null;
  userValues: Record<string, unknown>;
  media: Media[];
  jobs: Job[];
  ocrResults: OcrResult[];
  candidates: Candidate[];
};
type ImageRole = "product" | "label" | "date";
type UploadState = {
  file: File | null;
  preview: string;
  progress: number;
  state: "idle" | "uploading" | "uploaded" | "failed";
  error: string;
};
const props = defineProps<{
  open: boolean;
  family: Family | null;
  categories: Category[];
  selectedLocationId: string;
  intakeId?: string;
}>();
const emit = defineEmits<{
  close: [];
  updated: [];
  completed: [result?:{batchId:string;productId:string;categoryId:string;name:string}];
  "storage-place-created": [];
  "next-saved": [];
}>();

const {askConfirm}=useConfirm();
let detailSequence=0;
const today = new Date().toISOString().slice(0, 10);
const loading = ref(false);
const submitting = ref(false);
const savingDraft = ref(false);
const reextractingAi = ref(false);
const rerunningOcr = ref(false);
const error = ref("");
const draftId = ref("");
const detail = ref<IntakeDetail | null>(null);
const acceptedCandidateIds = ref(new Set<string>());
const seenCandidateIds = ref(new Set<string>());
const preApplyValues = ref(new Map<string, unknown>());
const hydratedDraftId = ref("");
const recognitionOpen = ref(false);
const purchaseExtraOpen = ref(false);
const captureMode = ref<"quick" | "detailed">("quick");
const fileInputs: Partial<Record<ImageRole, HTMLInputElement>> = {};
let pollTimer: number | null = null;
let saveTimer: number | null = null;
const saveError = ref('');
let savePromise: Promise<boolean> | null = null;
let leavingDraft = false;

const form = ref({
  asset:emptyAssetInput(),
  medicine:emptyMedicineProfile(),
  medicineBatchNumber:"",
  name: "",
  brand: "",
  categoryId: "",
  locationId: "",
  storagePlaceId: "",
  quantity: 1,
  unit: "件",
  specification: "",
  ingredients: "",
  purchasedAt: today,
  productionDate: "",
  shelfLifeValue: "",
  shelfLifeUnit: "month",
  expirationDate: "",
  unitPrice: "",
  channel: "",
  lowStockThreshold: ""
});

const roles: Array<{ key: ImageRole; step: string; title: string; description: string }> = [
  { key: "product", step: "1", title: "商品主体", description: "拍包装正面" },
  { key: "label", step: "2", title: "配料与标签", description: "拍配料或保质期" },
  { key: "date", step: "3", title: "生产日期", description: "拍日期" }
];

const uploads = ref<Record<ImageRole, UploadState>>({
  product: { file: null, preview: "", progress: 0, state: "idle", error: "" },
  label: { file: null, preview: "", progress: 0, state: "idle", error: "" },
  date: { file: null, preview: "", progress: 0, state: "idle", error: "" }
});

const selectedCategory = computed(
  () => props.categories.find((category) => category.id === form.value.categoryId) || null
);
const availableStoragePlaces = computed(
  () => props.family?.locations.find((location) => location.id === form.value.locationId)?.storagePlaces || []
);
const visibleRoles = computed(() =>
  captureMode.value === "quick"
    ? [
        {
          key: "product" as ImageRole,
          step: "1",
          title: "商品或标签",
          description: "也可用订单截图"
        }
      ]
    : roles
);
const hasUploading = computed(() =>
  Object.values(uploads.value).some((item) => item.state === "uploading")
);
const canReview = computed(() =>
  detail.value && (["needs_review", "failed"].includes(detail.value.status) || detail.value.processingStage === "waiting_runtime")
);
const statusInfo = computed(() => {
  const stage = detail.value?.processingStage || "draft";
  const map: Record<string, { label: string; tone: string }> = {
    draft: { label: "等待上传", tone: "neutral" },
    queued: { label: "已保存，等待识别", tone: "notice" },
    waiting_runtime: { label: "未装 OCR · 可手动入库", tone: "warning" },
    ocr_processing: { label: "正在识别照片文字", tone: "notice" },
    rule_parsing: { label: "正在整理识别结果", tone: "notice" },
    ai_queued: { label: "等待 AI 帮忙填表", tone: "notice" },
    ai_processing: { label: "AI 正在帮忙填表", tone: "notice" },
    retry_wait: { label: "等待自动重试", tone: "warning" },
    needs_review: { label: "请核对后入库", tone: "success" },
    failed: { label: "识别失败，可手动填写", tone: "danger" },
    completed: { label: "已完成入库", tone: "success" }
  };
  return map[stage] || map[detail.value?.status || "draft"] || { label: stage, tone: "neutral" };
});
const recognizedLineCount = computed(() =>
  detail.value?.ocrResults.reduce((total, result) => total + result.lines.length, 0) || 0
);
const recognizedCandidateCount = computed(() => detail.value?.candidates.length || 0);
const purchaseExtraFilled = computed(() =>
  Boolean(
    form.value.unitPrice ||
    form.value.channel ||
    (form.value.purchasedAt && form.value.purchasedAt !== today)
  )
);

function onPurchaseExtraToggle(event: Event) {
  purchaseExtraOpen.value = (event.target as HTMLDetailsElement).open;
}
const manualReviewPanel=ref<HTMLElement|null>(null);
function focusManualReview(){manualReviewPanel.value?.scrollIntoView({block:'start',behavior:'smooth'});manualReviewPanel.value?.focus({preventScroll:true});}

/* 未安装 OCR 时上传完成后自动定位到手动填写区（每草稿一次），少一步寻找 */
const autoReviewedDrafts = new Set<string>();
watch(() => detail.value?.processingStage, async (stage) => {
  if (stage !== 'waiting_runtime' || !canReview.value) return;
  const id = draftId.value || detail.value?.id || '';
  if (!id || autoReviewedDrafts.has(id)) return;
  autoReviewedDrafts.add(id);
  await nextTick();
  focusManualReview();
});
const canReextractAi = computed(() =>
  Boolean(
    draftId.value &&
    recognizedLineCount.value > 0 &&
    detail.value &&
    !["completed", "cancelled", "ocr_processing", "ai_queued", "ai_processing"].includes(detail.value.processingStage || detail.value.status)
  )
);
const hasActiveOcrJob = computed(() =>
  Boolean(detail.value?.jobs.some((job) => job.jobType === "ocr" && ["queued", "processing"].includes(job.status)))
);
const hasActiveAiJob = computed(() =>
  Boolean(detail.value?.jobs.some((job) => job.jobType === "ai" && ["queued", "processing"].includes(job.status)))
);
const canRerunOcr = computed(() =>
  Boolean(
    draftId.value &&
    detail.value?.media.length &&
    detail.value &&
    !["completed", "cancelled"].includes(detail.value.status) &&
    !hasActiveOcrJob.value &&
    !hasActiveAiJob.value
  )
);

function reset() {
  detailSequence++;
  saveError.value = '';
  for (const item of Object.values(uploads.value)) {
    if (item.preview.startsWith("blob:")) URL.revokeObjectURL(item.preview);
  }
  error.value = "";
  draftId.value = "";
  detail.value = null;
  hydratedDraftId.value = "";
  acceptedCandidateIds.value = new Set();
  seenCandidateIds.value = new Set();
  preApplyValues.value = new Map();
  recognitionOpen.value = false;
  purchaseExtraOpen.value = false;
  captureMode.value = "quick";
  form.value = {
    asset:emptyAssetInput(),
    medicine:emptyMedicineProfile(),
    medicineBatchNumber:"",
    name: "",
    brand: "",
    categoryId: "",
    locationId:
      props.selectedLocationId ||
      props.family?.locations.find((location) => location.isDefault)?.id ||
      props.family?.locations[0]?.id ||
      "",
    storagePlaceId: "",
    quantity: 1,
    unit: "件",
    specification: "",
    ingredients: "",
    purchasedAt: today,
    productionDate: "",
    shelfLifeValue: "",
    shelfLifeUnit: "month",
    expirationDate: "",
    unitPrice: "",
    channel: "",
    lowStockThreshold: ""
  };
  uploads.value = {
    product: { file: null, preview: "", progress: 0, state: "idle", error: "" },
    label: { file: null, preview: "", progress: 0, state: "idle", error: "" },
    date: { file: null, preview: "", progress: 0, state: "idle", error: "" }
  };
}

function mediaUrl(mediaId: string) {
  return apiUrl(`media/${mediaId}`);
}

function setFromValues(values: Record<string, unknown>) {
  if(values.asset && typeof values.asset==='object')form.value.asset={...emptyAssetInput(),...values.asset};
  if (values.medicine && typeof values.medicine === "object") form.value.medicine={...emptyMedicineProfile(),...values.medicine as MedicineProfile};
  const keys = Object.keys(form.value) as Array<keyof typeof form.value>;
  for (const key of keys) {
    const value = values[key];
    if (key === "quantity" && (typeof value === "string" || typeof value === "number")) {
      const quantity = Number(value);
      form.value.quantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
      continue;
    }
    if (typeof value === "string" || typeof value === "number") {
      (form.value[key] as string | number) = value;
    }
  }
  const shelfLife = values.shelfLife;
  if (shelfLife && typeof shelfLife === "object" && !Array.isArray(shelfLife)) {
    const data = shelfLife as { value?: unknown; unit?: unknown };
    if (typeof data.value === "number") form.value.shelfLifeValue = String(data.value);
    if (typeof data.unit === "string") form.value.shelfLifeUnit = data.unit;
  }
}

function currentFieldValue(fieldKey: string): unknown {
  if (fieldKey === "shelfLife") {
    return {
      value: form.value.shelfLifeValue === "" ? null : Number(form.value.shelfLifeValue),
      unit: form.value.shelfLifeUnit
    };
  }
  if (fieldKey in form.value) {
    return form.value[fieldKey as keyof typeof form.value];
  }
  return undefined;
}

function applyCandidate(candidate: Candidate) {
  if (!preApplyValues.value.has(candidate.id)) {
    preApplyValues.value.set(candidate.id, currentFieldValue(candidate.fieldKey));
  }
  const value = candidate.value;
  if (candidate.fieldKey === "shelfLife" && value && typeof value === "object") {
    const shelfLife = value as { value?: unknown; unit?: unknown };
    form.value.shelfLifeValue = typeof shelfLife.value === "number" ? String(shelfLife.value) : "";
    form.value.shelfLifeUnit = typeof shelfLife.unit === "string" ? shelfLife.unit : "month";
  } else if (candidate.fieldKey in form.value && (typeof value === "string" || typeof value === "number")) {
    const key = candidate.fieldKey as keyof typeof form.value;
    (form.value[key] as string | number) = value;
  }
  acceptedCandidateIds.value = new Set([...acceptedCandidateIds.value, candidate.id]);
}

function revertCandidate(candidate: Candidate) {
  const previous = preApplyValues.value.get(candidate.id);
  if (candidate.fieldKey === "shelfLife") {
    const data = (previous || {}) as { value?: unknown; unit?: unknown };
    form.value.shelfLifeValue = typeof data.value === "number" ? String(data.value) : "";
    form.value.shelfLifeUnit = typeof data.unit === "string" ? data.unit : "month";
  } else if (
    candidate.fieldKey in form.value &&
    (typeof previous === "string" || typeof previous === "number")
  ) {
    const key = candidate.fieldKey as keyof typeof form.value;
    (form.value[key] as string | number) = previous;
  }
  preApplyValues.value.delete(candidate.id);
  const next = new Set(acceptedCandidateIds.value);
  next.delete(candidate.id);
  acceptedCandidateIds.value = next;
}

function toggleCandidate(candidate: Candidate) {
  if (acceptedCandidateIds.value.has(candidate.id)) {
    revertCandidate(candidate);
  } else {
    applyCandidate(candidate);
  }
}

function hydrateDetail(data: IntakeDetail) {
  // Retract removed recognition values only when the user has not edited them.
  const previousCandidates = detail.value?.id === data.id ? detail.value.candidates : [];
  const currentIds = new Set(data.candidates.map(candidate => candidate.id));
  for (const candidate of previousCandidates) {
    if (currentIds.has(candidate.id)) continue;
    if (JSON.stringify(currentFieldValue(candidate.fieldKey)) === JSON.stringify(candidate.value)) {
      if (candidate.fieldKey === "shelfLife") {
        form.value.shelfLifeValue = ""; form.value.shelfLifeUnit = "month";
      } else if (candidate.fieldKey in form.value) {
        (form.value[candidate.fieldKey as keyof typeof form.value] as unknown) = "";
      }
    }
    acceptedCandidateIds.value.delete(candidate.id);
    seenCandidateIds.value.delete(candidate.id);
    preApplyValues.value.delete(candidate.id);
  }

  if (hydratedDraftId.value !== data.id) {
    setFromValues(data.userValues || {});
    hydratedDraftId.value = data.id;
  }
  if (data.media.some((item) => item.imageRole !== "product")) {
    captureMode.value = "detailed";
  }
  if (!form.value.categoryId && data.categoryId) form.value.categoryId = data.categoryId;
  if (!form.value.locationId && data.locationId) form.value.locationId = data.locationId;
  for (const candidate of data.candidates) {
    if (seenCandidateIds.value.has(candidate.id)) continue;
    const current = form.value[candidate.fieldKey as keyof typeof form.value];
    if ((candidate.basedOnVersion === undefined || candidate.basedOnVersion === data.version) && (current === "" || current === undefined)) {
      applyCandidate(candidate);
    }
    seenCandidateIds.value = new Set([...seenCandidateIds.value, candidate.id]);
  }
}

async function loadDetail(showLoader = false) {
  if (!draftId.value) return;
  const id=draftId.value,current=++detailSequence;
  if (showLoader) loading.value = true;
  try {
    const previousStatus = detail.value?.status;
    const data = await request<IntakeDetail>(`intakes/${id}`);
    if(current!==detailSequence || id!==draftId.value || !props.open)return;
    hydrateDetail(data);
    detail.value = data;
    if (previousStatus && previousStatus !== "completed" && data.status === "completed") {
      emit("completed");
    }
    emit("updated");
    schedulePoll();
  } catch (err) {
    if (current === detailSequence && id === draftId.value && props.open)
      error.value = err instanceof Error ? err.message : "草稿加载失败";
  } finally {
    if (current === detailSequence) loading.value = false;
  }
}

function schedulePoll() {
  if (pollTimer) window.clearTimeout(pollTimer);
  const status = detail.value?.status;
  if (!props.open || !draftId.value || ["needs_review", "completed", "cancelled"].includes(status || "")) {
    return;
  }
  pollTimer = window.setTimeout(() => {
    if (document.hidden) {
      schedulePoll();
      return;
    }
    void loadDetail();
  }, 5000);
}

async function ensureDraft() {
  if (draftId.value) return draftId.value;
  if (!props.family?.id) {
    throw new Error("当前家庭不可用");
  }
  const created = await request<IntakeDetail>("intakes", {
    method: "POST",
    body: JSON.stringify({
      familyId: props.family.id,
      locationId: form.value.locationId,
      categoryId: form.value.categoryId,
      userValues: { ...form.value }
    })
  });
  draftId.value = created.id;
  detail.value = created;
  emit("updated");
  return created.id;
}

function saveDraftValues(): Promise<boolean> {
  if (!draftId.value || detail.value?.status === "completed") return Promise.resolve(true);
  if (savePromise) return savePromise;

  const id = draftId.value;
  const payload = () => JSON.stringify({ values: { ...form.value, quantity: Number(form.value.quantity) || 1 } });
  savingDraft.value = true;
  savePromise = (async () => {
    try {
      let body: string;
      do {
        body = payload();
        await request(`intakes/${id}`, { method: "PATCH", body });
      } while (draftId.value === id && body !== payload());
      saveError.value = "";
      return true;
    } catch (err) {
      saveError.value = err instanceof Error ? err.message : "草稿保存失败";
      return false;
    } finally {
      savingDraft.value = false;
      savePromise = null;
    }
  })();
  return savePromise;
}

function loadImageElement(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("图片预处理失败"));
    };
    image.src = objectUrl;
  });
}

async function createCoverThumbnail(file: File) {
  try {
    const image = await loadImageElement(file);
    const size = 120;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context || !image.naturalWidth || !image.naturalHeight) return null;

    const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
    const sourceX = Math.max(0, Math.round((image.naturalWidth - sourceSize) / 2));
    const sourceY = Math.max(0, Math.round((image.naturalHeight - sourceSize) / 2));
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, size, size);

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.78);
    });
  } catch {
    return null;
  }
}

async function uploadWithProgress(intakeId: string, role: ImageRole, file: File) {
  const thumbnail = await createCoverThumbnail(file);
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const data = new FormData();
    data.append("imageRole", role);
    data.append("image", file);
    if (thumbnail) {
      data.append("thumbnail", thumbnail, "cover-120.jpg");
    }
    xhr.open("POST", apiUrl(`intakes/${intakeId}/images`));
    xhr.setRequestHeader("x-family-stock-request", "1");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        uploads.value[role].progress = Math.round((event.loaded / event.total) * 100);
      }
    };
    xhr.onerror = () => reject(new Error("图片上传失败，请检查网络"));
    xhr.onload = () => {
      let payload: { ok: boolean; error?: { message?: string }; statusMessage?: string } | null = null;
      try {
        payload = JSON.parse(xhr.responseText) as { ok: boolean; error?: { message?: string }; statusMessage?: string };
      } catch {
        reject(new Error("服务器返回了无效响应"));
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300 || !payload.ok) {
        reject(new Error(payload.error?.message || payload.statusMessage || "图片上传失败"));
        return;
      }
      resolve();
    };
    xhr.send(data);
  });
}

async function selectImage(role: ImageRole, event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  // iPhone 拍照输出 HEIC，部分 WebView 不转码直接交付；按类型或扩展名识别，服务端统一转 JPEG
  const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
  const heicByName = /\.(heic|heif)$/i.test(file.name) && (!file.type || file.type === "application/octet-stream");
  if (!allowedTypes.includes(file.type) && !heicByName) {
    uploads.value[role].error = "仅支持 JPEG、PNG、WebP 和 HEIC 照片";
    uploads.value[role].state = "failed";
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    uploads.value[role].error = "图片不能超过 12 MB";
    uploads.value[role].state = "failed";
    return;
  }

  const oldPreview = uploads.value[role].preview;
  if (oldPreview.startsWith("blob:")) URL.revokeObjectURL(oldPreview);
  uploads.value[role] = {
    file,
    preview: URL.createObjectURL(file),
    progress: 0,
    state: "uploading",
    error: ""
  };
  error.value = "";

  try {
    detailSequence++;
    if (pollTimer) window.clearTimeout(pollTimer);
    if (saveTimer) window.clearTimeout(saveTimer);
    const intakeId = await ensureDraft();
    if (!await saveDraftValues()) throw new Error(saveError.value || "草稿尚未保存，请重试");
    await uploadWithProgress(intakeId, role, file);
    uploads.value[role].state = "uploaded";
    uploads.value[role].progress = 100;
    await loadDetail();
  } catch (err) {
    uploads.value[role].state = "failed";
    uploads.value[role].error = err instanceof Error ? err.message : "图片上传失败";
  }
}

function setFileInput(role: ImageRole, el: Element | null) {
  if (el instanceof HTMLInputElement) {
    fileInputs[role] = el;
  }
}

function retryUpload(role: ImageRole) {
  uploads.value[role].error = "";
  uploads.value[role].state = "idle";
  fileInputs[role]?.click();
}

async function retryJobs() {
  if (!draftId.value) return;
  submitting.value = true;
  error.value = "";
  try {
    await request(`intakes/${draftId.value}/retry`, { method: "POST", body: "{}" });
    await loadDetail();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "重试失败";
  } finally {
    submitting.value = false;
  }
}

async function rerunOcr() {
  if (!draftId.value || rerunningOcr.value) return;
  rerunningOcr.value = true;
  error.value = "";
  try {
    if (!await saveDraftValues()) return;
    await request(`intakes/${draftId.value}/ocr/rerun`, { method: "POST", body: "{}" });
    acceptedCandidateIds.value = new Set();
    seenCandidateIds.value = new Set();
    preApplyValues.value = new Map();
    recognitionOpen.value = true;
    await loadDetail();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "重新 OCR 识别失败";
  } finally {
    rerunningOcr.value = false;
  }
}

async function reextractAi() {
  if (!draftId.value || reextractingAi.value) return;
  reextractingAi.value = true;
  error.value = "";
  try {
    if (!await saveDraftValues()) return;
    await request(`intakes/${draftId.value}/ai/reextract`, { method: "POST", body: "{}" });
    acceptedCandidateIds.value = new Set();
    seenCandidateIds.value = new Set();
    preApplyValues.value = new Map();
    await loadDetail();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "重新 AI 提取失败";
  } finally {
    reextractingAi.value = false;
  }
}

async function completeIntake() {
  if (!draftId.value) return;
  submitting.value = true;
  error.value = "";
  try {
    const allCandidateIds = detail.value?.candidates.map((item) => item.id) || [];
    const accepted = [...acceptedCandidateIds.value];
    const result=await request<{batchId:string;productId:string}>(`intakes/${draftId.value}/complete`, {
      method: "POST",
      body: JSON.stringify({
        values: {
          ...form.value,
          quantity: Number(form.value.quantity) || 1,
          shelfLifeValue: form.value.shelfLifeValue || null,
          shelfLifeUnit: form.value.shelfLifeValue ? form.value.shelfLifeUnit : null
        },
        acceptedCandidateIds: accepted,
        rejectedCandidateIds: allCandidateIds.filter((id) => !accepted.includes(id))
      })
    });
    emit("completed",{...result,categoryId:form.value.categoryId,name:form.value.name});
    emit("updated");
    emit("close");
  } catch (err) {
    error.value = err instanceof Error ? err.message : "确认入库失败";
  } finally {
    submitting.value = false;
  }
}

async function finishDraft(captureNext: boolean) {
  if (leavingDraft || hasUploading.value || submitting.value) return;
  leavingDraft = true;
  try {
    if (saveTimer) window.clearTimeout(saveTimer);
    if (!await saveDraftValues()) return;
    if (!captureNext) {
      emit("close");
      return;
    }
    const {locationId, storagePlaceId} = form.value;
    const keptMode = captureMode.value;
    emit("updated");
    emit("next-saved");
    reset();
    form.value.locationId = locationId;
    form.value.storagePlaceId = storagePlaceId;
    captureMode.value = keptMode;
  } finally {
    leavingDraft = false;
  }
}

async function replaceItem() {
  if (hasUploading.value || submitting.value || leavingDraft) return;
  if (!await askConfirm({title:"换一件物品？",message:"将取消当前草稿及识别任务，清空照片和识别信息，沿用数量及存放位置。",confirmText:"换一件"})) return;
  submitting.value=true;
  try {
    detailSequence++;
    if (pollTimer) window.clearTimeout(pollTimer);
    if (saveTimer) window.clearTimeout(saveTimer);
    if (savePromise) await savePromise;
    if (draftId.value) await request(`intakes/${draftId.value}/cancel`,{method:"POST"});
    const {quantity,locationId,storagePlaceId}=form.value;
    const keptMode=captureMode.value;
    reset();
    form.value.quantity=quantity;
    form.value.locationId=locationId;
    form.value.storagePlaceId=storagePlaceId;
    captureMode.value=keptMode;
    emit("updated");
  } catch(err) {
    error.value=err instanceof Error?err.message:"无法更换物品，请重试";
  } finally {submitting.value=false;}
}

function close() {
  return finishDraft(false);
}

function formatCandidateValue(candidate: Candidate) {
  if (candidate.fieldKey === "categoryId") {
    return props.categories.find((category) => category.id === candidate.value)?.name || String(candidate.value ?? "");
  }
  if (candidate.fieldKey === "shelfLife" && candidate.value && typeof candidate.value === "object") {
    const data = candidate.value as { value?: number; unit?: string };
    const unit = data.unit === "day" ? "天" : data.unit === "year" ? "年" : "个月";
    return `${data.value ?? ""}${unit}`;
  }
  return String(candidate.value ?? "");
}

function sourceLabel(source: string) {
  return {
    barcode: "条码",
    ocr_rule: "OCR 规则",
    computed: "自动计算",
    ai: "AI 整理"
  }[source] || source;
}

function roleLabel(role?: string) {
  return {
    product: "商品主体",
    label: "配料与标签",
    date: "生产日期"
  }[role || ""] || "图片";
}

function imageRoleForResult(result: OcrResult) {
  return detail.value?.media.find((item) => item.id === result.imageId)?.imageRole;
}

function confidenceLabel(value: number | null | undefined) {
  return typeof value === "number" ? `${Math.round(value * 100)}%` : "—";
}

function fieldLabel(key: string) {
  return {
    categoryId: "品类",
    name: "商品名称",
    brand: "品牌",
    productionDate: "生产日期",
    shelfLife: "保质期",
    expirationDate: "到期日期",
    specification: "规格",
    ingredients: "配料"
  }[key] || key;
}

watch(
  () => props.open,
  async (open) => {
    if (pollTimer) window.clearTimeout(pollTimer);
    if (!open) return;
    reset();
    if (props.intakeId) {
      draftId.value = props.intakeId;
      await loadDetail(true);
    }
  }
);

watch(
  form,
  () => {
    if (!props.open || !draftId.value || hasUploading.value || detail.value?.status === "completed") return;
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void saveDraftValues(), 800);
  },
  { deep: true }
);

watch(purchaseExtraFilled, (filled) => {
  if (filled) purchaseExtraOpen.value = true;
});

watch(
  () => form.value.categoryId,
  () => {
    if (!selectedCategory.value) return;
    if (!form.value.unit || form.value.unit === "件") {
      form.value.unit = selectedCategory.value.fields.defaultUnit;
    }
    if (!selectedCategory.value.fields.expirationEnabled) {
      form.value.productionDate = "";
      form.value.shelfLifeValue = "";
      form.value.expirationDate = "";
    }
  }
);

onBeforeUnmount(() => {
  if (pollTimer) window.clearTimeout(pollTimer);
  if (saveTimer) window.clearTimeout(saveTimer);

  for (const item of Object.values(uploads.value)) {
    if (item.preview.startsWith("blob:")) URL.revokeObjectURL(item.preview);
  }
});
const overlayPanel = overlayRef<HTMLElement | null>(null);
useOverlay(toRef(props, "open"), overlayPanel, close);
</script>

<template>
  <Teleport to="body">
  <div v-if="open" class="modal-backdrop" @click.self="close">
    <section ref="overlayPanel" tabindex="-1" class="modal photo-intake-modal stock-form-modal" role="dialog" aria-modal="true" aria-labelledby="photo-intake-title">
      <span class="sheet-grabber" aria-hidden="true"></span>
      <header class="modal-header">
        <div>
          <h2 id="photo-intake-title">{{ draftId ? "拍照录入草稿" : "拍照录入" }}</h2>
          <p>图片保存后可关闭，识别会在后台继续</p>
        </div>
        <button class="icon-button" type="button" aria-label="关闭" :disabled="hasUploading" @click="close">
          <X :size="20" />
        </button>
      </header>

      <div v-if="loading" class="photo-loading">
        <LoaderCircle class="spin" :size="26" />
        <span>正在加载草稿</span>
      </div>

      <form v-else class="photo-intake-body stock-modal-form" @submit.prevent="completeIntake">
        <div class="photo-intake-content stock-modal-content">
        <section v-if="detail" class="recognition-section">
          <button class="recognition-toggle" type="button" @click="recognitionOpen = !recognitionOpen">
            <FileSearch :size="17" />
            <span>
              <strong>入库信息 / 识别内容</strong>
              <small>
                {{ recognizedCandidateCount }} 个候选字段 · {{ recognizedLineCount }} 行 OCR 原文
              </small>
            </span>
            <em>{{ recognitionOpen ? "收起" : "查看" }}</em>
          </button>

          <div v-if="recognitionOpen" class="recognition-detail">
            <div class="recognition-actions">
              <div class="recognition-action-buttons">
                <button type="button" class="secondary" :disabled="!canRerunOcr || rerunningOcr" @click="rerunOcr">
                  <LoaderCircle v-if="rerunningOcr" class="spin" :size="14" />
                  <RefreshCw v-else :size="14" />
                  {{ rerunningOcr ? "正在提交" : "重新 OCR 识别" }}
                </button>
                <button type="button" :disabled="!canReextractAi || reextractingAi" @click="reextractAi">
                  <LoaderCircle v-if="reextractingAi" class="spin" :size="14" />
                  <RefreshCw v-else :size="14" />
                  {{ reextractingAi ? "正在提交" : "重新 AI 提取" }}
                </button>
              </div>
            </div>

            <div class="recognized-fields">
              <h3>当前入库字段</h3>
              <dl>
                <div><dt>商品名称</dt><dd>{{ form.name || "未识别/未填写" }}</dd></div>
                <div><dt>品类</dt><dd>{{ selectedCategory?.name || "未确认" }}</dd></div>
                <div><dt>品牌</dt><dd>{{ form.brand || "未识别" }}</dd></div>
                <div><dt>规格</dt><dd>{{ form.specification || "未识别" }}</dd></div>
                <div><dt>生产日期</dt><dd>{{ form.productionDate || "未识别" }}</dd></div>
                <div><dt>保质期</dt><dd>{{ form.shelfLifeValue ? `${form.shelfLifeValue}${form.shelfLifeUnit === 'day' ? '天' : form.shelfLifeUnit === 'year' ? '年' : '个月'}` : "未识别" }}</dd></div>
                <div><dt>到期日期</dt><dd>{{ form.expirationDate || "未识别" }}</dd></div>
                <div><dt>配料</dt><dd>{{ form.ingredients || "未识别" }}</dd></div>
              </dl>
            </div>

            <div class="recognized-fields">
              <h3>候选字段</h3>
              <div v-if="detail.candidates.length" class="recognized-candidates">
                <button
                  v-for="candidate in detail.candidates"
                  :key="candidate.id"
                  type="button"
                  :class="{ selected: acceptedCandidateIds.has(candidate.id) }"
                  @click="toggleCandidate(candidate)"
                >
                  <strong>{{ fieldLabel(candidate.fieldKey) }}：{{ formatCandidateValue(candidate) }}</strong>
                  <small>{{ sourceLabel(candidate.source) }} · {{ confidenceLabel(candidate.confidence) }}</small>
                  <span>{{ candidate.evidence.sourceText || "无来源文本" }}</span>
                </button>
              </div>
              <p v-else class="empty-recognition">暂无候选字段，可能还在识别中，或 OCR 原文不足以提取字段。</p>
            </div>

            <div class="recognized-fields span-2">
              <h3>OCR 原文</h3>
              <div v-if="detail.ocrResults.length" class="ocr-line-groups">
                <article v-for="result in detail.ocrResults" :key="result.id">
                  <header>
                    <strong>{{ roleLabel(imageRoleForResult(result)) }}</strong>
                    <small>{{ result.engine }} · {{ result.modelVersion }} · {{ result.lines.length }} 行</small>
                  </header>
                  <ol>
                    <li v-for="(line, index) in result.lines" :key="`${result.id}-${line.id || index}`">
                      <span>{{ line.text || "空文本" }}</span>
                      <em>{{ confidenceLabel(line.confidence) }}</em>
                    </li>
                  </ol>
                </article>
              </div>
              <p v-else class="empty-recognition">暂无 OCR 原文，图片可能仍在排队或 OCR 任务未完成。</p>
            </div>
          </div>
        </section>

        <div class="capture-mode-bar" role="tablist" aria-label="拍照模式">
          <button
            type="button"
            role="tab"
            :class="{ active: captureMode === 'quick' }"
            :aria-selected="captureMode === 'quick'"
            @click="captureMode = 'quick'"
          >
            单图快拍
          </button>
          <button
            type="button"
            role="tab"
            :class="{ active: captureMode === 'detailed' }"
            :aria-selected="captureMode === 'detailed'"
            @click="captureMode = 'detailed'"
          >
            三步精拍
          </button>
        </div>

        <div v-if="draftId && detail?.status!=='completed'" class="photo-replace-item">
          <span>重拍用于当前物品，换另一件请先清空本次识别。</span>
          <button type="button" class="secondary-action" :disabled="hasUploading || submitting" @click="replaceItem">换一件物品</button>
        </div>
        <section class="photo-steps" :class="{ 'quick-single': captureMode === 'quick' }" aria-label="商品图片">
          <article v-for="role in visibleRoles" :key="role.key" class="photo-step">
            <div class="step-heading">
              <span v-if="captureMode === 'detailed'">{{ role.step }}</span>
              <div><strong>{{ role.title }}</strong><small>{{ role.description }}</small></div>
              <Check v-if="uploads[role.key].state === 'uploaded' || detail?.media.some((item) => item.imageRole === role.key)" :size="18" />
            </div>
            <label class="image-picker">
              <img
                v-if="uploads[role.key].preview || detail?.media.find((item) => item.imageRole === role.key)"
                :src="uploads[role.key].preview || mediaUrl(detail!.media.find((item) => item.imageRole === role.key)!.id)"
                :alt="role.title"
              />
              <div v-else class="image-placeholder">
                <Camera :size="25" />
                <span>拍照或选择图片</span>
              </div>
              <span class="image-action">
                <ImagePlus :size="16" />
                <span>{{ detail?.media.some((item) => item.imageRole === role.key) ? "重拍当前物品" : "选择图片" }}</span>
              </span>
              <input
                :ref="(el) => setFileInput(role.key, el as Element | null)"
                type="file"
                accept="image/*"
                capture="environment"
                :aria-label="`选择${role.title}图片`"
                :disabled="hasUploading || submitting"
                @change="selectImage(role.key, $event)"
              />
            </label>
            <div v-if="uploads[role.key].state === 'uploading'" class="upload-progress">
              <div><span :style="{ width: `${uploads[role.key].progress}%` }"></span></div>
              <small><UploadCloud :size="13" />上传中 {{ uploads[role.key].progress }}%</small>
            </div>
            <div v-if="uploads[role.key].error" class="upload-error-row">
              <p class="upload-error">{{ uploads[role.key].error }}</p>
              <button type="button" class="upload-retry" @click="retryUpload(role.key)">
                <RefreshCw :size="13" />重试
              </button>
            </div>
          </article>
        </section>

        <div v-if="detail" :class="['pipeline-state', statusInfo.tone]">
          <LoaderCircle v-if="['ocr_processing', 'queued', 'retry_wait', 'ai_queued', 'ai_processing'].includes(detail.processingStage || '')" class="spin" :size="18" />
          <Clock3 v-else-if="detail.processingStage === 'waiting_runtime'" :size="18" />
          <CheckCircle2 v-else-if="detail.status === 'needs_review' || detail.status === 'completed'" :size="18" />
          <TriangleAlert v-else-if="detail.status === 'failed'" :size="18" />
          <FileSearch v-else :size="18" />
          <div>
            <strong>{{ statusInfo.label }}</strong>
            <span v-if="detail.processingStage === 'waiting_runtime'">未安装 OCR 环境，可直接手动填写入库；安装后也能自动识别</span>
            <span v-else-if="detail.processingStage === 'ai_processing' || detail.processingStage === 'ai_queued'">OCR 已完成，AI 将补充不确定字段</span>
            <span v-else-if="detail.status === 'completed'">AI 信息完整，已自动入库成功</span>
            <span v-else>已上传 {{ detail.media.length }} 张，完成 {{ detail.jobs.filter((job) => job.jobType === 'ocr' && job.status === 'completed').length }} 个 OCR 任务</span>
          </div>
          <button v-if="(detail.status==='failed' || detail.processingStage==='waiting_runtime') && canReview" type="button" @click="focusManualReview">直接手动确认入库</button>
          <details v-if="detail.status === 'failed' || detail.processingStage === 'waiting_runtime' || canRerunOcr || canReextractAi"><summary>识别与重试选项</summary><div class="pipeline-actions">
            <button v-if="canRerunOcr" type="button" :disabled="rerunningOcr" @click="rerunOcr">
              <LoaderCircle v-if="rerunningOcr" class="spin" :size="15" />
              <RefreshCw v-else :size="15" />
              {{ rerunningOcr ? "提交中" : "重新 OCR" }}
            </button>
            <button v-if="canReextractAi" type="button" :disabled="reextractingAi" @click="reextractAi">
              <LoaderCircle v-if="reextractingAi" class="spin" :size="15" />
              <RefreshCw v-else :size="15" />
              {{ reextractingAi ? "提交中" : "重新 AI 提取" }}
            </button>
            <button v-if="detail.status === 'failed' || detail.processingStage === 'waiting_runtime'" type="button" :disabled="submitting" @click="retryJobs">
              <RefreshCw :size="15" />重试
            </button>
          </div>
          </details>
        </div>

        <AssetFields v-model="form.asset" :category-key="selectedCategory?.key" :quantity="Number(form.quantity)" />
        <section class="purchase-section">
          <header><h3>数量和位置</h3></header>
          <div class="form-grid purchase-fields">
            <label class="field">
              <span>数量 <em>*</em><small v-if="form.unit">（{{ form.unit }}）</small></span>
              <QuantityInput v-model="form.quantity" required :min="0.01" />
            </label>
            <WhereField
              :locations="family?.locations || []"
              :location-id="form.locationId"
              :place-id="form.storagePlaceId"
              @update:location-id="form.locationId = $event"
              @update:place-id="form.storagePlaceId = $event"
              @created="emit('storage-place-created')"
            />
            <UnitField v-model="form.unit" class="photo-unit-field" required />
            <details class="extra-fields" :open="purchaseExtraOpen" @toggle="onPurchaseExtraToggle">
              <summary>{{ purchaseExtraOpen ? "收起价格和渠道" : "补充价格和渠道（可跳过）" }}</summary>
              <div class="form-grid">
                <label class="field">
                  <span>购买价格</span>
                  <PriceInput v-model="form.unitPrice" placeholder="单件价格" />
                </label>
                <label class="field purchase-date-field"><span>购买日期</span><DateField v-model="form.purchasedAt" aria-label="购买日期" /></label>
                <ChannelField v-model="form.channel" span />
              </div>
            </details>
          </div>
        </section>

        <section v-if="canReview" ref="manualReviewPanel" tabindex="-1" class="review-section">
          <header>
            <div>
              <h3>确认识别结果</h3>
              <p>可以直接改，再入库</p>
            </div>
            <span>{{ detail?.candidates.length || 0 }} 个候选字段</span>
          </header>

          <div v-if="detail?.candidates.length" class="candidate-list">
            <button
              v-for="candidate in detail.candidates"
              :key="candidate.id"
              type="button"
              :class="{ selected: acceptedCandidateIds.has(candidate.id) }"
              @click="toggleCandidate(candidate)"
            >
                <span class="candidate-check"><Check :size="14" /></span>
              <span>
                <strong>{{ fieldLabel(candidate.fieldKey) }}：{{ formatCandidateValue(candidate) }}</strong>
                <small>{{ candidate.evidence.sourceText || "规则解析结果" }}</small>
              </span>
              <em v-if="acceptedCandidateIds.has(candidate.id)" class="applied-tag">已应用 · 点击撤销</em>
              <em v-else>{{ Math.round((candidate.confidence || 0) * 100) }}%</em>
            </button>
          </div>

          <div class="form-grid review-fields">
            <label class="field span-2">
              <span>商品名称 <em>*</em></span>
              <input v-model.trim="form.name" required maxlength="80" placeholder="请输入或确认商品名称" />
            </label>
            <div class="field span-2">
              <span>品类 <em>*</em></span>
              <ChoiceChips
                v-model="form.categoryId"
                :options="categories.map((category) => ({ value: category.id, label: category.name }))"
                aria-label="品类"
              />
            </div>
            <label class="field"><span>品牌</span><input v-model.trim="form.brand" maxlength="50" /></label>
            <label class="field"><span>规格</span><input v-model.trim="form.specification" maxlength="40" /></label>
            <label v-if="selectedCategory?.fields.enabled.includes('ingredients')" class="field span-2">
              <span>配料</span><textarea v-model.trim="form.ingredients" maxlength="2000" rows="3"></textarea>
            </label>
            <label v-if="selectedCategory?.fields.expirationEnabled" class="field">
              <span>生产日期</span><DateField v-model="form.productionDate" aria-label="生产日期" />
            </label>
            <ShelfLifeField
              v-if="selectedCategory?.fields.expirationEnabled"
              v-model="form.shelfLifeValue"
              v-model:unit="form.shelfLifeUnit"
            />
            <MedicineIntakeFields v-if="form.categoryId === 'category-medicine'" v-model="form.medicine" v-model:batch-number="form.medicineBatchNumber" />
            <ExpiryDateField
              v-if="selectedCategory?.fields.expirationEnabled"
              v-model="form.expirationDate"
              :base-date="form.productionDate || form.purchasedAt"
              span
            />
          </div>
        </section>

        <p v-if="error" class="form-error"><TriangleAlert :size="16" />{{ error }}</p>
        </div>

        <footer class="modal-footer">
          <p v-if="saveError" role="alert">{{ saveError }} · 本次修改尚未保存 <button type="button" :disabled="savingDraft" @click="saveDraftValues">重试保存</button></p>
          <button
            v-if="draftId && detail?.status !== 'completed'"
            class="secondary-action"
            type="button"
            :disabled="hasUploading || submitting"
            @click="finishDraft(true)"
          >
            <Camera :size="15" />
            保存并拍下一件
          </button>
          <button class="cancel-button" type="button" :disabled="hasUploading || submitting" @click="close">
            {{ draftId ? "关闭" : "取消" }}
          </button>
          <button v-if="detail?.status !== 'completed'" class="primary-button" type="submit" :disabled="!canReview || submitting || !form.categoryId || !form.locationId" :title="!canReview ? '选择图片并完成识别后，即可确认入库' : undefined">
            <LoaderCircle v-if="submitting" class="spin" :size="18" />
            <CheckCircle2 v-else :size="18" />
            {{ submitting ? "正在入库" : "确认并入库" }}
          </button>
        </footer>
      </form>
    </section>
  </div>
  </Teleport>
</template>

<style scoped>
.photo-replace-item{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0;color:var(--muted);font-size:12px;line-height:1.5}.photo-replace-item button{flex-shrink:0;min-height:36px}

.photo-intake-modal { width: min(920px, 100%); }
.recognition-section {
  margin-bottom: 14px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-soft);
}
.recognition-toggle {
  display: grid;
  width: 100%;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  border: 0;
  background: transparent;
  color: var(--text);
  padding: 12px 13px;
  text-align: left;
}
.recognition-toggle > svg { color: var(--green); }
.recognition-toggle strong,
.recognition-toggle small { display: block; }
.recognition-toggle strong { font-size: 12px; }
.recognition-toggle small {
  margin-top: 3px;
  color: var(--muted);
  font-size: 10px;
}
.recognition-toggle em {
  border-radius: 999px;
  background: var(--surface);
  color: var(--green);
  padding: 4px 8px;
  font-size: 10px;
  font-style: normal;
  font-weight: 800;
}
.recognition-detail {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  border-top: 1px solid var(--line);
  padding: 12px;
}
.recognition-actions {
  display: flex;
  grid-column: span 2;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface);
  padding: 10px 11px;
}
.recognition-action-buttons {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 7px;
}
.recognition-actions button {
  display: inline-flex;
  min-height: 30px;
  flex: 0 0 auto;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--green);
  border-radius: 6px;
  background: var(--green);
  color: white;
  padding: 0 10px;
  font-size: 11px;
  font-weight: 800;
}
.recognition-actions button.secondary {
  border-color: var(--line-strong);
  background: var(--surface);
  color: var(--text);
}
.recognized-fields {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface);
  padding: 11px;
}
.recognized-fields.span-2 { grid-column: span 2; }
.recognized-fields h3 {
  margin: 0 0 10px;
  font-size: 12px;
}
.recognized-fields dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}
.recognized-fields dt {
  color: var(--muted);
  font-size: 9px;
}
.recognized-fields dd {
  overflow-wrap: anywhere;
  margin: 3px 0 0;
  font-size: 11px;
}
.recognized-candidates {
  display: grid;
  gap: 7px;
}
.recognized-candidates button {
  display: grid;
  gap: 3px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  padding: 8px;
  text-align: left;
}
.recognized-candidates button.selected {
  border-color: #8fb19c;
  background: var(--green-soft);
}
.recognized-candidates strong,
.recognized-candidates small,
.recognized-candidates span { display: block; }
.recognized-candidates strong {
  overflow-wrap: anywhere;
  font-size: 11px;
}
.recognized-candidates small,
.recognized-candidates span {
  color: var(--muted);
  font-size: 9px;
}
.recognized-candidates span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ocr-line-groups {
  display: grid;
  gap: 9px;
}
.ocr-line-groups article {
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 9px;
}
.ocr-line-groups header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ocr-line-groups header strong { font-size: 11px; }
.ocr-line-groups header small {
  color: var(--muted);
  font-size: 9px;
}
.ocr-line-groups ol {
  display: grid;
  gap: 5px;
  margin: 8px 0 0;
  padding-left: 18px;
}
.ocr-line-groups li {
  min-width: 0;
  color: var(--text);
  font-size: 10px;
}
.ocr-line-groups li span { overflow-wrap: anywhere; }
.ocr-line-groups li em {
  margin-left: 6px;
  color: var(--muted);
  font-size: 9px;
  font-style: normal;
}
.empty-recognition {
  display: grid;
  place-items: center;
  text-align: center;
  min-height: 100px;
  margin: 0;
  color: var(--muted);
  font-size: 10px;
}
.pipeline-state {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  margin-top: 16px;
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 11px 13px;
}
.pipeline-state > button,
.pipeline-state > details {
  grid-column: 2;
  min-width: 0;
}
.pipeline-state > button { justify-self: start; }
.pipeline-state summary {
  cursor: pointer;
  padding: 8px 0;
  font-size: 12px;
}
.pipeline-state strong,
.pipeline-state span {
  display: block;
}
.pipeline-state strong {
  font-size: 12px;
}
.pipeline-state span {
  margin-top: 3px;
  color: var(--muted);
  font-size: 10px;
}
.pipeline-state.notice { background: var(--blue-soft); color: var(--blue); }
.pipeline-state.warning { background: var(--amber-soft); color: var(--amber); }
.pipeline-state.danger { background: var(--red-soft); color: var(--red); }
.pipeline-state.success { background: var(--green-soft); color: var(--green); }
.pipeline-state button {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: 5px;
  border: 1px solid currentColor;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  padding: 0 9px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.pipeline-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: 7px;
}
.capture-mode-bar {
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, auto));
  gap: 6px;
  margin-bottom: 12px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-soft);
}
.capture-mode-bar button:focus-visible,
.image-picker:focus-within {
  outline: 2px solid var(--green);
  outline-offset: 3px;
}
.capture-mode-bar button {
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 700;
}
.capture-mode-bar button.active {
  background: var(--surface);
  color: var(--green);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}
.photo-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 0;
}
.photo-steps.quick-single {
  grid-template-columns: minmax(0, 1fr);
}
.photo-steps.quick-single .image-picker {
  max-height: 240px;
  aspect-ratio: 16 / 9;
}
.quick-single .step-heading {
  grid-template-columns: minmax(0, 1fr) 18px;
}
.photo-step {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 12px;
}
.step-heading {
  display: grid;
  min-height: 48px;
  grid-template-columns: 25px minmax(0, 1fr) 18px;
  align-items: start;
  gap: 8px;
}
.step-heading > span {
  display: grid;
  width: 23px;
  height: 23px;
  place-items: center;
  border-radius: 50%;
  background: var(--green-soft);
  color: var(--green);
  font-size: 11px;
  font-weight: 800;
}
.step-heading strong,
.step-heading small {
  display: block;
}
.step-heading strong { font-size: 12px; }
.step-heading small {
  margin-top: 3px;
  color: var(--muted);
  font-size: 9px;
  line-height: 1.4;
}
.step-heading > svg { color: var(--green); }
.image-picker {
  position: relative;
  display: grid;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  place-items: center;
  border: 1px dashed var(--line-strong);
  border-radius: 6px;
  background: var(--surface-soft);
  cursor: pointer;
}
.image-picker img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.image-placeholder {
  display: grid;
  place-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 10px;
}
.image-action {
  position: absolute;
  right: 7px;
  bottom: 7px;
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--line-strong);
  border-radius: 5px;
  background: var(--surface);
  color: var(--text);
  padding: 0 8px;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}
.image-picker input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.image-picker:has(input:disabled) { cursor: progress; }
.image-picker input:disabled { cursor: progress; }
.upload-progress { margin-top: 8px; }
.upload-progress > div {
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--line);
}
.upload-progress > div span {
  display: block;
  height: 100%;
  background: var(--green);
}
.upload-progress small {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 5px;
  color: var(--muted);
  font-size: 9px;
}
.upload-error-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 7px;
}
.upload-error {
  margin: 0;
  color: var(--red);
  font-size: 10px;
}
.upload-retry {
  display: inline-flex;
  min-height: 26px;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--red);
  border-radius: 5px;
  background: transparent;
  color: var(--red);
  padding: 0 8px;
  font-size: 10px;
  font-weight: 700;
}
.review-section {
  margin-top: 20px;
  border-top: 1px solid var(--line);
  padding-top: 18px;
}
.purchase-section {
  margin-top: 18px;
  border-top: 1px solid var(--line);
  padding-top: 17px;
}
.purchase-section h3 { margin: 0; font-size: 14px; }
.purchase-fields {
  grid-template-columns: minmax(168px, 0.8fr) minmax(0, 1.4fr);
  gap: 12px;
  margin-top: 13px;
}
.purchase-fields > .photo-unit-field { grid-column: 2; grid-row: 1; }

.photo-intake-body .field,
.purchase-fields .field {
  min-width: 0;
}

.photo-intake-body .field input,
.photo-intake-body .field select,
.photo-intake-body .field textarea,
.purchase-fields .field input {
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
}

.review-section > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.review-section h3,
.review-section p { margin: 0; }
.review-section h3 { font-size: 15px; }
.review-section p {
  margin-top: 4px;
  color: var(--muted);
  font-size: 10px;
}
.review-section > header > span {
  border-radius: 5px;
  background: var(--green-soft);
  color: var(--green);
  padding: 4px 7px;
  font-size: 10px;
  font-weight: 700;
}
.candidate-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 13px;
}
.candidate-list button {
  display: grid;
  min-width: 0;
  min-height: 58px;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  padding: 8px;
  text-align: left;
}
.candidate-list button.selected {
  border-color: #8fb19c;
  background: var(--green-soft);
}
.candidate-check {
  display: grid;
  width: 20px;
  height: 20px;
  place-items: center;
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  color: transparent;
}
.candidate-list button.selected .candidate-check {
  border-color: var(--green);
  background: var(--green);
  color: white;
}
.candidate-list strong,
.candidate-list small { display: block; }
.candidate-list strong {
  overflow-wrap: anywhere;
  font-size: 11px;
}
.candidate-list small {
  margin-top: 3px;
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 9px;
}
.candidate-list em {
  color: var(--muted);
  font-size: 9px;
  font-style: normal;
}
.candidate-list em.applied-tag {
  color: var(--green);
  font-weight: 700;
  text-align: right;
}
.review-fields { margin-top: 15px; }
.modal-footer > p {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--red);
  font-size: 10px;
}
.modal-footer > p button {
  flex-shrink: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--red);
  padding-inline: 10px;
  font-size: 12px;
  font-weight: 500;
}
.photo-loading {
  display: grid;
  flex: 1 1 auto;
  min-height: min(300px, 60dvh);
  place-items: center;
  align-content: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}
@media (max-width: 760px), (pointer: coarse) {
  .capture-mode-bar button,
  .step-heading strong,
  .recognition-toggle strong,
  .pipeline-state strong { font-size: 14px; }
  .step-heading small,
  .image-placeholder,
  .recognition-toggle small,
  .recognition-toggle em,
  .pipeline-state span,
  .pipeline-state summary,
  .review-section p,
  .modal-footer > p,
  .upload-progress small,
  .upload-error,
  .candidate-list small,
  .candidate-list em { font-size: 12px; line-height: 1.5; }
  .candidate-list strong,
  .recognized-fields h3,
  .recognized-fields dd,
  .recognized-candidates strong,
  .ocr-line-groups li { font-size: 14px; }
  .recognized-fields dt,
  .recognized-candidates small,
  .recognized-candidates span,
  .ocr-line-groups header small,
  .ocr-line-groups li em { font-size: 12px; }
  .photo-intake-modal .icon-button,
  .recognition-toggle,
  .recognition-actions button,
  .pipeline-state button,
  .pipeline-state summary,
  .image-action,
  .upload-retry,
  .modal-footer button {
    min-height: 44px;
    font-size: 14px;
  }
  .photo-intake-modal .icon-button { min-width: 44px; }

}
@media (max-width: 760px) {
  .photo-intake-content { display: flex; flex-direction: column; }
  .recognition-section,
  .pipeline-state { order: 1; }
  .review-section { order: 2; }
  .capture-mode-bar {
    display: inline-grid;
    align-self: flex-start;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px;
    margin-bottom: 10px;
    border: 0;
    border-radius: 10px;
    padding: 3px;
  }
  .capture-mode-bar button {
    min-height: 32px;
    border-radius: 7px;
    padding: 4px 10px;
    font-size: 13px;
    font-weight: 500;
    line-height: 20px;
  }
  .capture-mode-bar button.active {
    box-shadow: none;
    font-weight: 600;
  }
  .photo-intake-body .modal-footer {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 12px max(8px, env(safe-area-inset-bottom));
  }
  .photo-intake-body .modal-footer > button {
    flex: 1 1 0;
    padding-inline: 8px;
    gap: 5px;
    white-space: nowrap;
  }
  .photo-intake-body .modal-footer > .cancel-button { display: none; }
  .photo-intake-body .modal-footer:not(:has(.primary-button, [role="alert"])) { display: none; }
  .photo-intake-body .modal-footer > p { flex: 1 0 100%; flex-wrap: nowrap; }
  .photo-intake-body .modal-footer > .secondary-action {
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 500;
  }
  .image-action {
    min-height: 36px;
    border-color: var(--line);
    border-radius: 8px;
    padding-inline: 9px;
    font-size: 12px;
    font-weight: 500;
  }
  .pipeline-state button,
  .recognition-actions button,
  .upload-retry {
    border-color: var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--green);
    padding-inline: 12px;
    font-weight: 500;
  }
  .recognition-detail,
  .recognized-fields dl {
    grid-template-columns: 1fr;
  }
  .recognition-actions {
    grid-column: span 1;
    align-items: stretch;
    flex-direction: column;
  }
  .recognition-actions button {
    justify-content: center;
  }
  .recognition-action-buttons { display: grid; grid-template-columns: minmax(0, 1fr); }
  .recognized-fields.span-2 {
    grid-column: span 1;
  }
  .candidate-list { grid-template-columns: 1fr; }
  .photo-steps { gap: 6px; }
  .photo-step .image-picker { width: 100%; }
  .quick-single .photo-step {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 104px;
    align-items: center;
    gap: 10px;
    padding: 10px;
  }
  .quick-single .step-heading {
    grid-template-columns: minmax(0, 1fr) auto;
    min-height: 0;
    margin: 0;
  }
  .quick-single .photo-step .image-picker {
    height: 80px;
    max-height: none;
    min-height: 0;
    aspect-ratio: auto;
  }
  .photo-step .image-placeholder { display: none; }
  .photo-step .image-action {
    inset: 0;
    justify-content: center;
    border: 0;
    background: transparent;
  }
  .photo-step .image-picker:has(img) .image-action {
    inset: auto 0 0;
    border-radius: 0;
    background: var(--surface);
  }
  .quick-single .image-picker:has(img) .image-action { min-height: 24px; font-size: 11px; }
  .quick-single .upload-progress,
  .quick-single .upload-error-row { grid-column: 1 / -1; }
  .photo-steps:not(.quick-single) .photo-step {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px;
  }
  .photo-steps:not(.quick-single) .step-heading {
    display: block;
    min-height: 0;
    text-align: center;
  }
  .photo-steps:not(.quick-single) .step-heading > span,
  .photo-steps:not(.quick-single) .step-heading > svg,
  .photo-steps:not(.quick-single) .step-heading small { display: none; }
  .photo-steps:not(.quick-single) .step-heading strong { font-size: 12px; line-height: 18px; }
  .photo-steps:not(.quick-single) .image-picker { height: 64px; aspect-ratio: auto; }
  .photo-steps:not(.quick-single) .image-action { flex-direction: column; gap: 3px; padding: 4px; font-size: 11px; }
  .photo-steps:not(.quick-single) .image-picker:has(img) .image-action {
    min-height: 22px;
    flex-direction: row;
    gap: 2px;
    padding: 2px;
    font-size: 10px;
  }
  .photo-steps:not(.quick-single) .image-picker:has(img) .image-action svg { width: 12px; height: 12px; }
  .photo-steps:not(.quick-single) .photo-step:has(.step-heading > svg) .image-picker { border-style: solid; border-color: #8fb19c; }
  .photo-steps:not(.quick-single) .upload-error-row { flex-direction: column; align-items: stretch; gap: 4px; }
  .photo-steps:not(.quick-single) .upload-error { overflow-wrap: anywhere; }
  .review-section > header { flex-wrap: wrap; }
  .candidate-list button { grid-template-columns: 22px minmax(0, 1fr); }
  .candidate-list em { grid-column: 2; justify-self: start; }
  .purchase-fields {
    grid-template-columns: 1fr;
  }
  .photo-intake-body .purchase-fields { gap: 12px; margin-top: 10px; }
  .purchase-fields > .photo-unit-field { grid-column: auto; grid-row: auto; }
  .purchase-section { margin-top: 14px; padding-top: 12px; }
}
</style>
