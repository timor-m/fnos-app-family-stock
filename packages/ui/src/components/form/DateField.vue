<script setup lang="ts">
import { useOverlay } from "../../composables/useOverlay";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "@lucide/vue";

const props = withDefaults(defineProps<{
  modelValue: string;
  placeholder?: string;
  ariaLabel?: string;
  clearable?: boolean;
  disabled?: boolean;
}>(), {
  placeholder: "选择日期",
  ariaLabel: "日期",
  clearable: true
});

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

const open = ref(false);
const manualText = ref("");
const manualError = ref("");
const root = ref<HTMLElement | null>(null);
const layer = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const panelStyle = ref<Record<string, string>>({});
const view = ref({ year: new Date().getFullYear(), month: new Date().getMonth() });
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];

const selected = computed(() => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(props.modelValue);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
});

const label = computed(() => {
  if (!selected.value) return props.placeholder;
  const month = String(selected.value.month + 1).padStart(2, "0");
  const day = String(selected.value.day).padStart(2, "0");
  return `${selected.value.year}/${month}/${day}`;
});

const monthTitle = computed(() => `${view.value.year}年${view.value.month + 1}月`);

const cells = computed(() => {
  const firstWeekday = (new Date(view.value.year, view.value.month, 1).getDay() + 6) % 7;
  const days = new Date(view.value.year, view.value.month + 1, 0).getDate();
  const items: Array<{ key: string; day: number; date: string }> = [];
  for (let index = 0; index < firstWeekday; index += 1) items.push({ key: `pad-${index}`, day: 0, date: "" });
  for (let day = 1; day <= days; day += 1) {
    const month = String(view.value.month + 1).padStart(2, "0");
    const date = `${view.value.year}-${month}-${String(day).padStart(2, "0")}`;
    items.push({ key: date, day, date });
  }
  return items;
});

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function place() {
  if (!open.value) return;
  if (window.matchMedia("(max-width: 760px)").matches) {
    panelStyle.value = {};
    return;
  }
  const rect = root.value?.getBoundingClientRect();
  if (!rect) return;
  const width = Math.min(336, window.innerWidth - 24);
  const footer = root.value?.closest(".modal")?.querySelector(".modal-footer");
  const footerTop = footer instanceof HTMLElement ? footer.getBoundingClientRect().top : window.innerHeight;
  const spaceBelow = Math.min(window.innerHeight, footerTop) - rect.bottom - 12;
  const spaceAbove = rect.top - 20;
  const openAbove = spaceBelow < 400 && spaceAbove > spaceBelow;
  const available = Math.min(480, openAbove ? spaceAbove : spaceBelow);
  const cramped = available < 240;
  panelStyle.value = {
    position: "fixed",
    left: `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`,
    width: `${width}px`,
    maxHeight: `${cramped ? window.innerHeight - 24 : available}px`,
    ...(cramped ? { top: "12px" } : openAbove
      ? { bottom: `${window.innerHeight - rect.top + 8}px` }
      : { top: `${rect.bottom + 8}px` })
  };
}

function openPanel() {
  if(props.disabled)return;
  const base = selected.value || { year: new Date().getFullYear(), month: new Date().getMonth() };
  view.value = { year: base.year, month: base.month };
  manualText.value = props.modelValue;
  manualError.value = "";
  open.value = true;
}

/* 手动输入：支持 YYYY-MM-DD（月日可一位），校验真实日历日期后直接选定 */
/* 手动输入归一化：全角转半角、统一分隔符，支持 2034-05-20 / 2034/5/2 / 2034.5.2 / 2034年5月2日 / 2034 5 2 / 20340502 */
function normalizeDateText(value: string) {
  return value
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[－—–]/g, "-")
    .trim();
}

