<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import { MoreHorizontal } from '@lucide/vue';

const props = withDefaults(defineProps<{ label: string; busy?: boolean; compact?: boolean }>(), { compact: false });
const menuId = useId();
const more = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const menu = ref<HTMLElement>();
const expanded = ref(false);

function closeMenu() {
  expanded.value = false;
  trigger.value?.focus({ preventScroll: true });
}

watch(() => [props.label, props.busy], () => { expanded.value = false; });
watch(expanded, (open, _, cleanup) => {
  if (!open || !trigger.value || !menu.value) return;
  const anchor = trigger.value.getBoundingClientRect();
  const panel = menu.value;
  const gap = 6;
  const above = anchor.top >= panel.offsetHeight + gap + 8;
  const top = above ? anchor.top - panel.offsetHeight - gap : anchor.bottom + gap;
  panel.style.left = Math.max(8, Math.min(anchor.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8)) + 'px';
  panel.style.top = Math.max(8, Math.min(top, window.innerHeight - panel.offsetHeight - 8)) + 'px';
  panel.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });

  function dismiss(event: Event) {
    if (event.target instanceof Node && more.value?.contains(event.target)) return;
    expanded.value = false;
  }
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('focusin', dismiss, true);
  window.addEventListener('scroll', dismiss, true);
  window.addEventListener('resize', dismiss);
  cleanup(() => {
    document.removeEventListener('pointerdown', dismiss, true);
    document.removeEventListener('focusin', dismiss, true);
    window.removeEventListener('scroll', dismiss, true);
    window.removeEventListener('resize', dismiss);
  });
}, { flush: 'post' });

function select(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('button, a')) closeMenu();
}
</script>

<template>
  <div ref="more" class="card-actions" @click.stop @keydown.esc.stop.prevent="closeMenu">
    <button ref="trigger" class="more-trigger" type="button" :disabled="busy" :aria-expanded="expanded"
      :aria-controls="menuId" :aria-label="label" :aria-haspopup="true" @click="expanded = !expanded"><MoreHorizontal v-if="compact" :size="19" aria-hidden="true" /><template v-else>更多</template></button>
    <div :hidden="!expanded" :id="menuId" ref="menu" class="card-popover" role="group"
      :aria-label="label" @click.capture="select">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.card-actions { margin-left:auto; flex:none; }
.more-trigger,.card-popover :slotted(button),.card-popover :slotted(a) {
  display:inline-flex; align-items:center; border:0; border-radius:7px;
  color:var(--text); background:transparent; font-size:var(--type-label); cursor:pointer;
}
.more-trigger { justify-content:center; min-width:44px; min-height:40px; padding:0 6px; color:var(--green); }
.more-trigger:is(:hover,:focus-visible,[aria-expanded="true"]),.card-popover :slotted(button:is(:hover,:focus-visible)),.card-popover :slotted(a:is(:hover,:focus-visible)) { background:var(--green-soft); }
.more-trigger:focus-visible,.card-popover :slotted(button:focus-visible),.card-popover :slotted(a:focus-visible) { outline:2px solid var(--green); outline-offset:1px; }
.card-popover:not([hidden]) {
  position:fixed; z-index:40; display:grid; width:144px; padding:5px;
  background:var(--surface); border:1px solid var(--line); border-radius:12px;
  box-shadow:0 5px 22px rgb(0 0 0 / 16%);
}
.card-popover :slotted(button),.card-popover :slotted(a) { justify-content:flex-start; padding:0 12px; gap:10px; min-height:44px; text-decoration:none; box-sizing:border-box; }
.card-popover :slotted(.remove-record) { color:var(--red); }
.card-popover :slotted(.remove-record:is(:hover,:focus-visible)) { background:color-mix(in srgb,var(--red) 9%,transparent); }
.card-actions:has(> .more-trigger > svg) { margin-left:0; }
.card-actions:has(> .more-trigger > svg) .more-trigger { min-width:40px; min-height:44px; padding:0 4px; color:var(--muted); border-radius:10px; background:transparent; }
.card-actions:has(> .more-trigger > svg) .more-trigger:is(:hover,:focus-visible,[aria-expanded="true"]) { background:var(--surface-soft); color:var(--text); }
</style>
