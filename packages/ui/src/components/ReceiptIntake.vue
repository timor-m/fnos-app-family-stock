<script setup lang="ts">
import ImageSourcePicker from "./ImageSourcePicker.vue";
import { computed, nextTick, ref } from "vue";
import ModalFrame from "./form/ModalFrame.vue";
import LocationTreePicker from "./form/LocationTreePicker.vue";
import { request } from "../utils/api";
import { useConfirm } from "../composables/useConfirm";
import type { Family, Category } from "../types/api";
const props = defineProps<{ family: Family; categories: Category[] }>();
const emit = defineEmits<{ close: []; completed: [] }>();
const { askConfirm } = useConfirm();
type Match = { name: string; unit: string; categoryId: string; productId: string };
type Line = { name: string; quantity: number; amount: number | ""; unit: string; matches: Match[] };
type Result = { lines: string[]; digest: string; rows: Line[]; warning: string };
const location = ref(
  props.family.locations.find((l) => l.isDefault)?.id || props.family.locations[0]?.id || "",
);
const busy = ref(false),
  ai = ref(false),
  digest = ref(""),
  message = ref(""),
  lines = ref<string[]>([]);
const purchasedAt = ref(""),
  channel = ref("");
function makeRow(line: Line = { name: "", quantity: 1, amount: "", unit: "件", matches: [] }) {
  return {
    ...line,
    selected: !line.name,
    place: location.value,
    categoryId: "",
    productId: "",
    expirationDate: "",
    expanded: !line.name,
  };
}
const list = ref<HTMLElement>();
async function reveal(row: ReturnType<typeof makeRow>) {
  row.expanded = true;
  await nextTick();
  const article = list.value?.querySelectorAll("article")[rows.value.indexOf(row)];
  article?.scrollIntoView?.({ block: "nearest" });
}
const rows = ref<ReturnType<typeof makeRow>[]>([]);
const selected = computed(() => rows.value.filter((r) => r.selected));
const total = computed(
  () => selected.value.reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0) / 100,
);
async function addLine(){
  message.value="";
  rows.value.push(makeRow());
  const row=rows.value[rows.value.length-1];
  await reveal(row);
  list.value?.querySelector<HTMLElement>("article:last-of-type .field input")?.focus();
}
async function leave() {
  return (
    !rows.value.length ||
    (await askConfirm({
      title: "放弃当前明细？",
      message: "尚未入库的编辑将丢失。",
      confirmText: "放弃明细",
    }))
  );
}
async function close() {
  if (!busy.value && (await leave())) emit("close");
}
async function read(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0];
  input.value = "";
  if (file) await readFile(file);
}
async function readFile(file: File) {
  const familyId = props.family.id;
  if (busy.value || !(await leave()) || familyId !== props.family.id) return;
  busy.value = true;
  message.value = "正在读取小票…";
  try {
    const body = new FormData();
    body.append("image", file);
    body.append("familyId", props.family.id);
    body.append("ai", String(ai.value));
    const data = await request<Result>("inventory/receipt-read", { method: "POST", body });
    digest.value = data.digest;
    lines.value = data.lines;
    rows.value = data.rows.map(makeRow);
    purchasedAt.value =
      data.lines
        .join(" ")
        .match(/\b20\d{2}[-/]\d{2}[-/]\d{2}\b/)?.[0]
        .replaceAll("/", "-") || "";
    channel.value =
      data.lines.slice(0, 2).find((line) => /^.{1,35}(超市|便利店|商店|商场|商行)$/.test(line)) || "";
    message.value =
      data.warning ||
      (rows.value.length
        ? "请核对数量、金额及计重单位，勾选需要入库的商品"
        : "未识别到明细，可换图或手动添加");
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function match(row: ReturnType<typeof makeRow>) {
  const found = row.matches.find((m) => m.productId === row.productId);
  if (found) Object.assign(row, found);
}
function clearValidation(){
  if(message.value.startsWith("第 "))message.value="";
}
async function submit() {
  if (busy.value || !selected.value.length) return;
  for (const row of selected.value) {
    const requiredDate=props.categories.find(c=>c.id===row.categoryId)?.fields.required?.includes("expirationDate");
    const missing=!row.name?"商品名称":!row.categoryId?"品类":!(row.quantity>0)?"数量":!row.unit?"单位":!row.place?"位置":requiredDate&&!row.expirationDate?"到期日期":"";
    if (!missing) continue;
    message.value="第 "+(rows.value.indexOf(row)+1)+" 项，请"+(["品类","位置"].includes(missing)?"选择":"填写")+missing;
    await reveal(row);
    const article=list.value?.querySelectorAll("article")[rows.value.indexOf(row)];
    const field=Array.from(article?.querySelectorAll("label.field")||[]).find(el=>el.textContent?.trim().startsWith(missing));
    field?.querySelector<HTMLElement>("input,select")?.focus();
    return;
  }
  busy.value = true;
  message.value = "";
  const items = selected.value.map((row) => {
    const [locationId, storagePlaceId] = row.place.split("/");
    return {
      name: row.name,
      categoryId: row.categoryId,
      productId: row.productId,
      quantity: row.quantity,
      unit: row.unit,
      locationId,
      storagePlaceId,
      purchasedAt: purchasedAt.value,
      channel: channel.value,
      expirationDate: row.expirationDate,
      unitPrice: row.amount === "" ? null : Number(row.amount) / row.quantity,
    };
  });
  try {
    await request("inventory/receipt", {
      method: "POST",
      body: JSON.stringify({ familyId: props.family.id, digest: digest.value, rows: items }),
    });
    emit("completed");
    emit("close");
  } catch (e) {
    message.value = (e as Error).message;
    const row = selected.value[Number(message.value.match(/第 (\d+) 项/)?.[1]) - 1];
    if (row) void reveal(row);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <ModalFrame open title="小票录入" panel-class="stock-form-modal" :busy="busy" @close="close">
    <form class="stock-modal-form" @submit.prevent="submit">
      <div class="stock-modal-content">
        <fieldset @input="clearValidation" ref="list" :disabled="busy" class="receipt">
          <label><input type="checkbox" v-model="ai" /> 使用已配置的 AI 整理小票文字</label>
          <div class="pair">
            <ImageSourcePicker :key="'shot-'+family.id" :disabled="busy" :limit="8" accept="image/jpeg,image/png,image/webp" direct @photo="readFile" v-slot="{open: pickSource}"><label class="secondary-action upload"
              >拍摄小票<input
                type="file" @click="pickSource"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                aria-label="拍摄小票"
                @change="read"
            /></label></ImageSourcePicker>
            <ImageSourcePicker :key="'file-'+family.id" :disabled="busy" :limit="8" accept="image/jpeg,image/png,image/webp" @photo="readFile" v-slot="{open: pickSource}"><label class="secondary-action upload"
              >选择图片<input
                type="file" @click="pickSource"
                accept="image/jpeg,image/png,image/webp"
                aria-label="拍摄或上传小票"
                @change="read"
            /></label></ImageSourcePicker>
          </div>
          <details v-if="lines.length">
            <summary>查看识别原文</summary>
            {{ lines.join("\n") }}
          </details>
          <template v-if="digest">
            <div class="pair">
              <label class="field">购买日期<input type="date" v-model="purchasedAt" /></label>
              <label class="field">渠道<input v-model.trim="channel" maxlength="80" /></label>
              <div class="field"><span>默认位置</span><LocationTreePicker v-model="location" :locations="family.locations" aria-label="小票默认位置" :disabled="busy"/></div>
              <button
                type="button"
                class="secondary-action"
                :disabled="!selected.length"
                @click="selected.forEach((r) => (r.place = location))"
              >
                应用到已选项
              </button>
            </div>
            <article v-for="(r, i) in rows" :key="i">
              <div class="summary">
                <label class="pick">
                <input
                  type="checkbox"
                  v-model="r.selected"
                  :aria-label="'选择第 ' + (i + 1) + ' 项'"

                />

                  <span>{{ r.name || "新商品" }}</span>
                  <span>{{ r.quantity }}{{ r.unit }}</span>
                  <span>{{ r.amount === "" ? "待核价" : "¥" + Number(r.amount).toFixed(2) }}</span>
                </label>
                <button type="button" :aria-expanded="r.expanded" @click="r.expanded = !r.expanded">
                  {{ r.expanded ? "收起" : "编辑" }}
                </button>
              </div>
              <div v-if="r.expanded" class="pair">
                <label v-if="r.matches.length" class="field"
                  >匹配商品<select v-model="r.productId" @change="match(r)">
                    <option value="">新建商品</option>
                    <option v-for="m in r.matches" :key="m.productId" :value="m.productId">
                      {{ m.name }} · {{ m.unit }}
                    </option>
                  </select></label
                >
                <label class="field"
                  >商品名称<input v-model.trim="r.name" :readonly="!!r.productId" maxlength="80"
                /></label>
                <label class="field"
                  >品类<select
                    v-model="r.categoryId"
                    :disabled="!!r.productId"
                    @change="r.expirationDate = ''"
                  >
                    <option value="">请选择</option>
                    <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
                  </select></label
                >
                <label class="field"
                  >数量<input type="number" v-model.number="r.quantity" step="any"
                /></label>
                <label class="field">单位<input v-model.trim="r.unit" :readonly="!!r.productId" /></label>
                <label class="field"
                  >行金额（元）<input type="number" v-model.number="r.amount" step="0.01"
                /></label>
                <div class="field"><span>位置</span><LocationTreePicker v-model="r.place" :locations="family.locations" :aria-label="`第 ${i+1} 项存放位置`" :disabled="busy"/></div>
                <label
                  v-if="categories.find((c) => c.id === r.categoryId)?.fields.expirationEnabled"
                  class="field"
                  >到期日期{{
                    categories.find((c) => c.id === r.categoryId)?.fields.required?.includes("expirationDate")
                      ? " *"
                      : ""
                  }}<input type="date" v-model="r.expirationDate"
                /></label>
              </div>
            </article>
            <button type="button" class="secondary-action" @click="addLine()">添加明细</button>
          </template>
        </fieldset>
      </div>
      <footer class="modal-footer">
        <small v-if="message" role="status" :class="{'inline-field-error':message.startsWith('第 ')}">{{ message }}</small>
        <span v-if="selected.length">已填金额 ¥{{ total.toFixed(2) }}</span>
        <button type="submit" class="primary-button" :disabled="busy || !selected.length">
          确认入库 {{ selected.length }} 项
        </button>
      </footer>
    </form>
  </ModalFrame>
</template>
<style scoped>
.upload {
  position: relative;
  overflow: hidden;
}
.upload input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.upload:focus-within {
  outline: 2px solid var(--green);
}
.receipt,
.pair {
  display: grid;
  gap: 12px;
  min-width: 0;
  border: 0;
  padding: 0;
  margin: 0;
}
.receipt {
  font-size: 14px;
  grid-template-columns: minmax(0, 1fr);
}
.receipt input,
.pair > * {
  min-width: 0;
  max-width: 100%;
}
.pair {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
}
article {
  border-top: 1px solid var(--line);
  padding-top: 8px;
}
.summary {
  display: flex;
  align-items: center;
  gap: 10px;
}
.summary button {
  min-height:44px;
  min-width:44px;
  text-align: center;
  border: none;
  background: none;
  color: var(--green);
  padding: 10px 0;
  overflow-wrap: anywhere;
}
details {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.modal-footer {
  flex-wrap: wrap;
}
small {
  flex: 1 1 150px;
  overflow-wrap: anywhere;
}
@media (max-width: 760px) {
  .pair {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 360px) {
  .pair {
    grid-template-columns: minmax(0, 1fr);
  }
}
.pick {
  display:grid;
  flex:1;
  min-width:0;
  min-height:44px;
  grid-template-columns:20px minmax(0,1fr) auto auto;
  align-items:center;
  gap:8px;
  cursor:pointer;
  overflow-wrap:anywhere;
  font-size:var(--type-body);
  font-variant-numeric:tabular-nums;
}
.pick input { width:18px;height:18px;margin:0;accent-color:var(--green-button,var(--green)); }
.pick:has(:checked){color:var(--green);font-weight:600}
@media(min-width:761px){.pick{grid-template-columns:20px minmax(0,1fr) 90px 96px}}
</style>