function parseManualDate(value: string): string | null {
  const text = normalizeDateText(value);
  let parts: string[] | null = null;
  if (/^\d{8}$/.test(text)) {
    parts = [text.slice(0, 4), text.slice(4, 6), text.slice(6, 8)];
  } else {
    const unified = text.replace(/[年月]/g, "-").replace(/日/g, "").replace(/[\/\.\s]+/g, "-");
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(unified);
    if (match) parts = [match[1], match[2], match[3]];
  }
  if (!parts) return null;
  const [year, month, day] = parts.map(Number);
  const date = new Date(year, month - 1, day);
  if (month < 1 || month > 12 || day < 1 || day > 31 || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function applyManual() {
  const date = parseManualDate(manualText.value);
  if (!date) {
    manualError.value = "请输入有效日期，例如 2034-05-20（也支持 2034/5/20、2034年5月2日）";
    return;
  }
  manualError.value = "";
  pick(date);
}

function shift(delta: number) {
  const next = new Date(view.value.year, view.value.month + delta, 1);
  view.value = { year: next.getFullYear(), month: next.getMonth() };
}

function pick(date: string) {
  emit("update:modelValue", date);
  open.value = false;
}

function onPointerDown(event: Event) {
  const target = event.target as Node;
  if (root.value?.contains(target) || layer.value?.contains(target)) return;
  open.value = false;
}

watch(open, (value) => {
  const action = value ? "addEventListener" : "removeEventListener";
  document[action]("mousedown", onPointerDown);
  document[action]("touchstart", onPointerDown);
  window[action]("resize", place);
  window[action]("scroll", place, true);
  if (value) nextTick(async () => {
    place();
    await nextTick();
    panel.value?.querySelector<HTMLElement>('.date-grid .selected')?.scrollIntoView({ block: "nearest" });
  });
});

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onPointerDown);
  document.removeEventListener("touchstart", onPointerDown);
  window.removeEventListener("resize", place);
  window.removeEventListener("scroll", place, true);
});
useOverlay(open, panel, () => { open.value = false; });
</script>

<template>
  <div ref="root" class="date-field" :class="{ open }">
    <button type="button" class="date-field-trigger" :disabled="disabled" :aria-label="ariaLabel" :aria-expanded="open" aria-haspopup="dialog" @click="openPanel">
      <span :class="{ placeholder: !modelValue }">{{ label }}</span>
      <CalendarDays :size="16" />
    </button>
    <button v-if="clearable && modelValue" type="button" class="date-field-clear" :disabled="disabled" aria-label="清除日期" @click="emit('update:modelValue', '')">
      <X :size="14" />
    </button>
    <Teleport to="body">
      <div v-if="open" ref="layer" class="date-field-layer" @click.self="open = false">
        <div ref="panel" tabindex="-1" class="date-field-panel" :style="panelStyle" role="dialog" aria-modal="true" :aria-label="ariaLabel">
          <span class="sheet-grabber" aria-hidden="true"></span>
          <header class="picker-header">
            <strong>{{ ariaLabel }}</strong>
            <button type="button" class="icon-button" aria-label="关闭日期选择" @click="open = false"><X :size="18" /></button>
          </header>
          <form class="date-manual" @submit.prevent="applyManual">
            <input
              v-model="manualText"
              type="text"
              inputmode="numeric"
              placeholder="直接输入，如 2034-05-20"
              :aria-label="`${ariaLabel}手动输入`"
              autocomplete="off"
              @input="manualError = ''"
            />
            <button type="submit" class="secondary-action">确定</button>
          </form>
          <p v-if="manualError" class="date-manual-error" role="alert">{{ manualError }}</p>
          <div class="date-month-nav">
            <button type="button" aria-label="上个月" @click="shift(-1)"><ChevronLeft :size="16" /></button>
            <strong>{{ monthTitle }}</strong>
            <button type="button" aria-label="下个月" @click="shift(1)"><ChevronRight :size="16" /></button>
          </div>
          <div class="date-calendar">
            <div class="date-weekdays"><span v-for="day in weekdays" :key="day">{{ day }}</span></div>
            <div class="date-grid">
              <button
                v-for="cell in cells"
                :key="cell.key"
                type="button"
                :disabled="!cell.day"
                :class="{ selected: cell.date === modelValue, today: cell.date === todayKey() }"
                :aria-label="cell.date || undefined"
                :aria-pressed="cell.day ? cell.date === modelValue : undefined"
                :aria-current="cell.date === todayKey() ? 'date' : undefined"
                @click="cell.date && pick(cell.date)"
              >
                {{ cell.day || "" }}
              </button>
            </div>
          </div>
          <footer>
            <button type="button" @click="pick(todayKey())">今天</button>
            <button v-if="clearable" type="button" @click="pick('')">清除</button>
          </footer>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.date-manual { display: flex; gap: 8px; margin: 0 0 10px; }
.date-manual input { flex: 1; min-width: 0; min-height: 36px; padding: 7px 10px; border: 1px solid var(--line); border-radius: 7px; background: var(--surface); color: var(--text); font: inherit; font-size: 13px; }
.date-manual input:focus { border-color: var(--green); outline: 0; box-shadow: 0 0 0 3px var(--green-soft); }
.date-manual-error { margin: -4px 0 8px; color: var(--red); font-size: 12px; }
</style>
