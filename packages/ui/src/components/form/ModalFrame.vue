<script setup lang="ts">
import { ref, toRef, useId, watch } from "vue";
import { useOverlay } from "../../composables/useOverlay";
import { compactName } from "../../utils/format";
import { X } from "@lucide/vue";

const props = withDefaults(defineProps<{
  open: boolean;
  busy?: boolean;
  title: string;
  description?: string;
  titleId?: string;
  compact?: boolean;
  expandableTitle?: boolean;
  panelClass?: string;
  nested?: boolean;
}>(), {
  description: "",
  titleId: "",
  compact: false,
  panelClass: ""
});

const emit = defineEmits<{
  close: [];
}>();

const panel = ref<HTMLElement | null>(null);
const generatedId = useId();
const expandedTitle = ref(false);
watch(() => [props.open, props.title], () => { expandedTitle.value = false; });
function close() { if (!props.busy) emit("close"); }
useOverlay(toRef(props, "open"), panel, close);
// Mobile keyboards may shrink only the visual viewport. Keep the focused field
// inside the scrollable section, clear of the pinned header and footer.
function revealField() {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !panel.value?.contains(field)) return;
  const region = field.closest<HTMLElement>('.stock-modal-content');
  if (!region || !field.matches('input, textarea, select, [contenteditable]')) return;
  const box = field.getBoundingClientRect(), bounds = region.getBoundingClientRect();
  if (box.bottom > bounds.bottom - 10) region.scrollTop += box.bottom - bounds.bottom + 10;
  else if (box.top < bounds.top + 10) region.scrollTop += box.top - bounds.top - 10;
}
watch(panel, (element, _, cleanup) => {
  if (!element) return;
  let frame = 0;
  const viewport = window.visualViewport;
  function update() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!element) return;
      const overlay = element.parentElement;
      if (overlay && viewport && viewport.scale === 1 && viewport.height < window.innerHeight - 1) {
        overlay.style.height = viewport.height + 'px';
        overlay.style.top = viewport.offsetTop + 'px';
        element.style.maxHeight = Math.max(0, viewport.height - (window.innerWidth <= 760 ? 12 : 48)) + 'px';
      } else {
        overlay?.style.removeProperty('height');
        overlay?.style.removeProperty('top');
        element.style.removeProperty('max-height');
      }
      revealField();
    });
  }
  update();
  element.addEventListener('focusin', update);
  window.addEventListener('resize', update);
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);
  cleanup(() => {
    cancelAnimationFrame(frame);
    element.removeEventListener('focusin', update);
    window.removeEventListener('resize', update);
    viewport?.removeEventListener('resize', update);
    viewport?.removeEventListener('scroll', update);
  });
});

function revealInvalid(event: Event) {
  if (!(event.target instanceof HTMLElement)) return;
  for (let parent = event.target.parentElement; parent && parent !== panel.value; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="modal-backdrop" :class="{ 'nested-modal-backdrop': nested }" @mousedown="nested && $event.stopPropagation()" @touchstart="nested && $event.stopPropagation()" @click.self="close">
      <section ref="panel" @invalid.capture="revealInvalid" tabindex="-1" :aria-busy="busy || undefined"
        class="modal"
        :class="[compact ? 'compact-modal' : '', panelClass]"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId || generatedId"
      >
        <span class="sheet-grabber" aria-hidden="true"></span>
        <header class="modal-header">
          <div>
            <h2 :id="titleId || generatedId" :aria-label="expandableTitle ? title : undefined">
              <button v-if="expandableTitle && compactName(title) !== title" class="expand-title"
                type="button" :aria-expanded="expandedTitle" @click="expandedTitle = !expandedTitle">
                {{ expandedTitle ? title : compactName(title) }}
                <span>{{expandedTitle ? '收起' : '展开'}}</span>
              </button>
              <template v-else>{{title}}</template>
            </h2>
            <p v-if="description">{{ description }}</p>
          </div>
          <button class="icon-button" type="button" aria-label="关闭" :disabled="busy" @click="close">
            <X :size="20" />
          </button>
        </header>
        <slot />
      </section>
    </div>
  </Teleport>
</template>

<style>
.modal .expand-title{display:block;text-align:left;font:inherit;line-height:inherit;color:inherit;overflow-wrap:anywhere;padding:0;border:0;background:none;cursor:pointer;max-height:26dvh;overflow:auto}
.modal .expand-title span{color:var(--green);font-size:var(--type-caption);font-weight:500;white-space:nowrap}
@media (max-height: 440px) {
  .stock-form-modal .modal-header p, .stock-form-modal .sheet-grabber {display:none}
  .stock-form-modal .modal-header {padding-block:4px}
  .stock-form-modal .stock-modal-content {padding-block:8px}
}
</style>
